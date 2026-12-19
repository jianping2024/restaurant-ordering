import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fillTemplate } from '@/lib/i18n/fill-template';

describe('fillTemplate', () => {
  it('replaces known placeholders and keeps unknown ones', () => {
    assert.equal(fillTemplate('Mesa {name}', { name: '8' }), 'Mesa 8');
    assert.equal(fillTemplate('{name} ×{qty}', { name: 'Cola', qty: 2 }), 'Cola ×2');
    assert.equal(fillTemplate('{a} {b}', { a: 1 }), '1 {b}');
  });
});
