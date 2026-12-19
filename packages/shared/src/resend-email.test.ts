import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sendResendEmail, EmailDeliveryError } from './resend-email';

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
