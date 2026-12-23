import { NextResponse } from 'next/server';
import {
  EMAIL_MAX_ATTACHMENT_BYTES,
  EmailDeliveryError,
} from '@mesa/shared';
import { createAdminClient } from '@/lib/supabase/admin';
import { verifyActiveAgentBearer } from '@/lib/print-agent-auth';
import { sendEmail } from '@/lib/email/resend';

export const runtime = 'nodejs';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SAFE_ZIP_NAME_RE = /^[A-Za-z0-9._-]+\.zip$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const SHA256_RE = /^[a-f0-9]{64}$/i;
const COOLDOWN_MS = 60_000;

const lastSendByKey = new Map<string, number>();

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function decodedBase64Size(content: string): number {
  const padding = content.endsWith('==') ? 2 : content.endsWith('=') ? 1 : 0;
  return Math.floor((content.length * 3) / 4) - padding;
}

function buildSaftEmailCopy(params: {
  storeName: string;
  taxpayerNif: string;
  startDate: string;
  endDate: string;
  invoiceCount: number | null;
  fileName: string;
  fileSha256: string;
  validationStatus: string;
}) {
  const period = `${params.startDate} ~ ${params.endDate}`;
  const titleParts = ['SAF-T (PT)', params.storeName || params.taxpayerNif || 'Store', period];
  const subject = titleParts.filter(Boolean).join(' · ');

  const rows: Array<[string, string]> = [];
  if (params.storeName) rows.push(['Estabelecimento / 门店', params.storeName]);
  if (params.taxpayerNif) rows.push(['NIF', params.taxpayerNif]);
  rows.push(['Período / 账期', period]);
  if (params.invoiceCount !== null) rows.push(['Documentos / 单据数量', String(params.invoiceCount)]);
  rows.push(['Ficheiro / 附件', params.fileName]);
  if (params.validationStatus) rows.push(['Estado / 校验状态', params.validationStatus]);
  if (params.fileSha256) rows.push(['SHA-256', params.fileSha256]);

  const textLines = [
    'Olá / 您好,',
    '',
    'Segue em anexo o ficheiro SAF-T (PT) em formato ZIP para o período indicado abaixo.',
    '附件为以下账期的 SAF-T (PT) 文件（ZIP 压缩包，解压后即为标准 XML）。',
    '',
    ...rows.map(([k, v]) => `- ${k}: ${v}`),
    '',
    'Este email foi enviado automaticamente através da OULIN.',
    '此邮件由 OULIN 系统自动发送。',
  ];

  const htmlRows = rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#666;white-space:nowrap;vertical-align:top;">${escapeHtml(k)}</td><td style="padding:6px 0;color:#111;word-break:break-all;">${escapeHtml(v)}</td></tr>`,
    )
    .join('');

  const html = `<!doctype html>
<html lang="pt-PT">
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#111;line-height:1.55;margin:0;padding:24px;background:#f7f7f8;">
  <div style="max-width:600px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:24px;">
    <h2 style="margin:0 0 12px;font-size:18px;">SAF-T (PT) · ${escapeHtml(period)}</h2>
    <p style="margin:0 0 8px;">Segue em anexo o ficheiro SAF-T (PT) em formato ZIP. Extraia o ficheiro XML antes de submeter no Portal das Finanças.</p>
    <p style="margin:0 0 16px;color:#444;">附件为本次导出的 SAF-T (PT) 压缩包（ZIP），解压后即可获得标准 XML 文件。</p>
    <table style="width:100%;border-collapse:collapse;font-size:14px;border-top:1px solid #eee;border-bottom:1px solid #eee;margin:16px 0;">
      ${htmlRows}
    </table>
    <p style="margin:12px 0 0;font-size:12px;color:#888;">Enviado automaticamente pela OULIN · 由 OULIN 系统自动发送</p>
  </div>
</body>
</html>`;

  return { subject, text: textLines.join('\n'), html };
}

/**
 * Agent: send an archived SAF-T (PT) ZIP via the store's existing `sendEmail()` transport:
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

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await req.json();
    body = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const to = typeof body.to === 'string' ? body.to.trim().toLowerCase() : '';
  const exportId = typeof body.export_id === 'string' ? body.export_id.trim().slice(0, 100) : '';
  const fileName = typeof body.file_name === 'string' ? body.file_name.trim() : '';
  const zipBase64 = typeof body.zip_base64 === 'string' ? body.zip_base64.trim() : '';
  const startDate = typeof body.start_date === 'string' ? body.start_date.trim() : '';
  const endDate = typeof body.end_date === 'string' ? body.end_date.trim() : '';
  const taxpayerNif = typeof body.taxpayer_nif === 'string' ? body.taxpayer_nif.trim().slice(0, 32) : '';
  const rawSha = typeof body.file_sha256 === 'string' ? body.file_sha256.trim() : '';
  const fileSha256 = SHA256_RE.test(rawSha) ? rawSha.toLowerCase() : '';
  const validationStatus = typeof body.validation_status === 'string'
    ? body.validation_status.trim().slice(0, 32)
    : '';
  const invoiceCount =
    typeof body.invoice_count === 'number' && Number.isInteger(body.invoice_count) && body.invoice_count >= 0
      ? body.invoice_count
      : null;

  if (!to || to.length > 254 || !EMAIL_RE.test(to)) {
    return NextResponse.json({ error: 'invalid_email' }, { status: 400 });
  }
  if (!exportId) {
    return NextResponse.json({ error: 'export_id_required' }, { status: 400 });
  }
  if (!fileName || fileName.length > 160 || fileName.includes('..') || !SAFE_ZIP_NAME_RE.test(fileName)) {
    return NextResponse.json({ error: 'invalid_file_name' }, { status: 400 });
  }
  if (!DATE_RE.test(startDate) || !DATE_RE.test(endDate)) {
    return NextResponse.json({ error: 'invalid_period' }, { status: 400 });
  }
  if (!zipBase64 || zipBase64.length % 4 !== 0 || !BASE64_RE.test(zipBase64)) {
    return NextResponse.json({ error: 'invalid_attachment' }, { status: 400 });
  }
  const zipBytes = decodedBase64Size(zipBase64);
  if (zipBytes <= 0 || zipBytes > EMAIL_MAX_ATTACHMENT_BYTES) {
    return NextResponse.json({ error: 'attachment_too_large' }, { status: 413 });
  }

  const now = Date.now();
  const cooldownKey = `${ctx.restaurant_id}:${exportId}:${to}`;
  const prev = lastSendByKey.get(cooldownKey) ?? 0;
  if (now - prev < COOLDOWN_MS) {
    const retryAfterSec = Math.max(1, Math.ceil((COOLDOWN_MS - (now - prev)) / 1000));
    return NextResponse.json({ error: 'email_cooldown', retry_after_sec: retryAfterSec }, { status: 429 });
  }
  lastSendByKey.set(cooldownKey, now);

  const storeName = typeof restaurant.name === 'string' ? restaurant.name.trim() : '';
  const copy = buildSaftEmailCopy({
    storeName,
    taxpayerNif,
    startDate,
    endDate,
    invoiceCount,
    fileName,
    fileSha256,
    validationStatus,
  });

  const minuteBucket = Math.floor(now / COOLDOWN_MS);
  try {
    const result = await sendEmail({
      to,
      subject: copy.subject,
      text: copy.text,
      html: copy.html,
      idempotencyKey: `saft:${ctx.restaurant_id}:${exportId}:${to}:${minuteBucket}`,
      tags: { kind: 'SAFT_EXPORT' },
      attachments: [
        {
          filename: fileName,
          content: zipBase64,
          contentType: 'application/zip',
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
    lastSendByKey.delete(cooldownKey);
    const error = err instanceof EmailDeliveryError ? err.code : 'email_unavailable';
    const status = error === 'email_rate_limited' ? 429 : error === 'email_rejected' ? 422 : 503;
    return NextResponse.json({ error }, { status });
  }
}
