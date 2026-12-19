/**
 * Shared Resend email transport + wire validation for both cloud `web` and central `ops` relay.
 */

const RESEND_URL = 'https://api.resend.com/emails';
const DEFAULT_FROM_EMAIL = 'hello@oulin.eu';
const SEND_TIMEOUT_MS = 10_000;
const ERROR_BODY_SNIPPET_MAX = 300;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type OutboundEmailMessage = {
  to: string;
  fromName?: string;
  subject: string;
  text: string;
  html: string;
  idempotencyKey?: string;
  tags?: Record<string, string>;
};

export type OutboundEmailResult = {
  provider: 'resend' | 'fake' | 'ops_relay';
  providerMessageId: string | null;
};

function resolveFromHeader(fromName?: string, fromEnv?: string): string {
  const raw = fromEnv?.trim() || DEFAULT_FROM_EMAIL;
  if (raw.includes('<') && raw.includes('>')) return raw;
  const label = fromName?.replace(/[\r\n<>"]/g, '').trim();
  return label ? `${label} <${raw}>` : `OULIN <${raw}>`;
}

export function parsePlatformEmailSendBody(raw: unknown): OutboundEmailMessage | null {
  const b = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const to = typeof b.to === 'string' ? b.to.trim().toLowerCase() : '';
  const subject = typeof b.subject === 'string' ? b.subject.trim() : '';
  const text = typeof b.text === 'string' ? b.text : '';
  const html = typeof b.html === 'string' ? b.html : '';
  if (!to || to.length > 254 || !EMAIL_RE.test(to)) return null;
  if (!subject || subject.length > 300) return null;
  if (!text || text.length > 50_000) return null;
  if (!html || html.length > 200_000) return null;

  const fromName = typeof b.fromName === 'string' ? b.fromName.trim().slice(0, 120) : undefined;
  const idempotencyKey =
    typeof b.idempotencyKey === 'string' ? b.idempotencyKey.trim().slice(0, 160) : undefined;

  let tags: Record<string, string> | undefined;
  if (b.tags && typeof b.tags === 'object' && !Array.isArray(b.tags)) {
    const entries = Object.entries(b.tags as Record<string, unknown>)
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
      .slice(0, 10)
      .map(([k, v]) => [k.slice(0, 64), v.slice(0, 128)] as const);
    if (entries.length > 0) tags = Object.fromEntries(entries);
  }

  return {
    to,
    ...(fromName ? { fromName } : {}),
    subject,
    text,
    html,
    ...(idempotencyKey ? { idempotencyKey } : {}),
    ...(tags ? { tags } : {}),
  };
}

export async function sendResendEmail(
  message: OutboundEmailMessage,
  opts: { apiKey: string; fromEnv?: string },
): Promise<OutboundEmailResult> {
  const apiKey = opts.apiKey.trim();
  if (!apiKey) throw new Error('RESEND_API_KEY is not configured');

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };
  if (message.idempotencyKey) {
    headers['Idempotency-Key'] = message.idempotencyKey;
  }

  const res = await fetch(RESEND_URL, {
    method: 'POST',
    headers,
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    body: JSON.stringify({
      from: resolveFromHeader(message.fromName, opts.fromEnv),
      to: [message.to],
      subject: message.subject,
      html: message.html,
      text: message.text,
      ...(message.tags
        ? { tags: Object.entries(message.tags).map(([name, value]) => ({ name, value })) }
        : {}),
    }),
  });

  const raw = await res.text();
  if (!res.ok) {
    throw new Error(`Resend send failed: ${res.status} ${raw.slice(0, ERROR_BODY_SNIPPET_MAX)}`);
  }

  let providerMessageId: string | null = null;
  try {
    const json = JSON.parse(raw) as { id?: unknown };
    if (typeof json.id === 'string' && json.id.length > 0) providerMessageId = json.id;
  } catch {
    // 2xx without JSON body: accepted without id.
  }

  return { provider: 'resend', providerMessageId };
}
