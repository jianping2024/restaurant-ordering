import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MENU_IMAGE_ASPECT_RATIO,
  MENU_IMAGE_OBJECT_FIT_CLASS,
  MENU_IMAGE_WELL_BG_CLASS,
  mapCustomerMenuCatalogImageUrls,
  menuImageLetterboxLayout,
  menuImageObjectPath,
  menuItemThumbRefLookupFromRows,
  resolveMenuImageDisplayUrl,
  resolveMenuImageThumbDisplayUrl,
} from './menu-image';
import { menuMediaKeyFromPublicRef } from '@mesa/shared';

describe('menuImageObjectPath', () => {
  it('nests a unique object key under restaurant and item', () => {
    assert.equal(
      menuImageObjectPath('rid', 'item', 'image/jpeg', 'obj-1'),
      'rid/item/obj-1.jpg',
    );
    assert.equal(
      menuImageObjectPath('rid', 'item', 'image/webp', 'obj-2'),
      'rid/item/obj-2.webp',
    );
  });

  it('round-trips through public URL path extraction', () => {
    const path = menuImageObjectPath('rid', 'item', 'image/png', 'abc');
    const url = `/storage/v1/object/public/menu-images/${path}`;
    assert.equal(menuMediaKeyFromPublicRef(url), path);
  });
});

describe('menuItemThumbRefLookupFromRows', () => {
  it('prefers list thumb, falls back to image_url, skips empty', () => {
    assert.deepEqual(
      menuItemThumbRefLookupFromRows([
        { id: 'a', image_url: ' /storage/v1/object/public/menu-images/a.jpg ', list_image_url: null },
        { id: 'b', image_url: null, list_image_url: null },
        { id: 'c', image_url: '   ' },
        { id: 'd', image_url: '/x/d.jpg', list_image_url: ' /x/d-list.webp ' },
      ]),
      {
        a: '/storage/v1/object/public/menu-images/a.jpg',
        d: '/x/d-list.webp',
      },
    );
  });
});

describe('resolveMenuImageDisplayUrl', () => {
  const sample =
    'http://127.0.0.1:54321/storage/v1/object/public/menu-images/r1/item.jpg';
  const relative = '/storage/v1/object/public/menu-images/r1/item.jpg';

  it('returns null for empty url', () => {
    assert.equal(resolveMenuImageDisplayUrl(null), null);
    assert.equal(resolveMenuImageDisplayUrl(''), null);
  });

  it('keeps R2 public CDN refs unchanged', () => {
    const r2 = 'https://media.farvoo.com/r1/item/obj.jpg';
    assert.equal(resolveMenuImageDisplayUrl(r2), r2);
  });

  it('keeps root-relative storage paths', () => {
    assert.equal(resolveMenuImageDisplayUrl(relative), relative);
  });

  it('strips local absolute hosts to root-relative', () => {
    assert.equal(resolveMenuImageDisplayUrl(sample), relative);
    assert.equal(
      resolveMenuImageDisplayUrl(
        'http://172.20.10.4:54321/storage/v1/object/public/menu-images/r1/item.jpg',
      ),
      relative,
    );
    assert.equal(
      resolveMenuImageDisplayUrl(
        'http://localhost:54321/storage/v1/object/public/menu-images/r1/item.jpg',
      ),
      relative,
    );
  });

  it('leaves cloud supabase urls unchanged', () => {
    const cloud =
      'https://abc.supabase.co/storage/v1/object/public/menu-images/r1/item.jpg';
    assert.equal(resolveMenuImageDisplayUrl(cloud), cloud);
  });
});

describe('resolveMenuImageThumbDisplayUrl', () => {
  const full = '/storage/v1/object/public/menu-images/r1/full.jpg';
  const list = '/storage/v1/object/public/menu-images/r1/list.jpg';

  it('prefers list_image_url for list wells', () => {
    assert.equal(
      resolveMenuImageThumbDisplayUrl({ image_url: full, list_image_url: list }, 56),
      list,
    );
    assert.equal(
      resolveMenuImageThumbDisplayUrl({ image_url: full, list_image_url: list }, 40),
      list,
    );
  });

  it('falls back to image_url when list is missing', () => {
    assert.equal(
      resolveMenuImageThumbDisplayUrl({ image_url: full, list_image_url: null }, 56),
      full,
    );
  });

  it('uses list thumb up to 160 CSS px (320 px thumb covers DPR 2)', () => {
    assert.equal(
      resolveMenuImageThumbDisplayUrl({ image_url: full, list_image_url: list }, 160),
      list,
    );
  });

  it('uses full image_url above 160 CSS px (detail hero)', () => {
    assert.equal(
      resolveMenuImageThumbDisplayUrl({ image_url: full, list_image_url: list }, 161),
      full,
    );
  });
});

describe('mapCustomerMenuCatalogImageUrls', () => {
  it('normalizes each menu item image_url to root-relative for local storage', () => {
    const catalog = {
      menuItems: [
        {
          image_url:
            'http://127.0.0.1:54321/storage/v1/object/public/menu-images/r1/a.jpg',
        },
      ],
      menuCategories: [],
    };
    const mapped = mapCustomerMenuCatalogImageUrls(catalog);
    assert.equal(
      mapped.menuItems[0]?.image_url,
      '/storage/v1/object/public/menu-images/r1/a.jpg',
    );
  });
});

describe('menuImageLetterboxLayout', () => {
  it('uses sole 4:3 menu aspect', () => {
    assert.equal(MENU_IMAGE_ASPECT_RATIO, 4 / 3);
  });

  it('uses sole contain fit class for display', () => {
    assert.equal(MENU_IMAGE_OBJECT_FIT_CLASS, 'object-contain object-center');
    assert.doesNotMatch(MENU_IMAGE_OBJECT_FIT_CLASS, /object-cover/);
  });

  it('uses sole white well fill matching letterbox canvas', () => {
    assert.equal(MENU_IMAGE_WELL_BG_CLASS, 'bg-white');
    assert.doesNotMatch(MENU_IMAGE_WELL_BG_CLASS, /brand-border/);
  });

  it('pads top/bottom on wider sources (no crop)', () => {
    const r = menuImageLetterboxLayout(1600, 900);
    assert.equal(r.drawW, 1600);
    assert.equal(r.drawH, 900);
    assert.ok(Math.abs(r.outW / r.outH - MENU_IMAGE_ASPECT_RATIO) < 1e-9);
    assert.ok(r.offsetY > 0);
    assert.equal(r.offsetX, 0);
  });

  it('pads left/right on taller sources (no crop)', () => {
    const r = menuImageLetterboxLayout(900, 1600);
    assert.equal(r.drawW, 900);
    assert.equal(r.drawH, 1600);
    assert.ok(Math.abs(r.outW / r.outH - MENU_IMAGE_ASPECT_RATIO) < 1e-9);
    assert.ok(r.offsetX > 0);
    assert.equal(r.offsetY, 0);
  });

  it('keeps full frame when already 4:3', () => {
    const r = menuImageLetterboxLayout(1200, 900);
    assert.deepEqual(r, {
      outW: 1200,
      outH: 900,
      drawW: 1200,
      drawH: 900,
      offsetX: 0,
      offsetY: 0,
    });
  });
});
