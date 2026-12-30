import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatDecimalInputValue,
  normalizeDecimalInput,
  parseDecimalInput,
  parseOptionalDecimal,
  roundMoney,
} from './decimal-input';

describe('decimal-input', () => {
  it('normalizes EU commas, fullwidth dots, leading zeros, and caps at 2 decimals', () => {
    assert.equal(normalizeDecimalInput(''), '');
    assert.equal(normalizeDecimalInput('05,55'), '5.55');
    assert.equal(normalizeDecimalInput('00.559'), '0.55');
    assert.equal(normalizeDecimalInput('.5'), '0.5');
    assert.equal(normalizeDecimalInput('12，345'), '12.34');
    assert.equal(normalizeDecimalInput('abc1.2.3'), '1.23');
    assert.equal(normalizeDecimalInput('12.'), '12.');
  });

  it('parses optional decimals returning null for empty and rounding to cents', () => {
    assert.equal(parseOptionalDecimal(''), null);
    assert.equal(parseOptionalDecimal('abc'), null);
    assert.equal(parseOptionalDecimal('0,55'), 0.55);
    assert.equal(parseOptionalDecimal('12.345', { min: 0, max: 50 }), 12.34);
    assert.equal(parseOptionalDecimal('99', { min: 0, max: 50 }), 50);
  });

  it('parses bounded decimals defaulting empty to min or 0', () => {
    assert.equal(parseDecimalInput(''), 0);
    assert.equal(parseDecimalInput('', { min: 1 }), 1);
    assert.equal(parseDecimalInput('0.55', { min: 0, max: 50 }), 0.55);
  });

  it('formats finite numbers and handles non-finite as 0', () => {
    assert.equal(formatDecimalInputValue(0.55), '0.55');
    assert.equal(formatDecimalInputValue(NaN), '0');
    assert.equal(roundMoney(1.005 + 0.001), 1.01);
  });
});
