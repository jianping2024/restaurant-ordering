import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  composeE164Phone,
  DEFAULT_PHONE_DIAL,
  filterPhoneCountries,
  findPhoneCountryByDial,
  isValidE164Phone,
  splitE164Phone,
} from './phone-input';

describe('phone-input', () => {
  it('defaults to Portugal +351 with flag', () => {
    assert.equal(DEFAULT_PHONE_DIAL, '351');
    const pt = findPhoneCountryByDial('351');
    assert.equal(pt?.code, 'PT');
    assert.equal(pt?.flag, '🇵🇹');
  });

  it('composes E.164 from dial code + typed number', () => {
    assert.equal(composeE164Phone('351', '912 345 678'), '+351912345678');
    assert.equal(composeE164Phone('351', '0912345678'), '+351912345678');
    assert.equal(composeE164Phone('351', '+44 7700 900123'), '+447700900123');
    assert.equal(composeE164Phone('351', '0044 7700900123'), '+447700900123');
    assert.equal(composeE164Phone('39', '06 1234 5678'), '+390612345678');
    assert.equal(composeE164Phone('351', '   '), '');
  });

  it('splits stored E.164 phones with longest matching prefix', () => {
    assert.deepEqual(splitE164Phone(null), { dial: '351', national: '' });
    assert.deepEqual(splitE164Phone(''), { dial: '351', national: '' });
    assert.deepEqual(splitE164Phone('+351 912 345 678'), { dial: '351', national: '912345678' });
    assert.deepEqual(splitE164Phone('+352621123456'), { dial: '352', national: '621123456' });
    assert.deepEqual(splitE164Phone('+86 13800138000'), { dial: '86', national: '13800138000' });
    assert.deepEqual(splitE164Phone('00447700900123'), { dial: '44', national: '7700900123' });
  });

  it('filters countries by code, dial, English, or Chinese name', () => {
    assert.ok(filterPhoneCountries('351').some((c) => c.code === 'PT'));
    assert.ok(filterPhoneCountries('+86').some((c) => c.code === 'CN'));
    assert.ok(filterPhoneCountries('法国').some((c) => c.code === 'FR'));
    assert.ok(filterPhoneCountries('spain').some((c) => c.code === 'ES'));
  });

  it('validates E.164 phone numbers and requires 9 digits for Portugal +351', () => {
    assert.equal(isValidE164Phone('+351912345678'), true);
    assert.equal(isValidE164Phone('+35191109252'), false); // 8 digits — rejected
    assert.equal(isValidE164Phone('+3519123456789'), false); // 10 digits — rejected
    assert.equal(isValidE164Phone('+447700900123'), true);
    assert.equal(isValidE164Phone(''), false);
    assert.equal(isValidE164Phone('912345678'), false);
  });
});
