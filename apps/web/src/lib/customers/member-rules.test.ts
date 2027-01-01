import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  parseBirthday,
  parseIdentifyInput,
  parseMemberEmail,
  parseMemberOtp,
  parseMemberProfile,
} from '@/lib/customers/member-rules';

describe('parseIdentifyInput', () => {
  it('tells a scanned card, a member code and a phone number apart', () => {
    const card = '0123456789ABCDEF0123456789ABCDEF';
    assert.deepEqual(parseIdentifyInput(`${card.toLowerCase()}\n`), { method: 'card', value: card });
    assert.deepEqual(parseIdentifyInput(' k7m 2qz '), { method: 'code', value: 'K7M2QZ' });
    assert.deepEqual(parseIdentifyInput('912 345 678'), { method: 'phone', value: '+351912345678' });
    assert.deepEqual(parseIdentifyInput('+34 612345678'), { method: 'phone', value: '+34612345678' });
  });

  it('refuses anything else, including characters a code never has', () => {
    for (const raw of ['', 'K0M2QZ', 'KIM2QZ', '12345', 'x'.repeat(65), null, 5]) {
      assert.equal(parseIdentifyInput(raw), null);
    }
  });
});

describe('member form values', () => {
  it('normalises the e-mail and the code', () => {
    assert.equal(parseMemberEmail('  Ana@X.PT '), 'ana@x.pt');
    assert.equal(parseMemberEmail('ana@'), null);
    assert.equal(parseMemberOtp(' 012 345 '), '012345');
    assert.equal(parseMemberOtp('12345'), null);
  });

  it('a birthday is a real day in the past', () => {
    assert.equal(parseBirthday('1990-02-28', '2027-01-01'), '1990-02-28');
    for (const raw of ['1990-02-30', '2027-01-01', '1899-12-31', '28/02/1990', '']) {
      assert.equal(parseBirthday(raw, '2027-01-01'), null);
    }
  });

  it('an empty phone and birthday are allowed, wrong ones are named', () => {
    const today = '2027-01-01';
    assert.deepEqual(parseMemberProfile({ name: ' Ana  B ', phone: '', birthday: '' }, today), {
      ok: true,
      input: { name: 'Ana B', phone: null, birthday: null, marketingOptIn: false },
    });
    assert.deepEqual(parseMemberProfile({ name: '' }, today), { ok: false, field: 'name' });
    assert.deepEqual(parseMemberProfile({ name: 'A', phone: '12' }, today), { ok: false, field: 'phone' });
    assert.deepEqual(parseMemberProfile({ name: 'A', birthday: '2030-01-01' }, today), {
      ok: false,
      field: 'birthday',
    });
  });
});
