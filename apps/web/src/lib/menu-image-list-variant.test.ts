import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import sharp from 'sharp';
import { menuImageListObjectKey, renderMenuImageListVariant } from './menu-image-list-variant';

async function jpeg(width: number, height: number, orientation?: number): Promise<Uint8Array> {
  let img = sharp({
    create: { width, height, channels: 3, background: { r: 200, g: 50, b: 50 } },
  }).jpeg();
  if (orientation) img = img.withMetadata({ orientation });
  return new Uint8Array(await img.toBuffer());
}

describe('renderMenuImageListVariant', () => {
  it('fits the longest edge into 320 px webp, no metadata', async () => {
    const out = await renderMenuImageListVariant(await jpeg(1280, 960), 'image/jpeg');
    assert.ok(out);
    const meta = await sharp(out).metadata();
    assert.equal(meta.format, 'webp');
    assert.equal(meta.width, 320);
    assert.equal(meta.height, 240);
    assert.equal(meta.exif, undefined);
  });

  it('applies EXIF orientation (rotated 90° source becomes portrait)', async () => {
    const out = await renderMenuImageListVariant(await jpeg(800, 600, 6), 'image/jpeg');
    const meta = await sharp(out!).metadata();
    assert.equal(meta.width, 240);
    assert.equal(meta.height, 320);
  });

  it('never enlarges small sources', async () => {
    const out = await renderMenuImageListVariant(await jpeg(200, 150), 'image/jpeg');
    const meta = await sharp(out!).metadata();
    assert.equal(meta.width, 200);
  });

  it('returns null for GIF (list ref = detail ref)', async () => {
    assert.equal(await renderMenuImageListVariant(new Uint8Array([1, 2, 3]), 'image/gif'), null);
  });

  it('rejects undecodable input', async () => {
    await assert.rejects(renderMenuImageListVariant(new Uint8Array([1, 2, 3]), 'image/jpeg'));
  });
});

describe('menuImageListObjectKey', () => {
  it('sits beside the detail key', () => {
    assert.equal(menuImageListObjectKey('r/i/obj.jpg'), 'r/i/obj-list.webp');
    assert.equal(menuImageListObjectKey('r/i/obj'), 'r/i/obj-list.webp');
  });
});
