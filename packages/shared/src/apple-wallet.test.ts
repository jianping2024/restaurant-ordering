import assert from 'node:assert/strict';
import test from 'node:test';
import forge from 'node-forge';
import {
  sanitizePushTokens,
  signAppleWalletManifest,
  type AppleWalletSigningConfig,
} from './apple-wallet';

function makeTestSigningConfig(): AppleWalletSigningConfig {
  const keys = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  cert.validity.notBefore = new Date(Date.now() - 60_000);
  cert.validity.notAfter = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const attrs = [{ name: 'commonName', value: 'pass.test.oulin' }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());

  const p12Asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], 'test-pass', {
    algorithm: '3des',
  });
  const p12Der = forge.asn1.toDer(p12Asn1).getBytes();
  const certDer = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();

  return {
    passTypeIdentifier: 'pass.test.oulin',
    teamIdentifier: 'TESTTEAMID',
    p12Base64: Buffer.from(p12Der, 'binary').toString('base64'),
    p12Password: 'test-pass',
    wwdrCerBase64: Buffer.from(certDer, 'binary').toString('base64'),
  };
}

test('sanitizePushTokens keeps unique hex tokens only', () => {
  const tokens = sanitizePushTokens([
    'ABCDEF1234',
    'ABCDEF1234',
    'not-hex!',
    '',
    42,
    '  0123456789abcdef  ',
  ]);
  assert.deepEqual(tokens, ['ABCDEF1234', '0123456789abcdef']);
});

test('signAppleWalletManifest emits a non-empty DER PKCS#7 detached signature', () => {
  const cfg = makeTestSigningConfig();
  const manifest = JSON.stringify({ 'pass.json': 'da39a3ee5e6b4b0d3255bfef95601890afd80709' });
  const sig = signAppleWalletManifest(manifest, cfg);
  assert.ok(sig.byteLength > 200);
  // DER SEQUENCE tag
  assert.equal(sig[0], 0x30);
});
