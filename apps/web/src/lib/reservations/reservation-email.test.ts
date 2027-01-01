import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { resolvePublicEmailLogoUrl } from '@/lib/email/store-email-layout';
import { buildReservationDecisionEmail } from '@/lib/reservations/reservation-email';

describe('resolvePublicEmailLogoUrl', () => {
  it('uses the supplied store origin for relative logos and declines LAN or ambiguous URLs', () => {
    for (const host of ['one.example.com', 'two.example.com']) {
      assert.equal(resolvePublicEmailLogoUrl('/storage/v1/logo.png', 'https://' + host), 'https://' + host + '/storage/v1/logo.png');
    }
    assert.equal(resolvePublicEmailLogoUrl('/logo.png', 'https://192.168.1.199'), null);
    assert.equal(resolvePublicEmailLogoUrl('//other.example.com/logo.png', 'https://one.example.com'), null);
  });

  it('keeps https URLs unchanged', () => {
    assert.equal(
      resolvePublicEmailLogoUrl('https://cdn.oulin.eu/logo.webp', 'https://grandefortuna.oulin.eu'),
      'https://cdn.oulin.eu/logo.webp',
    );
  });

  it('prepends https publicOrigin to relative storage paths', () => {
    assert.equal(
      resolvePublicEmailLogoUrl(
        '/storage/v1/object/public/menu-images/store/logo.jpg',
        'https://grandefortuna.oulin.eu/',
      ),
      'https://grandefortuna.oulin.eu/storage/v1/object/public/menu-images/store/logo.jpg',
    );
  });

  it('returns null for relative paths when origin is localhost or missing', () => {
    assert.equal(
      resolvePublicEmailLogoUrl('/storage/v1/object/public/menu-images/store/logo.jpg', 'http://localhost:3000'),
      null,
    );
    assert.equal(resolvePublicEmailLogoUrl(null, 'https://grandefortuna.oulin.eu'), null);
  });
});

describe('buildReservationDecisionEmail', () => {
  it('builds localized confirmed email with logo, note, and escaped HTML', () => {
    const mail = buildReservationDecisionEmail({
      kind: 'confirmed',
      locale: 'pt',
      restaurantName: 'Grandefortuna <Lisboa>',
      restaurantAddress: 'Rua Exemplo 123',
      restaurantPhone: '+351210000000',
      logoUrl: '/storage/v1/object/public/menu-images/gf/logo.jpg',
      publicOrigin: 'https://grandefortuna.oulin.eu',
      guestName: 'Maria & João',
      reservationDate: '2026-12-19',
      slotTime: '20:00',
      partySize: 4,
      merchantNote: 'Mesa <janela>',
    });

    assert.ok(mail.subject.includes('Reserva confirmada'));
    assert.ok(mail.html.includes('https://grandefortuna.oulin.eu/storage/v1/object/public/menu-images/gf/logo.jpg'));
    assert.ok(mail.html.includes('Maria &amp; João'));
    assert.ok(mail.html.includes('Mesa &lt;janela&gt;'));
    assert.ok(mail.html.includes('hello@oulin.eu'));
    assert.ok(mail.text.includes('Mesa <janela>'));
  });

  it('falls back to monogram badge when logo is missing', () => {
    const mail = buildReservationDecisionEmail({
      kind: 'declined',
      locale: 'zh',
      restaurantName: 'Grandefortuna',
      guestName: '陈先生',
      reservationDate: '2026-12-19',
      slotTime: '20:00',
      partySize: 6,
    });

    assert.ok(mail.subject.includes('Grandefortuna'));
    assert.ok(!mail.html.includes('<img '));
    assert.ok(mail.html.includes('>G<'));
    assert.ok(mail.html.includes('请勿直接回复此邮件'));
  });
});
