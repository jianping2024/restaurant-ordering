import 'server-only';

import {
  sendResendEmail,
  type OutboundEmailMessage,
  type OutboundEmailResult,
} from '@mesa/shared';
import { loadPlatformLicenseConfig } from '@/lib/license-platform-config';

const RELAY_TIMEOUT_MS = 12_000;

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
    throw new Error(`Unknown EMAIL_PROVIDER "${provider}" (expected resend|fake)`);
  }

  const localApiKey = process.env.RESEND_API_KEY?.trim();
  if (localApiKey) {
    return sendResendEmail(message, {
      apiKey: localApiKey,
      fromEnv: process.env.EMAIL_FROM,
    });
  }

  const platform = loadPlatformLicenseConfig();
  if (platform) {
    const res = await fetch(`${platform.platformUrl}/api/platform/email/send`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${platform.checkinCredential}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(RELAY_TIMEOUT_MS),
      body: JSON.stringify(message),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      detail?: string;
      providerMessageId?: string | null;
    };
    if (!res.ok || !json.ok) {
      throw new Error(
        `Ops email relay failed: ${res.status} ${json.detail || json.error || 'unknown_error'}`,
      );
    }
    return {
      provider: 'ops_relay',
      providerMessageId: typeof json.providerMessageId === 'string' ? json.providerMessageId : null,
    };
  }

  throw new Error('RESEND_API_KEY is not configured (and no Ops platform relay configured)');
}
