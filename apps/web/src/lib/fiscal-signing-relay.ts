import 'server-only';

import { loadPlatformLicenseConfig } from '@/lib/license-platform-config';

const RELAY_TIMEOUT_MS = 12_000;

export function isOnPremFiscalSigningRelay(): boolean {
  return process.env.MESA_ON_PREM === '1';
}

export type RelayRegisterResult =
  | { ok: true; installation_id: string; status: string }
  | { ok: false; error: string; status: number; detail?: string };

export type RelayProvisionResult =
  | {
      ok: true;
      installation_id: string;
      signing_key_version: number;
      product_public_key_pem: string;
      wrapped_private_key: string;
    }
  | { ok: false; error: string; status: number; detail?: string };

/** Relay on-prem Agent device registration to Central Ops `/api/platform/fiscal-signing/register`. */
export async function relayFiscalSigningRegister(input: {
  deviceId: string;
  devicePublicKey: string;
}): Promise<RelayRegisterResult> {
  const platform = loadPlatformLicenseConfig();
  if (!platform) {
    return {
      ok: false,
      error: 'platform_not_configured',
      status: 503,
      detail: 'on-prem store must be claimed to Central Ops before registering fiscal device',
    };
  }

  let res: Response;
  try {
    res = await fetch(`${platform.platformUrl}/api/platform/fiscal-signing/register`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${platform.checkinCredential}`,
        'Content-Type': 'application/json',
      },
      signal: AbortSignal.timeout(RELAY_TIMEOUT_MS),
      body: JSON.stringify({
        device_id: input.deviceId,
        device_public_key: input.devicePublicKey,
      }),
    });
  } catch (err) {
    return {
      ok: false,
      error: 'platform_unreachable',
      status: 502,
      detail: err instanceof Error ? err.message : 'network error',
    };
  }

  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    installation_id?: string;
    status?: string;
    error?: string;
    detail?: string;
  };
  if (!res.ok || !json.ok || !json.installation_id || !json.status) {
    return {
      ok: false,
      error: json.error || 'platform_register_failed',
      status: res.ok ? 502 : res.status,
      detail: json.detail,
    };
  }

  return {
    ok: true,
    installation_id: json.installation_id,
    status: json.status,
  };
}

/** Relay on-prem Agent wrapped key pull to Central Ops `/api/platform/fiscal-signing/provision`. */
export async function relayFiscalSigningProvision(input: {
  deviceId: string;
}): Promise<RelayProvisionResult> {
  const platform = loadPlatformLicenseConfig();
  if (!platform) {
    return {
      ok: false,
      error: 'platform_not_configured',
      status: 503,
      detail: 'on-prem store must be claimed to Central Ops before pulling fiscal key',
    };
  }

  const url = `${platform.platformUrl}/api/platform/fiscal-signing/provision?device_id=${encodeURIComponent(input.deviceId)}`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${platform.checkinCredential}`,
      },
      signal: AbortSignal.timeout(RELAY_TIMEOUT_MS),
    });
  } catch (err) {
    return {
      ok: false,
      error: 'platform_unreachable',
      status: 502,
      detail: err instanceof Error ? err.message : 'network error',
    };
  }

  const json = (await res.json().catch(() => ({}))) as {
    installation_id?: string;
    signing_key_version?: number;
    product_public_key_pem?: string;
    wrapped_private_key?: string;
    error?: string;
    detail?: string;
  };
  if (!res.ok) {
    return {
      ok: false,
      error: json.error || 'platform_provision_failed',
      status: res.status,
      detail: json.detail,
    };
  }
  if (!json.installation_id || !json.product_public_key_pem || !json.wrapped_private_key) {
    return {
      ok: false,
      error: 'incomplete_provision_payload',
      status: 502,
    };
  }

  return {
    ok: true,
    installation_id: json.installation_id,
    signing_key_version: json.signing_key_version || 1,
    product_public_key_pem: json.product_public_key_pem,
    wrapped_private_key: json.wrapped_private_key,
  };
}
