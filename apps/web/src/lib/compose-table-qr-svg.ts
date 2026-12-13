import {
  estimateTableQrCardHeight,
  fitSingleLineFontSize,
  TABLE_QR_CARD_LAYOUT,
  TABLE_QR_PLATE_MM,
  tableQrFooterBandHeight,
  tableQrHeaderBandHeight,
  type TableQrCardContent,
} from '@/lib/table-qr-card-layout';
import { TABLE_QR_ERROR_CORRECTION_LEVEL } from '@/lib/table-menu-qr';

const LASER_FILL = '#000000';
const DIVIDER_BAR_HEIGHT = 1.5;

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/\.?0+$/, '');
}

/**
 * Deterministic text width estimator used for SVG sizing in both browser and Node tests.
 * Uses Canvas 2D when available in the browser for exact glyph metrics, falling back to
 * a conservative wide/narrow character width ratio in headless runtimes.
 */
function createTextMeasurer(fontWeight: number, fontFamily: string): (value: string, fontSize: number) => number {
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (ctx) {
      return (value, fontSize) => {
        ctx.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
        return ctx.measureText(value).width;
      };
    }
  }
  return (value, fontSize) => {
    let units = 0;
    for (const ch of value) {
      units += ch.charCodeAt(0) > 0x2e7f ? 1.0 : 0.62;
    }
    return units * fontSize;
  };
}

/**
 * Build one merged solid-fill SVG path for all dark QR modules (run-length merged per row).
 * Zero strokes, zero background rect — laser engravers treat this directly as a solid fill layer.
 */
function buildQrModulesPath(
  modules: { size: number; get: (row: number, col: number) => number },
  originX: number,
  originY: number,
  qrSize: number,
): string {
  const count = modules.size;
  const cell = qrSize / count;
  const parts: string[] = [];

  for (let row = 0; row < count; row++) {
    let col = 0;
    while (col < count) {
      if (!modules.get(row, col)) {
        col++;
        continue;
      }
      const start = col;
      while (col < count && modules.get(row, col)) col++;
      const x = originX + start * cell;
      const y = originY + row * cell;
      const w = (col - start) * cell;
      parts.push(`M${fmt(x)} ${fmt(y)}h${fmt(w)}v${fmt(cell)}h${fmt(-w)}Z`);
    }
  }

  return parts.join('');
}

function buildDividerSvg(
  centerX: number,
  centerY: number,
  width: number,
  gap: number,
  diamondSize: number,
): string {
  const halfGap = gap / 2;
  const halfWidth = width / 2;
  const barWidth = halfWidth - halfGap;
  const barY = centerY - DIVIDER_BAR_HEIGHT / 2;
  const leftX = centerX - halfWidth;
  const rightX = centerX + halfGap;
  const diamondPoints = [
    `${fmt(centerX)},${fmt(centerY - diamondSize)}`,
    `${fmt(centerX + diamondSize)},${fmt(centerY)}`,
    `${fmt(centerX)},${fmt(centerY + diamondSize)}`,
    `${fmt(centerX - diamondSize)},${fmt(centerY)}`,
  ].join(' ');

  return [
    `<rect x="${fmt(leftX)}" y="${fmt(barY)}" width="${fmt(barWidth)}" height="${fmt(DIVIDER_BAR_HEIGHT)}" fill="${LASER_FILL}"/>`,
    `<rect x="${fmt(rightX)}" y="${fmt(barY)}" width="${fmt(barWidth)}" height="${fmt(DIVIDER_BAR_HEIGHT)}" fill="${LASER_FILL}"/>`,
    `<polygon points="${diamondPoints}" fill="${LASER_FILL}"/>`,
  ].join('');
}

/**
 * Sole sticker face composer: pure-vector 50×55mm SVG (transparent background, solid `#000000`
 * fills) shared across preview, browser print, and ZIP export for direct laser engraving.
 */
export async function composeTableQrSvg(content: TableQrCardContent): Promise<string> {
  const { default: QRCode } = await import('qrcode');
  const qr = QRCode.create(content.qrUrl, {
    errorCorrectionLevel: TABLE_QR_ERROR_CORRECTION_LEVEL,
  });

  const layout = TABLE_QR_CARD_LAYOUT;
  const height = estimateTableQrCardHeight(layout);
  const headerBand = tableQrHeaderBandHeight(layout);
  const footerBand = tableQrFooterBandHeight(layout);
  const qrY = layout.paddingTop + headerBand;
  const qrX = (layout.width - layout.qrSize) / 2;
  const innerWidth = layout.width - layout.paddingX * 2;
  const centerX = layout.width / 2;

  const displayName = content.displayName.trim();
  const displayFontSize = fitSingleLineFontSize(
    displayName,
    innerWidth,
    layout.displayNameFontSize,
    layout.displayNameFontSizeMin,
    createTextMeasurer(layout.displayNameFontWeight, layout.displayNameFontFamily),
  );

  const dividerReserve = layout.dividerDiamondSize * 2 + 10;
  const nameCenterY = layout.paddingTop + (headerBand - dividerReserve) / 2;
  const dividerY = layout.paddingTop + headerBand - dividerReserve / 2;

  const qrPath = buildQrModulesPath(qr.modules, qrX, qrY, layout.qrSize);
  const dividerMarkup = buildDividerSvg(
    centerX,
    dividerY,
    layout.dividerLineWidth,
    layout.dividerGap,
    layout.dividerDiamondSize,
  );

  const restaurant = content.restaurantName.trim();
  let footerMarkup = '';
  if (restaurant) {
    const footerTop = qrY + layout.qrSize;
    const restaurantFontSize = fitSingleLineFontSize(
      restaurant,
      innerWidth,
      layout.restaurantNameFontSize,
      layout.restaurantNameFontSizeMin,
      createTextMeasurer(layout.restaurantNameFontWeight, layout.restaurantNameFontFamily),
    );
    footerMarkup = `<text x="${fmt(centerX)}" y="${fmt(footerTop + footerBand / 2)}" text-anchor="middle" dominant-baseline="central" font-family="${escapeXml(layout.restaurantNameFontFamily)}" font-size="${fmt(restaurantFontSize)}" font-weight="${layout.restaurantNameFontWeight}" fill="${LASER_FILL}">${escapeXml(restaurant)}</text>`;
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${TABLE_QR_PLATE_MM.widthMm}mm" height="${TABLE_QR_PLATE_MM.heightMm}mm" viewBox="0 0 ${layout.width} ${height}">`,
    `<text x="${fmt(centerX)}" y="${fmt(nameCenterY)}" text-anchor="middle" dominant-baseline="central" font-family="${escapeXml(layout.displayNameFontFamily)}" font-size="${fmt(displayFontSize)}" font-weight="${layout.displayNameFontWeight}" fill="${LASER_FILL}">${escapeXml(displayName)}</text>`,
    dividerMarkup,
    `<path d="${qrPath}" fill="${LASER_FILL}" shape-rendering="crispEdges"/>`,
    footerMarkup,
    '</svg>',
  ]
    .filter(Boolean)
    .join('');
}

export function tableQrSvgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
