import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DETAIL_CAROUSEL_MOUNT_RADIUS,
  resolveDetailBrowseItems,
  shouldMountDetailSlide,
} from './customer-menu-item-detail-browse';

describe('resolveDetailBrowseItems', () => {
  const a = { id: 'a' };
  const b = { id: 'b' };
  const c = { id: 'c' };
  const d = { id: 'd' };

  it('returns empty when detailItemId is null', () => {
    assert.deepEqual(
      resolveDetailBrowseItems({
        detailItemId: null,
        currentItems: [a, b],
        recommendedItems: [c],
        servedItems: [a, b, c, d],
      }),
      [],
    );
  });

  it('prefers currentItems when item is in the active category list', () => {
    assert.deepEqual(
      resolveDetailBrowseItems({
        detailItemId: 'b',
        currentItems: [a, b],
        recommendedItems: [b, c],
        servedItems: [a, b, c, d],
      }),
      [a, b],
    );
  });

  it('falls back to recommendedItems when item is opened from recommended rail', () => {
    assert.deepEqual(
      resolveDetailBrowseItems({
        detailItemId: 'c',
        currentItems: [a, b],
        recommendedItems: [c],
        servedItems: [a, b, c, d],
      }),
      [c],
    );
  });

  it('falls back to servedItems when item is opened from search or cart', () => {
    assert.deepEqual(
      resolveDetailBrowseItems({
        detailItemId: 'd',
        currentItems: [a, b],
        recommendedItems: [c],
        servedItems: [a, b, c, d],
      }),
      [a, b, c, d],
    );
  });

  it('returns empty when item is not in any served list', () => {
    assert.deepEqual(
      resolveDetailBrowseItems({
        detailItemId: 'missing',
        currentItems: [a, b],
        recommendedItems: [c],
        servedItems: [a, b, c, d],
      }),
      [],
    );
  });
});

describe('shouldMountDetailSlide', () => {
  it('mounts active slide and neighbors within radius', () => {
    assert.equal(DETAIL_CAROUSEL_MOUNT_RADIUS, 2);
    assert.equal(shouldMountDetailSlide(0, 3), false);
    assert.equal(shouldMountDetailSlide(1, 3), true);
    assert.equal(shouldMountDetailSlide(3, 3), true);
    assert.equal(shouldMountDetailSlide(5, 3), true);
    assert.equal(shouldMountDetailSlide(6, 3), false);
  });
});
