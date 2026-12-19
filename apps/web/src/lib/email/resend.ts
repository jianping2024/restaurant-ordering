/**
 * Sole outbound email transport (mirrors `oulin` `ResendEmailSender`).
 * Reads `EMAIL_PROVIDER` (`resend` default | `fake`), `RESEND_API_KEY`, `EMAIL_FROM` (default `hello@oulin.eu`).
 */

const RESEND_URL = 'https://api.resend.com/emails';
const DEFAULT_FROM_EMAIL = 'hello@oulin.eu';
const SEND_TIMEOUT_MS = 10_000;
const ERROR_BODY_SNIPPET_MAX = 300;

export type EmailMessage = {
  to: string;
  /** Optional display name prepended when `EMAIL_FROM` is a bare address. */
  fromName?: string;
  subject: string;
  text: string;
  html: string;
  idempotencyKey?: string;
  tags?: Record<string, string>;
};

export type EmailSendResult = {
  provider: 'resend' | 'fake';
  providerMessageId: string | null;
};

function resolveFromHeader(fromName?: string): string {
  const raw = process.env.EMAIL_FROM?.trim() || DEFAULT_FROM_EMAIL;
  if (raw.includes('<') && raw.includes('>')) return raw;
  const label = fromName?.replace(/[\r\n<>"]/g, '').trim();
  return label ? `${label} <${raw}>` : `OULIN <${raw}>`;
}

export async function sendEmail(message: EmailMessage): Promise<EmailSendResult> {
  const provider = process.env.EMAIL_PROVIDER?.trim();
  if (provider === 'fake' || (!provider && process.env.NODE_ENV === 'test')) {
    return { provider: 'fake', providerMessageId: `fake-${Date.now()}` };
  }
  if (provider && provider !== 'resend') {
    throw new Error(`Unknown EMAIL_PROVIDER "${provider}" (expected resend|fake)`);
  }

  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('RESEND_API_KEY is not configured');
  }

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
      from: resolveFromHeader(message.fromName),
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
