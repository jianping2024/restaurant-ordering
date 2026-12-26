import type { Font } from 'opentype.js';

/** Static faces the sticker text is outlined with; `cjk` is null when no text needs it. */
export type TableQrOutlineFonts = {
  bold: Font;
  semiBold: Font;
  cjk: Font | null;
};

export type TableQrTextFace = 'bold' | 'semiBold';

/**
 * Static WOFF only: opentype.js cannot read WOFF2, and overlaps are merged so engravers
 * that fill even-odd do not punch holes where strokes cross.
 */
const FONT_URLS = {
  bold: () => new URL('../app/fonts/jost/Jost-Bold.woff', import.meta.url),
  semiBold: () => new URL('../app/fonts/jost/Jost-SemiBold.woff', import.meta.url),
  cjk: () => new URL('../app/fonts/noto-sans-sc/NotoSansSC-SemiBold.woff', import.meta.url),
} as const;

const fontCache = new Map<keyof typeof FONT_URLS, Promise<Font>>();

function loadFont(key: keyof typeof FONT_URLS): Promise<Font> {
  const cached = fontCache.get(key);
  if (cached) return cached;
  const pending = (async () => {
    const [{ parse }, response] = await Promise.all([
      import('opentype.js'),
      fetch(FONT_URLS[key]()),
    ]);
    if (!response.ok) throw new Error(`table_qr_font_load_failed:${key}:${response.status}`);
    return parse(await response.arrayBuffer());
  })();
  fontCache.set(key, pending);
  // A failed download must not poison later attempts.
  pending.catch(() => fontCache.delete(key));
  return pending;
}

/** Loads the Latin faces, plus the large CJK face only when some text needs it. */
export async function loadTableQrOutlineFonts(
  texts: readonly string[],
): Promise<TableQrOutlineFonts> {
  const [bold, semiBold] = await Promise.all([loadFont('bold'), loadFont('semiBold')]);
  const needsCjk = texts.some((text) =>
    Array.from(normalizeText(text)).some((ch) => !bold.hasChar(ch)),
  );
  return { bold, semiBold, cjk: needsCjk ? await loadFont('cjk') : null };
}

function normalizeText(text: string): string {
  return text.normalize('NFC').trim().replace(/\s+/g, ' ');
}

type TextRun = { font: Font; text: string };

/** A glyph nobody can draw is an error: engraving a missing-glyph box ruins the plate. */
function splitRuns(text: string, latin: Font, cjk: Font | null): TextRun[] {
  const runs: TextRun[] = [];
  for (const ch of Array.from(text)) {
    const font = latin.hasChar(ch) ? latin : cjk?.hasChar(ch) ? cjk : null;
    if (!font) throw new Error(`table_qr_unsupported_character:${ch}`);
    const last = runs[runs.length - 1];
    if (last?.font === font) last.text += ch;
    else runs.push({ font, text: ch });
  }
  return runs;
}

export type OutlineTextOptions = {
  fonts: TableQrOutlineFonts;
  face: TableQrTextFace;
  letterSpacing: number;
  maxWidth: number;
  fontSize: number;
  fontSizeMin: number;
  centerX: number;
  /** Vertical centre of the capital/digit height, so every plate shares one baseline. */
  centerY: number;
};

/** One line of text as filled path data, shrunk to `maxWidth` and centred on its ink. */
export function outlineTableQrText(rawText: string, options: OutlineTextOptions): string {
  const { fonts, face, letterSpacing, maxWidth, fontSizeMin, centerX, centerY } = options;
  const latin = fonts[face];
  const runs = splitRuns(normalizeText(rawText), latin, fonts.cjk);
  if (runs.length === 0) return '';

  const layoutAt = (fontSize: number) => {
    const spacing = { letterSpacing: letterSpacing / fontSize };
    let x = 0;
    const placed = runs.map((run) => {
      const start = x;
      x += run.font.getAdvanceWidth(run.text, fontSize, spacing);
      return { ...run, start };
    });
    const pathsAt = (dx: number, baseline: number) =>
      placed.map((run) => run.font.getPath(run.text, run.start + dx, baseline, fontSize, spacing));
    const boxes = pathsAt(0, 0).map((path) => path.getBoundingBox());
    const left = Math.min(...boxes.map((box) => box.x1));
    const right = Math.max(...boxes.map((box) => box.x2));
    return { fontSize, left, right, pathsAt };
  };

  let line = layoutAt(options.fontSize);
  while (line.right - line.left > maxWidth && line.fontSize > fontSizeMin) {
    line = layoutAt(line.fontSize - 1);
  }

  const capHeight = (latin.tables.os2.sCapHeight / latin.unitsPerEm) * line.fontSize;
  return line
    .pathsAt(centerX - (line.left + line.right) / 2, centerY + capHeight / 2)
    .map((path) => path.toPathData(3))
    .join('');
}
