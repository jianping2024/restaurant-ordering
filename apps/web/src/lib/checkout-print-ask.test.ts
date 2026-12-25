import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { shouldAutoIssueFiscalAfterCollect } from './checkout-print-ask';

describe('shouldAutoIssueFiscalAfterCollect', () => {
  it('is false when fiscal is off', () => {
    assert.equal(
      shouldAutoIssueFiscalAfterCollect({
        fiscal: false,
        paymentMethod: 'MULTIBANCO',
        customerNif: '502757191',
      }),
      false,
    );
  });

  it('is true for MULTIBANCO / MIXED without NIF', () => {
    assert.equal(
      shouldAutoIssueFiscalAfterCollect({
        fiscal: true,
        paymentMethod: 'MULTIBANCO',
        customerNif: '',
      }),
      true,
    );
    assert.equal(
      shouldAutoIssueFiscalAfterCollect({
        fiscal: true,
        paymentMethod: 'MIXED',
        customerNif: '',
      }),
      true,
    );
  });

  it('is true for CASH with valid NIF', () => {
    assert.equal(
      shouldAutoIssueFiscalAfterCollect({
        fiscal: true,
        paymentMethod: 'CASH',
        customerNif: '502757191',
      }),
      true,
    );
  });

  it('is false for CASH without NIF', () => {
    assert.equal(
      shouldAutoIssueFiscalAfterCollect({
        fiscal: true,
        paymentMethod: 'CASH',
        customerNif: '',
      }),
      false,
    );
  });

  it('is false for CASH with invalid NIF', () => {
    assert.equal(
      shouldAutoIssueFiscalAfterCollect({
        fiscal: true,
        paymentMethod: 'CASH',
        customerNif: '123456780',
      }),
      false,
    );
  });
});
