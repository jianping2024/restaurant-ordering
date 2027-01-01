import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildMemberCodeEmail, buildMemberEmailChangedNotice } from '@/lib/customers/member-email';

const store = { name: 'A & B <x>', address: 'Rua 1', phone: null, logoUrl: null, publicOrigin: null };

describe('member e-mails', () => {
  it('carry the code, and the link only when there is one', () => {
    for (const locale of ['pt', 'en', 'zh'] as const) {
      const link = 'https://s.example.com/s/member/confirm#abc';
      const withLink = buildMemberCodeEmail({ locale, store, code: '012345', link });
      assert.match(withLink.subject, /012345/);
      assert.ok(withLink.text.includes(link) && withLink.html.includes(link));
      assert.ok(withLink.html.includes('A &amp; B &lt;x&gt;') && !withLink.html.includes('<x>'));
      const codeOnly = buildMemberCodeEmail({ locale, store, code: '012345', link: null });
      assert.ok(codeOnly.html.includes('012345') && !codeOnly.html.includes('href='));
    }
  });

  it('the notice to the old address has no link and no e-mail address of the member', () => {
    const notice = buildMemberEmailChangedNotice({ locale: 'zh', store });
    assert.ok(!notice.html.includes('href='));
    assert.deepEqual(notice.text.match(/\S+@\S+/g)?.length, 1); // only hello@oulin.eu
  });
});
