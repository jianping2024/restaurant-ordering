import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deriveStoreCustomerKey } from './member-platform';

describe('deriveStoreCustomerKey', () => {
  it('is stable per store and version, and differs between them', () => {
    const key = deriveStoreCustomerKey('master', 'store-a', 1);
    // Fixed value: changing the recipe would void every card already issued.
    assert.equal(key, '9d022c98f4a69569c83cdeeb136bf874341db9261c00def9013ba404475fe2b6');
    assert.notEqual(key, deriveStoreCustomerKey('master', 'store-a', 2));
    assert.notEqual(key, deriveStoreCustomerKey('master', 'store-b', 1));
    assert.notEqual(key, deriveStoreCustomerKey('other', 'store-a', 1));
  });
});
