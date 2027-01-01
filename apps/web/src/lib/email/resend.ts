import 'server-only';

import {
  sendResendEmail,
  EmailDeliveryError,
  EMAIL_FAILURE_CODES,
  type OutboundEmailMessage,
  type OutboundEmailResult,
} from '@mesa/shared';
import { takePlatformAuthEmail } from '@mesa/shared/member-platform';
import { loadPlatformLicenseConfig } from '@/lib/license-platform-config';
import { createAdminClient } from '@/lib/supabase/admin';

const RELAY_TIMEOUT_MS = 12_000;
const RELAY_ATTACHMENT_TIMEOUT_MS = 35_000;
/** Member verification e-mails per day for all cloud stores; the relay counts store machines. */
const CLOUD_AUTH_EMAIL_DAILY_LIMIT = 20;

export type EmailMessage = OutboundEmailMessage;
export type EmailSendResult = OutboundEmailResult;

/**
 * Sole outbound email transport for `web`:
 * 1. `EMAIL_PROVIDER=fake` (or `NODE_ENV=test`) → no-op fake
 * 2. Local `RESEND_API_KEY` (cloud deploy) → Resend directly
 * 3. Claimed on-prem store (`readLicensePlatformConfig`) → Central Ops `/api/platform/email/send`
 */
export async function sendEmail(message: EmailMessage): Promise<EmailSendResult> {
  const provider = process.env.EMAIL_PROVIDER?.trim();
  if (provider === 'fake' || (!provider && process.env.NODE_ENV === 'test')) {
    return { provider: 'fake', providerMessageId: `fake-${Date.now()}` };
  }
  if (provider && provider !== 'resend') {
    throw new EmailDeliveryError('email_not_configured');
  }

  const localApiKey = process.env.RESEND_API_KEY?.trim();
  if (localApiKey) {
    if (
      message.purpose === 'member_auth' &&
      !(await takePlatformAuthEmail(createAdminClient(), CLOUD_AUTH_EMAIL_DAILY_LIMIT))
    ) {
      throw new EmailDeliveryError('auth_email_platform_limit');
    }
    return sendResendEmail(message, {
      apiKey: localApiKey,
      fromEnv: process.env.EMAIL_FROM,
    });
  }

  const platform = loadPlatformLicenseConfig();
  if (platform) {
    let res: Response;
    try {
      res = await fetch(`${platform.platformUrl}/api/platform/email/send`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${platform.checkinCredential}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(
        message.attachments?.length ? RELAY_ATTACHMENT_TIMEOUT_MS : RELAY_TIMEOUT_MS,
      ),
      body: JSON.stringify(message),
      });
    } catch {
      throw new EmailDeliveryError('email_unavailable');
    }
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      providerMessageId?: string | null;
    };
    if (!res.ok || !json.ok) {
      const code = EMAIL_FAILURE_CODES.find((code) => code === json.error)
        ?? (res.status === 401 || res.status === 403 ? 'email_authentication_failed' : 'email_unavailable');
      throw new EmailDeliveryError(code);
    }
    return {
      provider: 'ops_relay',
      providerMessageId: typeof json.providerMessageId === 'string' ? json.providerMessageId : null,
    };
  }

  throw new EmailDeliveryError('email_not_configured');
}
