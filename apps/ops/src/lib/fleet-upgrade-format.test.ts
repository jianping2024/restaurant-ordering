import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { formatDisk, formatElapsed, formatRelative } from '@/lib/fleet-upgrade-format';

describe('formatRelative', () => {
  const now = Date.parse('2027-01-01T12:00:00Z');

  it('handles missing and invalid timestamps', () => {
    assert.equal(formatRelative(null, now), '从未上报');
    assert.equal(formatRelative('not-a-date', now), '未知');
  });

  it('formats seconds, minutes, hours, and days', () => {
    assert.equal(formatRelative('2027-01-01T11:59:45Z', now), '刚刚');
    assert.equal(formatRelative('2027-01-01T12:05:00Z', now), '刚刚');
    assert.equal(formatRelative('2027-01-01T11:55:00Z', now), '5 分钟前');
    assert.equal(formatRelative('2027-01-01T09:00:00Z', now), '3 小时前');
    assert.equal(formatRelative('2026-12-29T12:00:00Z', now), '3 天前');
  });
});

describe('formatElapsed', () => {
  it('formats seconds, minutes, and hours', () => {
    assert.equal(formatElapsed(42), '42s');
    assert.equal(formatElapsed(125), '2m 5s');
    assert.equal(formatElapsed(3725), '1h 2m');
  });
});

describe('formatDisk', () => {
  it('formats null, MB, and GB', () => {
    assert.equal(formatDisk(null), '—');
    assert.equal(formatDisk(512), '512 MB');
    assert.equal(formatDisk(2048), '2.0 GB');
    assert.equal(formatDisk(1536), '1.5 GB');
  });
});
