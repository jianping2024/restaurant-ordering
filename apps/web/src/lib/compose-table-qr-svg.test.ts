import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Font } from 'opentype.js';
import { composeTableQrSvg, tableQrSvgToDataUrl } from './compose-table-qr-svg.ts';
import { outlineTableQrText, type TableQrOutlineFonts } from './table-qr-text-outline.ts';

const { parse } = createRequire(import.meta.url)('opentype.js') as typeof import('opentype.js');
const fontsDir = join(dirname(fileURLToPath(import.meta.url)), '../app/fonts');

function readFont(path: string): Font {
  const file = readFileSync(join(fontsDir, path));
  return parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
}

const fonts: TableQrOutlineFonts = {
  bold: readFont('jost/Jost-Bold.woff'),
  semiBold: readFont('jost/Jost-SemiBold.woff'),
  cjk: readFont('noto-sans-sc/NotoSansSC-SemiBold.woff'),
};

const base = { restaurantName: 'Yummy & Co', qrUrl: 'HTTPS://YUMMY.OULIN.EU/T/K7X9M2P4' };

/** On-curve and control points are enough for bounds: the faces draw extrema on-curve. */
function bounds(d: string) {
  const xs: number[] = [];
  const ys: number[] = [];
  let x = 0;
  let y = 0;
  for (const [, cmd, args] of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const n = (args.match(/-?\d*\.?\d+/g) ?? []).map(Number);
    if (cmd === 'H') x = n[0];
    else if (cmd === 'V') y = n[0];
    else if ('MLQC'.includes(cmd)) [x, y] = n.slice(-2);
    else assert.equal(cmd, 'Z', `unexpected command ${cmd}`);
    xs.push(x);
    ys.push(y);
  }
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
}

function pathData(svg: string): string[] {
  return [...svg.matchAll(/<path d="([^"]+)"/g)].map((match) => match[1]);
}

describe('composeTableQrSvg', () => {
  it('is a 60x60mm transparent plate made only of solid black paths', async () => {
    const svg = await composeTableQrSvg({ ...base, displayName: '03' }, fonts);
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="60mm" height="60mm" viewBox="0 0 480 480">/);
    assert.deepEqual(new Set([...svg.matchAll(/<([a-z]+)/g)].map((m) => m[1])), new Set(['svg', 'path']));
    assert.doesNotMatch(svg, /font-|baseline|stroke=|NaN|undefined/);
    assert.equal(pathData(svg).length, 4);
    assert.match(tableQrSvgToDataUrl(svg), /^data:image\/svg\+xml;charset=utf-8,/);
  });

  it('keeps the table number centred and 2–3mm above the brackets', async () => {
    for (const displayName of ['01', '88', 'A-12']) {
      const [number, brackets] = pathData(await composeTableQrSvg({ ...base, displayName }, fonts));
      const text = bounds(number);
      const gapMm = (128 - text.bottom) / 8;
      assert.ok(brackets.startsWith('M92 156V128'), 'bracket top stays at y=128');
      assert.ok(gapMm > 2 && gapMm < 3, `${displayName} gap ${gapMm}mm`);
      assert.ok(text.top > 16, `${displayName} top ${text.top}`);
      assert.ok(Math.abs((text.left + text.right) / 2 - 240) < 0.5);
    }
  });

  it('omits the footer path when the restaurant name is blank', async () => {
    const svg = await composeTableQrSvg({ ...base, displayName: '01', restaurantName: ' ' }, fonts);
    assert.equal(pathData(svg).length, 3);
  });
});

describe('outlineTableQrText', () => {
  const options = {
    fonts,
    face: 'bold' as const,
    letterSpacing: 2,
    maxWidth: 416,
    fontSize: 112,
    fontSizeMin: 44,
    centerX: 240,
    centerY: 70,
  };

  it('outlines mixed Chinese, Latin and accented text inside the safe width', () => {
    for (const text of ['大厅01', '靠窗VIP包间12', 'Esplanada São']) {
      const box = bounds(outlineTableQrText(text, options));
      assert.ok(box.left >= 31.5 && box.right <= 448.5, `${text} ${box.left}–${box.right}`);
    }
  });

  it('rejects characters no face can draw instead of engraving a box', () => {
    assert.throws(() => outlineTableQrText('01🔥', options), /table_qr_unsupported_character:🔥/);
    assert.throws(
      () => outlineTableQrText('大厅', { ...options, fonts: { ...fonts, cjk: null } }),
      /table_qr_unsupported_character:大/,
    );
  });
});
