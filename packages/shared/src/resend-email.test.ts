import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePlatformEmailSendBody, sendResendEmail, EmailDeliveryError } from './resend-email';

const message = { to: 'delivered@resend.dev', subject: 'Test', text: 'Test', html: '<p>Test</p>', idempotencyKey: 'same-attempt' };
test('provider errors remain safe, structured and distinguishable', async () => {
  const original = globalThis.fetch;
  try {
    for (const [status, code] of [[401, 'email_authentication_failed'], [403, 'email_sender_forbidden'], [429, 'email_rate_limited'], [502, 'email_unavailable'], [422, 'email_rejected']] as const) {
      globalThis.fetch = async () => new Response('private provider details', { status });
      await assert.rejects(sendResendEmail(message, { apiKey: 'test' }), (e: unknown) => e instanceof EmailDeliveryError && e.code === code && !e.message.includes('private'));
    }
    globalThis.fetch = async () => { throw new Error('network timeout'); };
    await assert.rejects(sendResendEmail(message, { apiKey: 'test' }), (e: unknown) => e instanceof EmailDeliveryError && e.code === 'email_unavailable');
  } finally { globalThis.fetch = original; }
});
test('configured sender and idempotency key reach provider, accepted ID returns', async () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = async (_url, init) => {
      assert.equal(new Headers(init?.headers).get('Idempotency-Key'), 'same-attempt');
      assert.equal(JSON.parse(String(init?.body)).reply_to, process.env.EMAIL_REPLY_TO || 'hello@oulin.eu');
      assert.match(JSON.parse(String(init?.body)).from, /noreply@mail.oulin.eu/);
      return Response.json({ id: 'accepted-id' });
    };
    assert.deepEqual(await sendResendEmail(message, { apiKey: 'test', fromEnv: 'noreply@mail.oulin.eu' }), { provider: 'resend', providerMessageId: 'accepted-id' });
  } finally { globalThis.fetch = original; }
});
test('parsePlatformEmailSendBody validates attachments and rejects unsafe entries', () => {
  const zipContent = Buffer.from('PK\x03\x04saft').toString('base64');
  const parsed = parsePlatformEmailSendBody({
    ...message,
    attachments: [{ filename: 'saft_517535009_2026-11.zip', content: zipContent, contentType: 'application/zip' }],
  });
  assert.ok(parsed?.attachments);
  assert.equal(parsed.attachments.length, 1);
  assert.equal(parsed.attachments[0].filename, 'saft_517535009_2026-11.zip');

  assert.equal(parsePlatformEmailSendBody({
    ...message,
    attachments: [{ filename: '../evil.zip', content: zipContent, contentType: 'application/zip' }],
  }), null);
  assert.equal(parsePlatformEmailSendBody({
    ...message,
    attachments: [{ filename: 'ok.zip', content: 'not-valid-base64!!!', contentType: 'application/zip' }],
  }), null);
});
test('sendResendEmail forwards attachments using Resend content_type field', async () => {
  const original = globalThis.fetch;
  const zipContent = Buffer.from('PK\x03\x04saft').toString('base64');
  try {
    globalThis.fetch = async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      assert.deepEqual(body.attachments, [{
        filename: 'saft.zip',
        content: zipContent,
        content_type: 'application/zip',
      }]);
      return Response.json({ id: 'att-id' });
    };
    const res = await sendResendEmail(
      { ...message, attachments: [{ filename: 'saft.zip', content: zipContent, contentType: 'application/zip' }] },
      { apiKey: 'test', fromEnv: 'noreply@mail.oulin.eu' },
    );
    assert.deepEqual(res, { provider: 'resend', providerMessageId: 'att-id' });
  } finally { globalThis.fetch = original; }
});
