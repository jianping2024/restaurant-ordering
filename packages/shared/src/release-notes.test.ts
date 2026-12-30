import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  RELEASE_NOTES,
  RELEASE_NOTES_COPY,
  formatReleaseTriggerLabel,
  isCurrentRelease,
} from './release-notes.ts';

describe('RELEASE_NOTES', () => {
  it('contains unique, non-empty, well-formed entries', () => {
    assert.ok(RELEASE_NOTES.length > 0);
    const seen = new Set<string>();
    for (const entry of RELEASE_NOTES) {
      assert.ok(entry.version.trim().length > 0);
      assert.ok(!seen.has(entry.version), `duplicate version: ${entry.version}`);
      seen.add(entry.version);
      assert.match(entry.date, /^\d{4}-\d{2}-\d{2}$/);
      assert.ok(entry.title.trim().length > 0);
      assert.ok(entry.items.length > 0);
      for (const item of entry.items) {
        assert.ok(item.trim().length > 0);
      }
    }
  });
});

describe('isCurrentRelease', () => {
  it('matches trimmed versions and returns false for empty current version', () => {
    assert.equal(isCurrentRelease('mesa-web-v2026.12.30-han23', 'mesa-web-v2026.12.30-han23'), true);
    assert.equal(isCurrentRelease('mesa-web-v2026.12.30-han23', ' mesa-web-v2026.12.30-han23 '), true);
    assert.equal(isCurrentRelease('mesa-web-v2026.12.30-han23', 'mesa-web-v2026.12.30-han22'), false);
    assert.equal(isCurrentRelease('mesa-web-v2026.12.30-han23', ''), false);
  });
});

describe('formatReleaseTriggerLabel', () => {
  it('formats version with app prefix or falls back when empty', () => {
    assert.equal(formatReleaseTriggerLabel('v1.2.3'), 'Mesa Web v1.2.3');
    assert.equal(formatReleaseTriggerLabel('v1.2.3', 'Mesa Ops'), 'Mesa Ops v1.2.3');
    assert.equal(formatReleaseTriggerLabel('   '), RELEASE_NOTES_COPY.triggerFallback);
  });
});
