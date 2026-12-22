/**
 * Sole sticker face for preview / print / ZIP.
 * Physical target: engraved aluminum plate 60mm × 60mm (W×H). Design: 8px = 1mm.
 * Scheme A (Viewfinder): monumental bold desk # → corner-bracket framed QR → restaurant name.
 */
export const TABLE_QR_PLATE_MM = {
  widthMm: 60,
  heightMm: 60,
  /** Clean scannable QR (~53% of plate width; framed to 37mm by corner brackets). */
  qrMm: 32,
  sideMarginMm: 14,
  paddingTopMm: 3,
  paddingBottomMm: 2.5,
  /** Generous header band for monumental table number above the viewfinder brackets. */
  headerBandMm: 15.5,
  /** Bottom band for viewfinder lower margin + restaurant name. */
  footerBandMm: 7,
} as const;

export const TABLE_QR_PX_PER_MM = 8;

export const TABLE_QR_CARD_LAYOUT = {
  width: TABLE_QR_PLATE_MM.widthMm * TABLE_QR_PX_PER_MM,
  height: TABLE_QR_PLATE_MM.heightMm * TABLE_QR_PX_PER_MM,
  paddingX: TABLE_QR_PLATE_MM.sideMarginMm * TABLE_QR_PX_PER_MM,
  paddingTop: TABLE_QR_PLATE_MM.paddingTopMm * TABLE_QR_PX_PER_MM,
  paddingBottom: TABLE_QR_PLATE_MM.paddingBottomMm * TABLE_QR_PX_PER_MM,
  qrSize: TABLE_QR_PLATE_MM.qrMm * TABLE_QR_PX_PER_MM,
  headerBand: TABLE_QR_PLATE_MM.headerBandMm * TABLE_QR_PX_PER_MM,
  footerBand: TABLE_QR_PLATE_MM.footerBandMm * TABLE_QR_PX_PER_MM,
  borderRadius: 14,
  backgroundColor: '#fbf5eb',
  displayNameColor: '#8e660b',
  /** Monumental table number (+1 more size → 14mm em-box). */
  displayNameFontSize: 112,
  displayNameFontSizeMin: 44,
  displayNameLineHeight: 1.0,
  displayNameFontWeight: 700,
  displayNameLetterSpacing: 2,
  displayNameFontFamily:
    '"Jost", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", sans-serif',
  restaurantNameColor: '#2c2416',
  /** Enlarged tracked brand label (+2 sizes from Scheme A draft → 2.375mm em-box). */
  restaurantNameFontSize: 19,
  restaurantNameFontSizeMin: 12,
  restaurantNameLineHeight: 1.15,
  restaurantNameFontWeight: 600,
  restaurantNameLetterSpacing: 2.5,
  restaurantNameFontFamily:
    '"PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", "Jost", sans-serif',
  /** Optical nudge downward from geometric midpoint above the viewfinder brackets. */
  displayNameOpticalOffsetY: 6,
  /** Viewfinder corner brackets framing the QR quiet zone (pure solid fills). */
  bracketInset: 20,
  bracketArm: 28,
  bracketThickness: 3.5,
  textSafeMargin: 32,
} as const;

/** Sticker face only — one content shape for preview / print / ZIP (sole SVG source). */
export type TableQrCardContent = {
  displayName: string;
  restaurantName: string;
  qrUrl: string;
};

export function fitSingleLineFontSize(
  text: string,
  maxWidth: number,
  startSize: number,
  minSize: number,
  measure: (value: string, fontSize: number) => number,
): number {
  const trimmed = text.trim();
  if (!trimmed) return startSize;
  for (let size = startSize; size >= minSize; size -= 1) {
    if (measure(trimmed, size) <= maxWidth) return size;
  }
  return minSize;
}

/** Fixed plate height — do not grow/shrink with font metrics. */
export function estimateTableQrCardHeight(layout = TABLE_QR_CARD_LAYOUT): number {
  return layout.height;
}

/** Vertical space above the QR (desk # + divider). */
export function tableQrHeaderBandHeight(layout = TABLE_QR_CARD_LAYOUT): number {
  return layout.headerBand;
}

/** Vertical space below the QR (restaurant name). */
export function tableQrFooterBandHeight(layout = TABLE_QR_CARD_LAYOUT): number {
  return layout.footerBand;
}
