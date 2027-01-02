import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  formatChainEur,
  formatChainEurCompact,
  formatChainHm,
  formatChainSharePct,
  formatChainShortDate,
  formatChainSyncLabel,
  summarizeSnapshotObject,
} from '@/lib/chain/chain-boss-format';
import type { ChainStore } from '@/lib/chain/chain-summary';

describe('chain-boss-format', () => {
  it('formats euro values consistently with grouping', () => {
    assert.match(formatChainEur(1234.5), /^€1[\s\u00a0\u202f]234,50$/);
    assert.match(formatChainEurCompact(1234.6), /^€1[\s\u00a0\u202f]235$/);
  });

  it('formats short dates and times safely', () => {
    assert.equal(formatChainShortDate('2027-01-05'), '01-05');
    assert.equal(formatChainShortDate('01-05'), '01-05');
    assert.equal(formatChainHm('invalid-date'), '--:--');
  });

  it('computes rounded share labels and clamped bar widths', () => {
    assert.deepEqual(formatChainSharePct(0, 100), { label: '0%', barWidth: 0 });
    assert.deepEqual(formatChainSharePct(0.4, 100), { label: '<1%', barWidth: 2 });
    assert.deepEqual(formatChainSharePct(35, 100), { label: '35%', barWidth: 35 });
    assert.deepEqual(formatChainSharePct(150, 100), { label: '150%', barWidth: 100 });
  });

  it('formats store sync labels deterministically', () => {
    const now = new Date('2027-01-01T12:00:00Z');
    const baseStore = {
      id: 's1',
      slug: 'demo',
      name: 'Demo',
      deploymentMode: 'on_prem',
      lastSyncedAt: null,
    } as ChainStore;

    assert.equal(formatChainSyncLabel({ ...baseStore, deploymentMode: 'cloud' }, now).label, '云端实时');
    assert.equal(formatChainSyncLabel(baseStore, now).label, '待首次同步');
    assert.equal(
      formatChainSyncLabel({ ...baseStore, lastSyncedAt: '2027-01-01T11:59:00Z' }, now).label,
      '刚刚已同步',
    );
    assert.equal(
      formatChainSyncLabel({ ...baseStore, lastSyncedAt: '2027-01-01T11:40:00Z' }, now).label,
      '20 分钟前已同步',
    );
    assert.equal(
      formatChainSyncLabel({ ...baseStore, lastSyncedAt: '2027-01-01T09:00:00Z' }, now).label,
      '3 小时前同步',
    );
  });

  it('summarizes non-empty snapshot entries up to 6 items', () => {
    const lines = summarizeSnapshotObject({
      a: 1,
      b: null,
      c: '',
      d: { x: true },
      e: 'ok',
      f: 2,
      g: 3,
      h: 4,
      i: 5,
    });
    assert.equal(lines.length, 6);
    assert.equal(lines[0], 'a: 1');
    assert.equal(lines[1], 'd: {"x":true}');
  });
});
