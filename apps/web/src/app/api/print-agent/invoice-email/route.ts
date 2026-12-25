import { NextResponse } from 'next/server';
import {
  EMAIL_MAX_ATTACHMENT_BYTES,
  EmailDeliveryError,
} from '@mesa/shared';
import { createAdminClient } from '@/lib/supabase/admin';
import { verifyActiveAgentBearer } from '@/lib/print-agent-auth';
import { sendEmail } from '@/lib/email/resend';
import { parseInvoiceEmailRequest } from '@/lib/fiscal-invoice-email/types';
import {
  buildInvoiceEmailCopy,
  buildInvoicePdfFileName,
} from '@/lib/fiscal-invoice-email/email-copy';
import { renderFiscalInvoicePdf } from '@/lib/fiscal-invoice-email/pdf';

export const runtime = 'nodejs';

const COOLDOWN_MS = 60_000;
const STORE_HOUR_WINDOW_MS = 60 * 60_000;
const STORE_HOUR_LIMIT = 100;

const lastSendByKey = new Map<string, number>();
const storeHourlySends = new Map<string, number[]>();

function checkAndRecordRateLimit(
  restaurantId: string,
  cooldownKey: string,
  now: number,
): { ok: true } | { ok: false; retryAfterSec: number } {
  const prev = lastSendByKey.get(cooldownKey) ?? 0;
  if (now - prev < COOLDOWN_MS) {
    return { ok: false, retryAfterSec: Math.max(1, Math.ceil((COOLDOWN_MS - (now - prev)) / 1000)) };
  }

  const cutoff = now - STORE_HOUR_WINDOW_MS;
  const recent = (storeHourlySends.get(restaurantId) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= STORE_HOUR_LIMIT) {
    const oldest = recent[0];
    return {
      ok: false,
      retryAfterSec: Math.max(1, Math.ceil((oldest + STORE_HOUR_WINDOW_MS - now) / 1000)),
    };
  }

  // Light housekeeping so Maps stay bounded in long-lived workers.
  if (lastSendByKey.size > 2000) {
    const expire = now - COOLDOWN_MS;
    lastSendByKey.forEach((ts, k) => {
      if (ts <= expire) lastSendByKey.delete(k);
    });
  }

  lastSendByKey.set(cooldownKey, now);
  recent.push(now);
  storeHourlySends.set(restaurantId, recent);
  return { ok: true };
}

function rollbackRateLimit(restaurantId: string, cooldownKey: string, recordedAt: number): void {
  if (lastSendByKey.get(cooldownKey) === recordedAt) {
    lastSendByKey.delete(cooldownKey);
  }
  const recent = storeHourlySends.get(restaurantId);
  if (!recent) return;
  const idx = recent.lastIndexOf(recordedAt);
  if (idx >= 0) {
    recent.splice(idx, 1);
    if (recent.length === 0) storeHourlySends.delete(restaurantId);
  }
}

/**
 * Agent: render a frozen fiscal invoice JSON snapshot into an A4 PDF (with AT QR + ATCUD)
 * and deliver it via the store's existing `sendEmail()` transport:
 * - Cloud store (local `RESEND_API_KEY`) → Resend directly
 * - On-prem store (platform config) → Central Ops `/api/platform/email/send`
 */
export async function POST(req: Request) {
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: 'server_misconfigured' }, { status: 503 });
  }

  const ctx = await verifyActiveAgentBearer(req, admin);
  if (!ctx) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const { data: restaurant, error: restError } = await admin
    .from('restaurants')
    .select('id, name, suspended_at')
    .eq('id', ctx.restaurant_id)
    .maybeSingle();
  if (restError || !restaurant) {
    return NextResponse.json({ error: 'restaurant_missing' }, { status: 404 });
  }
  if (restaurant.suspended_at) {
    return NextResponse.json({ error: 'restaurant_suspended' }, { status: 403 });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const parsed = parseInvoiceEmailRequest(rawBody);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  const payload = parsed.data;

  const now = Date.now();
  const cooldownKey = `${ctx.restaurant_id}:${payload.document.document_id}:${payload.to}`;
  const rate = checkAndRecordRateLimit(ctx.restaurant_id, cooldownKey, now);
  if (!rate.ok) {
    return NextResponse.json(
      { error: 'rate_limited', retry_after_sec: rate.retryAfterSec },
      { status: 429 },
    );
  }

  let pdfBuffer: Buffer;
  try {
    pdfBuffer = renderFiscalInvoicePdf(payload);
  } catch {
    rollbackRateLimit(ctx.restaurant_id, cooldownKey, now);
    return NextResponse.json({ error: 'pdf_render_failed' }, { status: 500 });
  }

  if (pdfBuffer.length <= 0 || pdfBuffer.length > EMAIL_MAX_ATTACHMENT_BYTES) {
    rollbackRateLimit(ctx.restaurant_id, cooldownKey, now);
    return NextResponse.json({ error: 'attachment_too_large' }, { status: 413 });
  }

  const fileName = buildInvoicePdfFileName(payload.document.invoice_no, payload.copy_label);
  const storeName = typeof restaurant.name === 'string' ? restaurant.name.trim() : '';
  const copy = buildInvoiceEmailCopy(payload, storeName);
  const replyTo = payload.reply_to || payload.store.email || undefined;
  const minuteBucket = Math.floor(now / COOLDOWN_MS);
  const idempotencyKey = payload.request_key
    ? `invoice:${ctx.restaurant_id}:${payload.request_key}`
    : `invoice:${ctx.restaurant_id}:${payload.document.document_id}:${payload.to}:${minuteBucket}`;

  try {
    const result = await sendEmail({
      to: payload.to,
      ...(replyTo ? { replyTo } : {}),
      fromName: payload.store.business_name || payload.store.legal_name || storeName || undefined,
      subject: copy.subject,
      text: copy.text,
      html: copy.html,
      idempotencyKey,
      tags: {
        kind: 'FISCAL_INVOICE',
        document_type: payload.document.document_type,
      },
      attachments: [
        {
          filename: fileName,
          content: pdfBuffer.toString('base64'),
          contentType: 'application/pdf',
        },
      ],
    });
    return NextResponse.json({
      ok: true,
      provider: result.provider,
      provider_message_id: result.providerMessageId,
      file_name: fileName,
    });
  } catch (err) {
    // Allow immediate retry when provider/relay failed.
    rollbackRateLimit(ctx.restaurant_id, cooldownKey, now);
    const code = err instanceof EmailDeliveryError ? err.code : 'email_unavailable';
    if (code === 'email_rate_limited') {
      return NextResponse.json({ error: 'rate_limited', retry_after_sec: 60 }, { status: 429 });
    }
    const status = code === 'email_rejected' ? 422 : 503;
    return NextResponse.json({ error: code }, { status });
  }
}
