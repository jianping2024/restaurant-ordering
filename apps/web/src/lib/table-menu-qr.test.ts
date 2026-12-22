import assert from 'node:assert/strict';
import { describe, it, beforeEach } from 'node:test';
import QRCode from 'qrcode';
import {
  buildStaffLoginQrUrl,
  buildTableMenuQrUrl,
  generateTableQrDataUrl,
  removeTableQrCache,
  tableQrDownloadFilename,
} from './table-menu-qr.ts';
import {
  composeTableQrSvg,
  tableQrSvgToDataUrl,
} from './compose-table-qr-svg.ts';
import {
  buildTableMenuRedirectPath,
  parseTableShortCodeParam,
} from './table-short-code.ts';

describe('table-menu-qr', () => {
  beforeEach(() => {
    removeTableQrCache('table-a');
    removeTableQrCache('table-b');
  });

  it('buildTableMenuQrUrl uppercases origin and short code for QR Alphanumeric Mode (V2 25x25)', () => {
    const url = buildTableMenuQrUrl('k7x9m2p4', 'https://yummy.oulin.eu');
    assert.equal(url, 'HTTPS://YUMMY.OULIN.EU/T/K7X9M2P4');
    const matrix = QRCode.create(url, { errorCorrectionLevel: 'M' });
    assert.equal(matrix.version, 2);
    assert.equal(matrix.modules.size, 25);
  });

  it('buildStaffLoginQrUrl points at staff login', () => {
    assert.equal(
      buildStaffLoginQrUrl('demo-restaurant', 'https://pirata.example.com'),
      'https://pirata.example.com/demo-restaurant/staff/login',
    );
  });

  it('tableQrDownloadFilename sanitizes display name and uses .svg', () => {
    assert.equal(tableQrDownloadFilename('A-01'), 'table-A-01-qr.svg');
    assert.equal(tableQrDownloadFilename('  '), 'table-table-qr.svg');
  });

  it('generateTableQrDataUrl caches by origin, short code, and table id', async () => {
    const target = { id: 'table-a', short_code: 'k7x9m2p4' };
    const first = await generateTableQrDataUrl(target, 'http://localhost:3000');
    const second = await generateTableQrDataUrl(target, 'http://localhost:3000');
    assert.equal(first, second);
    assert.match(first, /^data:image\/png;base64,/);
  });

  it('removeTableQrCache forces regeneration', async () => {
    const target = { id: 'table-b', short_code: 'a2b3c4d5' };
    const first = await generateTableQrDataUrl(target, 'http://localhost:3000');
    removeTableQrCache('table-b');
    const second = await generateTableQrDataUrl(target, 'http://localhost:3000');
    assert.match(first, /^data:image\/png;base64,/);
    assert.match(second, /^data:image\/png;base64,/);
  });
});

describe('table-short-code', () => {
  it('parseTableShortCodeParam normalizes valid Crockford base32 codes and rejects invalid input', () => {
    assert.equal(parseTableShortCodeParam('  K7X9M2P4 '), 'k7x9m2p4');
    assert.equal(parseTableShortCodeParam('012345'), '012345');
    assert.equal(parseTableShortCodeParam('short'), null);
    assert.equal(parseTableShortCodeParam('invalid_u'), null);
    assert.equal(parseTableShortCodeParam('with-dash'), null);
    assert.equal(parseTableShortCodeParam('../etc'), null);
    assert.equal(parseTableShortCodeParam(null), null);
  });

  it('buildTableMenuRedirectPath targets the existing menu route with table_id', () => {
    assert.equal(
      buildTableMenuRedirectPath('yummy-mwm9wkq7', 'f5bc3549-7435-47c0-b518-ab14aded0587'),
      '/yummy-mwm9wkq7/menu?table_id=f5bc3549-7435-47c0-b518-ab14aded0587',
    );
  });
});

describe('composeTableQrSvg', () => {
  it('outputs 60x60mm transparent-background pure-black vector SVG for laser engraving', async () => {
    const svg = await composeTableQrSvg({
      displayName: '03',
      restaurantName: 'Yummy & Co',
      qrUrl: 'HTTPS://YUMMY.OULIN.EU/T/K7X9M2P4',
    });
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" width="60mm" height="60mm" viewBox="0 0 480 480">/);
    assert.match(svg, /<\/svg>$/);
    // Transparent background: no full-plate background rect
    assert.doesNotMatch(svg, /width="480" height="480"/);
    // Pure black solid fills, no strokes, no SVG masks (laser-engraver safe)
    assert.doesNotMatch(svg, /\bstroke=/);
    assert.doesNotMatch(svg, /<mask\b/);
    assert.match(svg, /<path d="M[^"]+" fill="#000000"\/>/);
    assert.match(svg, /<path d="M[^"]+" fill="#000000" shape-rendering="crispEdges"\/>/);
    // Enlarged Scheme A typography + escaped text content
    assert.match(svg, /font-size="112"[^>]*>03<\/text>/);
    assert.match(svg, /font-size="19"[^>]*>Yummy &amp; Co<\/text>/);
    // Data URL helper produces valid SVG data URI
    assert.match(tableQrSvgToDataUrl(svg), /^data:image\/svg\+xml;charset=utf-8,/);
  });
});
