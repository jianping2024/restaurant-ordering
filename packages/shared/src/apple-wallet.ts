import http2 from 'node:http2';
import forge from 'node-forge';

/**
 * Apple Wallet (.pkpass) signing and APNs push helpers.
 * Server only — imported by subpath (`@mesa/shared/apple-wallet`), never from the package index.
 *
 * Private key material lives ONLY on Central Ops / Cloud env vars (never on on-prem store hosts).
 */

export type AppleWalletSigningConfig = {
  passTypeIdentifier: string;
  teamIdentifier: string;
  p12Base64: string;
  p12Password: string;
  wwdrCerBase64: string;
};

export type AppleWalletPublicConfig = {
  passTypeIdentifier: string;
  teamIdentifier: string;
};

type ParsedCredentials = {
  passCert: forge.pki.Certificate;
  privateKey: forge.pki.rsa.PrivateKey;
  wwdrCert: forge.pki.Certificate;
  certPem: string;
  keyPem: string;
};

const MAX_TOKENS_PER_PUSH_REQUEST = 50;
const APNS_HOST = 'https://api.push.apple.com:443';
const APNS_REQUEST_TIMEOUT_MS = 8000;

let cachedKey = '';
let cachedCreds: ParsedCredentials | null = null;

export function getAppleWalletSigningConfig(): AppleWalletSigningConfig | null {
  const passTypeIdentifier = process.env.APPLE_WALLET_PASS_TYPE_ID?.trim() || '';
  const teamIdentifier = process.env.APPLE_WALLET_TEAM_ID?.trim() || '';
  const p12Base64 = process.env.APPLE_WALLET_P12_BASE64?.trim() || '';
  const p12Password = process.env.APPLE_WALLET_P12_PASSWORD ?? '';
  const wwdrCerBase64 = process.env.APPLE_WALLET_WWDR_CER_BASE64?.trim() || '';
  if (!passTypeIdentifier || !teamIdentifier || !p12Base64 || !wwdrCerBase64) {
    return null;
  }
  return {
    passTypeIdentifier,
    teamIdentifier,
    p12Base64,
    p12Password,
    wwdrCerBase64,
  };
}

export function getAppleWalletPublicConfig(): AppleWalletPublicConfig | null {
  const cfg = getAppleWalletSigningConfig();
  if (!cfg) return null;
  return {
    passTypeIdentifier: cfg.passTypeIdentifier,
    teamIdentifier: cfg.teamIdentifier,
  };
}

export function isAppleWalletConfigured(): boolean {
  return getAppleWalletSigningConfig() !== null;
}

function parseCertificateBuffer(raw: Buffer): forge.pki.Certificate {
  const text = raw.toString('utf8');
  if (text.includes('-----BEGIN CERTIFICATE-----')) {
    return forge.pki.certificateFromPem(text);
  }
  const asn1 = forge.asn1.fromDer(raw.toString('binary'));
  return forge.pki.certificateFromAsn1(asn1);
}

function loadCredentials(config: AppleWalletSigningConfig): ParsedCredentials {
  const cacheKey = `${config.p12Base64.length}:${config.p12Base64.slice(0, 32)}:${config.wwdrCerBase64.length}:${config.p12Password.length}`;
  if (cachedCreds && cachedKey === cacheKey) return cachedCreds;

  const p12Der = Buffer.from(config.p12Base64, 'base64').toString('binary');
  const p12Asn1 = forge.asn1.fromDer(p12Der);
  const p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, false, config.p12Password);

  const keyBags = p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag });
  const plainKeyBags = p12.getBags({ bagType: forge.pki.oids.keyBag });
  const keyBag =
    keyBags[forge.pki.oids.pkcs8ShroudedKeyBag]?.[0] ??
    plainKeyBags[forge.pki.oids.keyBag]?.[0];
  if (!keyBag?.key) {
    throw new Error('apple_wallet_p12_missing_private_key');
  }

  const certBags = p12.getBags({ bagType: forge.pki.oids.certBag });
  const certBag = certBags[forge.pki.oids.certBag]?.[0];
  if (!certBag?.cert) {
    throw new Error('apple_wallet_p12_missing_certificate');
  }

  const wwdrRaw = Buffer.from(config.wwdrCerBase64, 'base64');
  const wwdrCert = parseCertificateBuffer(wwdrRaw);

  const privateKey = keyBag.key as forge.pki.rsa.PrivateKey;
  const passCert = certBag.cert;

  cachedCreds = {
    passCert,
    privateKey,
    wwdrCert,
    certPem: forge.pki.certificateToPem(passCert),
    keyPem: forge.pki.privateKeyToPem(privateKey),
  };
  cachedKey = cacheKey;
  return cachedCreds;
}

/**
 * Produce a detached PKCS#7 (CMS) DER signature for an Apple Wallet `manifest.json` string.
 * Only signs the manifest hash JSON; never logs or persists customer pass contents.
 */
export function signAppleWalletManifest(
  manifestJson: string,
  config: AppleWalletSigningConfig,
): Buffer {
  const creds = loadCredentials(config);
  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(manifestJson, 'utf8');
  p7.addCertificate(creds.wwdrCert);
  p7.addCertificate(creds.passCert);
  p7.addSigner({
    key: creds.privateKey,
    certificate: creds.passCert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date() as unknown as string },
    ],
  });
  p7.sign({ detached: true });
  const der = forge.asn1.toDer(p7.toAsn1()).getBytes();
  return Buffer.from(der, 'binary');
}

export function sanitizePushTokens(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const unique = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed || trimmed.length > 256 || !/^[A-Fa-f0-9]+$/.test(trimmed)) continue;
    unique.add(trimmed);
    if (unique.size >= MAX_TOKENS_PER_PUSH_REQUEST) break;
  }
  return Array.from(unique);
}

export type AppleWalletPushResult = {
  sent: number;
  failed: number;
  goneTokens: string[];
};

/**
 * Send empty APNs push notifications so registered iOS Wallet devices re-fetch the pass from
 * the store's own `webServiceURL`. Uses Node's built-in `node:http2` (no extra dependency).
 */
export async function sendAppleWalletPushNotifications(
  tokens: string[],
  config: AppleWalletSigningConfig,
): Promise<AppleWalletPushResult> {
  const cleanTokens = sanitizePushTokens(tokens);
  if (cleanTokens.length === 0) {
    return { sent: 0, failed: 0, goneTokens: [] };
  }

  const creds = loadCredentials(config);
  let sent = 0;
  let failed = 0;
  const goneTokens: string[] = [];

  await new Promise<void>((resolve) => {
    const client = http2.connect(APNS_HOST, {
      cert: creds.certPem,
      key: creds.keyPem,
    });
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      client.close();
      resolve();
    };
    client.on('error', () => {
      failed += cleanTokens.length - sent;
      finish();
    });

    let remaining = cleanTokens.length;
    const doneOne = () => {
      remaining -= 1;
      if (remaining <= 0) finish();
    };

    for (const token of cleanTokens) {
      const req = client.request({
        ':method': 'POST',
        ':path': `/3/device/${token}`,
        'apns-topic': config.passTypeIdentifier,
        'content-type': 'application/json',
      });
      req.setTimeout(APNS_REQUEST_TIMEOUT_MS, () => {
        failed += 1;
        req.close();
        doneOne();
      });
      let status = 0;
      req.on('response', (headers) => {
        const rawStatus = headers[':status'];
        status = typeof rawStatus === 'number' ? rawStatus : Number(rawStatus || 0);
      });
      req.on('end', () => {
        if (status >= 200 && status < 300) {
          sent += 1;
        } else {
          failed += 1;
          if (status === 410) goneTokens.push(token);
        }
        doneOne();
      });
      req.on('error', () => {
        failed += 1;
        doneOne();
      });
      req.end('{}');
    }
  });

  return { sent, failed, goneTokens };
}
