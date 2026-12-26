import {
  estimateTableQrCardHeight,
  TABLE_QR_CARD_LAYOUT,
  TABLE_QR_PLATE_MM,
  tableQrHeaderBandHeight,
  type TableQrCardContent,
} from '@/lib/table-qr-card-layout';
import { outlineTableQrText, type TableQrOutlineFonts } from '@/lib/table-qr-text-outline';
import { TABLE_QR_ERROR_CORRECTION_LEVEL } from '@/lib/table-menu-qr';

const LASER_FILL = '#000000';

function fmt(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(3).replace(/\.?0+$/, '');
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
 * Sole sticker face composer: 60×60mm SVG made only of solid `#000000` paths (transparent
 * background, no `<text>`), so preview, browser print and laser software draw the same shapes.
 */
export async function composeTableQrSvg(
  content: TableQrCardContent,
  fonts: TableQrOutlineFonts,
): Promise<string> {
  const { default: QRCode } = await import('qrcode');
  const qr = QRCode.create(content.qrUrl, {
    errorCorrectionLevel: TABLE_QR_ERROR_CORRECTION_LEVEL,
  });

  const layout = TABLE_QR_CARD_LAYOUT;
  const height = estimateTableQrCardHeight(layout);
  const qrY = layout.paddingTop + tableQrHeaderBandHeight(layout);
  const qrX = (layout.width - layout.qrSize) / 2;
  const bracketsTop = qrY - layout.bracketInset;
  const bracketsBottom = qrY + layout.qrSize + layout.bracketInset;
  const line = {
    fonts,
    maxWidth: layout.width - layout.textSafeMargin * 2,
    centerX: layout.width / 2,
  };

  const displayNamePath = outlineTableQrText(content.displayName, {
    ...line,
    face: 'bold',
    letterSpacing: layout.displayNameLetterSpacing,
    fontSize: layout.displayNameFontSize,
    fontSizeMin: layout.displayNameFontSizeMin,
    // Slightly below geometric midpoint to visually balance top safe margin against the viewfinder brackets.
    centerY: bracketsTop / 2 + layout.displayNameOpticalOffsetY,
  });
  const restaurantNamePath = outlineTableQrText(content.restaurantName, {
    ...line,
    face: 'semiBold',
    letterSpacing: layout.restaurantNameLetterSpacing,
    fontSize: layout.restaurantNameFontSize,
    fontSizeMin: layout.restaurantNameFontSizeMin,
    centerY: (bracketsBottom + height) / 2,
  });
  const bracketsPath = buildCornerBracketsPath(
    qrX,
    qrY,
    layout.qrSize,
    layout.bracketInset,
    layout.bracketArm,
    layout.bracketThickness,
  );
  const qrPath = buildQrModulesPath(qr.modules, qrX, qrY, layout.qrSize);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${TABLE_QR_PLATE_MM.widthMm}mm" height="${TABLE_QR_PLATE_MM.heightMm}mm" viewBox="0 0 ${layout.width} ${height}">`,
    displayNamePath && `<path d="${displayNamePath}" fill="${LASER_FILL}"/>`,
    `<path d="${bracketsPath}" fill="${LASER_FILL}"/>`,
    `<path d="${qrPath}" fill="${LASER_FILL}" shape-rendering="crispEdges"/>`,
    restaurantNamePath && `<path d="${restaurantNamePath}" fill="${LASER_FILL}"/>`,
    '</svg>',
  ].join('');
}

export function tableQrSvgToDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
