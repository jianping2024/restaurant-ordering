/**
 * Shared Resend email transport + wire validation for both cloud `web` and central `ops` relay.
 */

const RESEND_URL = 'https://api.resend.com/emails';
const DEFAULT_FROM_EMAIL = 'noreply@mail.oulin.eu';
const SEND_TIMEOUT_MS = 10_000;
const SEND_ATTACHMENT_TIMEOUT_MS = 30_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SAFE_FILENAME_RE = /^[A-Za-z0-9._-]+$/;
const CONTENT_TYPE_RE = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

/** Max attachments and decoded byte budgets for platform email relay (Resend-safe). */
export const EMAIL_MAX_ATTACHMENTS = 5;
export const EMAIL_MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const EMAIL_MAX_TOTAL_ATTACHMENT_BYTES = 15 * 1024 * 1024;

export const EMAIL_FAILURE_CODES = ['email_not_configured', 'email_authentication_failed', 'email_sender_forbidden', 'email_rate_limited', 'email_unavailable', 'email_rejected', 'auth_email_platform_limit'] as const;
export type EmailFailureCode = (typeof EMAIL_FAILURE_CODES)[number];

export class EmailDeliveryError extends Error {
  constructor(public readonly code: EmailFailureCode) {
    super(code);
    this.name = 'EmailDeliveryError';
  }
}

export type OutboundEmailAttachment = {
  filename: string;
  /** Standard base64-encoded bytes (no whitespace / data-URI prefix). */
  content: string;
  contentType?: string;
};

export type OutboundEmailMessage = {
  to: string;
  replyTo?: string;
  fromName?: string;
  subject: string;
  text: string;
  html: string;
  idempotencyKey?: string;
  tags?: Record<string, string>;
  attachments?: OutboundEmailAttachment[];
  /** Member verification code / link: counted against the platform's daily budget before sending. */
  purpose?: 'member_auth';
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

function decodedBase64Size(content: string): number {
  const padding = content.endsWith('==') ? 2 : content.endsWith('=') ? 1 : 0;
  return Math.floor((content.length * 3) / 4) - padding;
}

function parseAttachments(raw: unknown): OutboundEmailAttachment[] | null | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length > EMAIL_MAX_ATTACHMENTS) return null;
  if (raw.length === 0) return undefined;

  let totalBytes = 0;
  const parsed: OutboundEmailAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const obj = item as Record<string, unknown>;
    const filename = typeof obj.filename === 'string' ? obj.filename.trim() : '';
    const content = typeof obj.content === 'string' ? obj.content.trim() : '';
    const contentType = typeof obj.contentType === 'string' ? obj.contentType.trim() : undefined;

    if (!filename || filename.length > 160 || filename.includes('..') || !SAFE_FILENAME_RE.test(filename)) {
      return null;
    }
    if (!content || content.length % 4 !== 0 || !BASE64_RE.test(content)) {
      return null;
    }
    const byteSize = decodedBase64Size(content);
    if (byteSize <= 0 || byteSize > EMAIL_MAX_ATTACHMENT_BYTES) {
      return null;
    }
    totalBytes += byteSize;
    if (totalBytes > EMAIL_MAX_TOTAL_ATTACHMENT_BYTES) {
      return null;
    }
    if (contentType && (contentType.length > 120 || !CONTENT_TYPE_RE.test(contentType))) {
      return null;
    }
    parsed.push({
      filename,
      content,
      ...(contentType ? { contentType } : {}),
    });
  }
  return parsed;
}

export function parsePlatformEmailSendBody(raw: unknown): OutboundEmailMessage | null {
  const b = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const to = typeof b.to === 'string' ? b.to.trim().toLowerCase() : '';
  const rawReplyTo = typeof b.replyTo === 'string' ? b.replyTo.trim().toLowerCase() : '';
  const replyTo = rawReplyTo || undefined;
  const subject = typeof b.subject === 'string' ? b.subject.trim() : '';
  const text = typeof b.text === 'string' ? b.text : '';
  const html = typeof b.html === 'string' ? b.html : '';
  if (!to || to.length > 254 || !EMAIL_RE.test(to)) return null;
  if (replyTo && (replyTo.length > 254 || !EMAIL_RE.test(replyTo))) return null;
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

  const attachments = parseAttachments(b.attachments);
  if (attachments === null) return null;

  return {
    to,
    ...(replyTo ? { replyTo } : {}),
    ...(fromName ? { fromName } : {}),
    subject,
    text,
    html,
    ...(idempotencyKey ? { idempotencyKey } : {}),
    ...(tags ? { tags } : {}),
    ...(attachments ? { attachments } : {}),
    ...(b.purpose === 'member_auth' ? { purpose: 'member_auth' as const } : {}),
  };
}

export async function sendResendEmail(
  message: OutboundEmailMessage,
  opts: { apiKey: string; fromEnv?: string },
): Promise<OutboundEmailResult> {
  const apiKey = opts.apiKey.trim();
  if (!apiKey) throw new EmailDeliveryError('email_not_configured');

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
  };
  if (message.idempotencyKey) {
    headers['Idempotency-Key'] = message.idempotencyKey;
  }

  const hasAttachments = Boolean(message.attachments && message.attachments.length > 0);
  const timeoutMs = hasAttachments ? SEND_ATTACHMENT_TIMEOUT_MS : SEND_TIMEOUT_MS;

  let res: Response;
  try {
    res = await fetch(RESEND_URL, {
    method: 'POST',
    headers,
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({
      from: resolveFromHeader(message.fromName, opts.fromEnv),
      reply_to: message.replyTo?.trim() || process.env.EMAIL_REPLY_TO?.trim() || 'hello@oulin.eu',
      to: [message.to],
      subject: message.subject,
      html: message.html,
      text: message.text,
      ...(message.tags
        ? { tags: Object.entries(message.tags).map(([name, value]) => ({ name, value })) }
        : {}),
      ...(hasAttachments
        ? {
            attachments: message.attachments!.map((att) => ({
              filename: att.filename,
              content: att.content,
              ...(att.contentType ? { content_type: att.contentType } : {}),
            })),
          }
        : {}),
    }),
    });
  } catch {
    throw new EmailDeliveryError('email_unavailable');
  }

  const raw = await res.text();
  if (!res.ok) {
    throw new EmailDeliveryError(
      res.status === 401 ? 'email_authentication_failed'
        : res.status === 403 ? 'email_sender_forbidden'
          : res.status === 429 ? 'email_rate_limited'
            : res.status >= 500 ? 'email_unavailable' : 'email_rejected',
    );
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
