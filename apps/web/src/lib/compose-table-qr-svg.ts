import {
  estimateTableQrCardHeight,
  fitSingleLineFontSize,
  TABLE_QR_CARD_LAYOUT,
  TABLE_QR_PLATE_MM,
  tableQrHeaderBandHeight,
  type TableQrCardContent,
} from '@/lib/table-qr-card-layout';
import { TABLE_QR_ERROR_CORRECTION_LEVEL } from '@/lib/table-menu-qr';

const LASER_FILL = '#000000';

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

function buildCornerBracketsPath(
  qrX: number,
  qrY: number,
  qrSize: number,
  inset: number,
  arm: number,
  thickness: number,
): string {
  const x1 = qrX - inset;
  const y1 = qrY - inset;
  const x2 = qrX + qrSize + inset;
  const y2 = qrY + qrSize + inset;
  const inner = arm - thickness;
  return [
    // Top-left
    `M${fmt(x1)} ${fmt(y1 + arm)}V${fmt(y1)}H${fmt(x1 + arm)}v${fmt(thickness)}H${fmt(x1 + thickness)}v${fmt(inner)}Z`,
    // Top-right
    `M${fmt(x2)} ${fmt(y1 + arm)}V${fmt(y1)}H${fmt(x2 - arm)}v${fmt(thickness)}H${fmt(x2 - thickness)}v${fmt(inner)}Z`,
    // Bottom-left
    `M${fmt(x1)} ${fmt(y2 - arm)}V${fmt(y2)}H${fmt(x1 + arm)}v${fmt(-thickness)}H${fmt(x1 + thickness)}v${fmt(-inner)}Z`,
    // Bottom-right
    `M${fmt(x2)} ${fmt(y2 - arm)}V${fmt(y2)}H${fmt(x2 - arm)}v${fmt(-thickness)}H${fmt(x2 - thickness)}v${fmt(-inner)}Z`,
  ].join('');
}

/**
 * Sole sticker face composer: pure-vector 60×60mm SVG (transparent background, solid `#000000`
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
  const qrY = layout.paddingTop + headerBand;
  const qrX = (layout.width - layout.qrSize) / 2;
  const maxTextWidth = layout.width - layout.textSafeMargin * 2;
  const centerX = layout.width / 2;

  const displayName = content.displayName.trim();
  const displayFontSize = fitSingleLineFontSize(
    displayName,
    maxTextWidth,
    layout.displayNameFontSize,
    layout.displayNameFontSizeMin,
    createTextMeasurer(layout.displayNameFontWeight, layout.displayNameFontFamily),
  );

  const bracketsTop = qrY - layout.bracketInset;
  const bracketsBottom = qrY + layout.qrSize + layout.bracketInset;
  // Slightly below geometric midpoint to visually balance top safe margin against the viewfinder brackets.
  const nameCenterY = bracketsTop / 2 + layout.displayNameOpticalOffsetY;

  const qrPath = buildQrModulesPath(qr.modules, qrX, qrY, layout.qrSize);
  const bracketsPath = buildCornerBracketsPath(
    qrX,
    qrY,
    layout.qrSize,
    layout.bracketInset,
    layout.bracketArm,
    layout.bracketThickness,
  );

  const restaurant = content.restaurantName.trim();
  let footerMarkup = '';
  if (restaurant) {
    const restaurantFontSize = fitSingleLineFontSize(
      restaurant,
      maxTextWidth,
      layout.restaurantNameFontSize,
      layout.restaurantNameFontSizeMin,
      createTextMeasurer(layout.restaurantNameFontWeight, layout.restaurantNameFontFamily),
    );
    const footerCenterY = (bracketsBottom + height) / 2;
    footerMarkup = `<text x="${fmt(centerX)}" y="${fmt(footerCenterY)}" text-anchor="middle" dominant-baseline="central" font-family="${escapeXml(layout.restaurantNameFontFamily)}" font-size="${fmt(restaurantFontSize)}" font-weight="${layout.restaurantNameFontWeight}" letter-spacing="${fmt(layout.restaurantNameLetterSpacing)}" fill="${LASER_FILL}">${escapeXml(restaurant)}</text>`;
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${TABLE_QR_PLATE_MM.widthMm}mm" height="${TABLE_QR_PLATE_MM.heightMm}mm" viewBox="0 0 ${layout.width} ${height}">`,
    `<text x="${fmt(centerX)}" y="${fmt(nameCenterY)}" text-anchor="middle" dominant-baseline="central" font-family="${escapeXml(layout.displayNameFontFamily)}" font-size="${fmt(displayFontSize)}" font-weight="${layout.displayNameFontWeight}" letter-spacing="${fmt(layout.displayNameLetterSpacing)}" fill="${LASER_FILL}">${escapeXml(displayName)}</text>`,
    `<path d="${bracketsPath}" fill="${LASER_FILL}"/>`,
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
