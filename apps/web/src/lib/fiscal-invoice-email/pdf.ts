/**
 * Pure TypeScript A4 PDF generator for Portuguese fiscal documents.
 * Uses PDF standard Type1 fonts with WinAnsiEncoding (native PT accents + €)
 * and renders the AT QR Code as crisp vector rectangles via `qrcode.create()`.
 * Zero native/font-file dependencies so it works identically in serverless & Docker.
 */
import QRCode from 'qrcode';
import { DOC_TYPE_LABEL_PT } from './email-copy';
import type { InvoiceEmailRequest } from './types';

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN_X = 36;
const MARGIN_TOP = 36;
const MARGIN_BOTTOM = 36;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 523.28

type Rgb = [number, number, number];
type FontKey = 'F1' | 'F2' | 'F3' | 'F4'; // Helvetica, Bold, Oblique, Courier

const COLOR = {
  ink: [0.067, 0.094, 0.153] as Rgb, // #111827
  secondary: [0.294, 0.333, 0.388] as Rgb, // #4B5563
  muted: [0.42, 0.447, 0.502] as Rgb, // #6B7280
  accent: [0.706, 0.537, 0.243] as Rgb, // #B4893E
  tableHeadBg: [0.953, 0.957, 0.965] as Rgb, // #F3F4F6
  cardBg: [0.976, 0.98, 0.984] as Rgb, // #F9FAFB
  border: [0.82, 0.835, 0.859] as Rgb, // #D1D5DB
  danger: [0.863, 0.149, 0.149] as Rgb, // #DC2626
  dangerBg: [0.996, 0.949, 0.949] as Rgb, // #FEF2F2
  warnBg: [0.996, 0.953, 0.78] as Rgb, // #FEF3C7
  warnBorder: [0.851, 0.467, 0.024] as Rgb, // #D97706
  warnText: [0.573, 0.251, 0.055] as Rgb, // #92400E
  white: [1, 1, 1] as Rgb,
};

/** Subset of Unicode → Windows-1252 (WinAnsiEncoding) above 0xFF. */
const WIN_ANSI_EXTRA = new Map<number, number>([
  [0x20ac, 0x80], // €
  [0x201a, 0x82], // ‚
  [0x201e, 0x84], // „
  [0x2026, 0x85], // …
  [0x2018, 0x91], // ‘
  [0x2019, 0x92], // ’
  [0x201c, 0x93], // “
  [0x201d, 0x94], // ”
  [0x2022, 0x95], // •
  [0x2013, 0x96], // –
  [0x2014, 0x97], // —
  [0x2122, 0x99], // ™
  [0x0153, 0x9c], // œ
  [0x0152, 0x8c], // Œ
]);

function toWinAnsiByte(code: number): number {
  if (code === 0x09 || code === 0x0a || code === 0x0d) return 0x20;
  if (code >= 0x20 && code <= 0x7e) return code;
  if (code >= 0xa0 && code <= 0xff) return code;
  return WIN_ANSI_EXTRA.get(code) ?? 0x3f; // '?'
}

function pdfStringHex(text: string): string {
  let hex = '';
  for (let i = 0; i < text.length; i++) {
    const b = toWinAnsiByte(text.charCodeAt(i));
    hex += b.toString(16).toUpperCase().padStart(2, '0');
  }
  return `<${hex}>`;
}

function num(n: number): string {
  return (Math.round(n * 100) / 100).toFixed(2);
}

/** Conservative width approximation for Helvetica/Bold in points (safe for wrapping). */
function approxTextWidth(text: string, size: number, bold = false): number {
  let em = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === ' ') em += 0.28;
    else if ('ijlI1!.,;:\'|()[]'.includes(ch)) em += 0.28;
    else if ('ftr-'.includes(ch)) em += 0.34;
    else if ('mMwW@%€'.includes(ch)) em += 0.78;
    else if (ch >= 'A' && ch <= 'Z') em += 0.64;
    else if (ch >= '0' && ch <= '9') em += 0.56;
    else em += 0.52;
  }
  return em * size * (bold ? 1.05 : 1);
}

function wrapText(text: string, maxWidth: number, size: number, bold = false): string[] {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return [''];
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (approxTextWidth(candidate, size, bold) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      if (approxTextWidth(word, size, bold) <= maxWidth) {
        current = word;
      } else {
        // Hard-break very long tokens
        let chunk = '';
        for (const ch of word) {
          if (approxTextWidth(chunk + ch, size, bold) > maxWidth && chunk) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        current = chunk;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

class PdfDocBuilder {
  pages: string[][] = [];
  private stream: string[] = [];

  newPage(): void {
    this.stream = [];
    this.pages.push(this.stream);
  }

  private rgbFill([r, g, b]: Rgb): string {
    return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg`;
  }

  private rgbStroke([r, g, b]: Rgb): string {
    return `${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG`;
  }

  rectFill(x: number, yTop: number, w: number, h: number, color: Rgb): void {
    const y = PAGE_H - yTop - h;
    this.stream.push(`q ${this.rgbFill(color)} ${num(x)} ${num(y)} ${num(w)} ${num(h)} re f Q`);
  }

  rectStroke(x: number, yTop: number, w: number, h: number, color: Rgb, lineWidth = 0.6): void {
    const y = PAGE_H - yTop - h;
    this.stream.push(
      `q ${this.rgbStroke(color)} ${num(lineWidth)} w ${num(x)} ${num(y)} ${num(w)} ${num(h)} re S Q`,
    );
  }

  line(x1: number, yTop1: number, x2: number, yTop2: number, color: Rgb, lineWidth = 0.6): void {
    const y1 = PAGE_H - yTop1;
    const y2 = PAGE_H - yTop2;
    this.stream.push(
      `q ${this.rgbStroke(color)} ${num(lineWidth)} w ${num(x1)} ${num(y1)} m ${num(x2)} ${num(y2)} l S Q`,
    );
  }

  text(
    str: string,
    x: number,
    yTop: number,
    opts: { size: number; font?: FontKey; color?: Rgb; align?: 'left' | 'right' | 'center' } ,
  ): void {
    if (!str) return;
    const font = opts.font ?? 'F1';
    const color = opts.color ?? COLOR.ink;
    const bold = font === 'F2';
    const w = approxTextWidth(str, opts.size, bold);
    let drawX = x;
    if (opts.align === 'right') drawX = x - w;
    else if (opts.align === 'center') drawX = x - w / 2;
    const y = PAGE_H - yTop - opts.size * 0.78;
    this.stream.push(
      `q ${this.rgbFill(color)} BT /${font} ${num(opts.size)} Tf 1 0 0 1 ${num(drawX)} ${num(y)} Tm ${pdfStringHex(str)} Tj ET Q`,
    );
  }

  watermark(label: string): void {
    const cx = PAGE_W / 2;
    const cy = PAGE_H / 2;
    const angle = (35 * Math.PI) / 180;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const size = 66;
    const w = approxTextWidth(label, size, true);
    const tx = cx - (w / 2) * cos;
    const ty = cy - (w / 2) * sin - size * 0.25;
    this.stream.push(
      `q 0.96 0.82 0.82 rg BT /F2 ${num(size)} Tf ${cos.toFixed(4)} ${sin.toFixed(4)} ${(-sin).toFixed(4)} ${cos.toFixed(4)} ${num(tx)} ${num(ty)} Tm ${pdfStringHex(label)} Tj ET Q`,
    );
  }

  qrCode(content: string, x: number, yTop: number, boxSize: number): boolean {
    if (!content) return false;
    let qr: QRCode.QRCode;
    try {
      qr = QRCode.create(content, { errorCorrectionLevel: 'M' });
    } catch {
      return false;
    }
    const count = qr.modules.size;
    const quiet = 2;
    const cell = boxSize / (count + quiet * 2);
    const parts: string[] = [
      'q',
      this.rgbFill(COLOR.white),
      `${num(x)} ${num(PAGE_H - yTop - boxSize)} ${num(boxSize)} ${num(boxSize)} re f`,
      this.rgbFill(COLOR.ink),
    ];
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (!qr.modules.get(row, col)) continue;
        const rx = x + (col + quiet) * cell;
        const ry = PAGE_H - (yTop + (row + quiet + 1) * cell);
        parts.push(`${num(rx)} ${num(ry)} ${num(cell + 0.08)} ${num(cell + 0.08)} re`);
      }
    }
    parts.push('f Q');
    this.stream.push(parts.join('\n'));
    return true;
  }

  build(): Buffer {
    const objects: string[] = [];
    const addObj = (body: string): number => {
      objects.push(body);
      return objects.length;
    };

    const catalogId = addObj(''); // placeholder 1
    const pagesId = addObj(''); // placeholder 2
    const f1Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
    const f2Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
    const f3Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Oblique /Encoding /WinAnsiEncoding >>');
    const f4Id = addObj('<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>');

    const pageIds: number[] = [];
    for (const contentLines of this.pages) {
      const content = contentLines.join('\n');
      const contentBytes = Buffer.byteLength(content, 'latin1');
      const contentId = addObj(`<< /Length ${contentBytes} >>\nstream\n${content}\nendstream`);
      const pageId = addObj(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${num(PAGE_W)} ${num(PAGE_H)}] ` +
          `/Resources << /Font << /F1 ${f1Id} 0 R /F2 ${f2Id} 0 R /F3 ${f3Id} 0 R /F4 ${f4Id} 0 R >> >> ` +
          `/Contents ${contentId} 0 R >>`,
      );
      pageIds.push(pageId);
    }

    objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

    const chunks: string[] = ['%PDF-1.4\n'];
    const offsets: number[] = [0];
    let bytePos = Buffer.byteLength(chunks[0], 'latin1');

    for (let i = 0; i < objects.length; i++) {
      offsets.push(bytePos);
      const entry = `${i + 1} 0 obj\n${objects[i]}\nendobj\n`;
      chunks.push(entry);
      bytePos += Buffer.byteLength(entry, 'latin1');
    }

    const xrefStart = bytePos;
    const xrefLines: string[] = [`xref\n0 ${objects.length + 1}\n`, '0000000000 65535 f \n'];
    for (let i = 1; i <= objects.length; i++) {
      xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
    }
    const trailer =
      `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\n` +
      `startxref\n${xrefStart}\n%%EOF\n`;
    chunks.push(xrefLines.join(''), trailer);
    return Buffer.from(chunks.join(''), 'latin1');
  }
}

function formatMoney(amount: string, currency: string): string {
  const code = currency.toUpperCase();
  return code === 'EUR' ? `${amount} €` : `${amount} ${code}`;
}

function formatSystemEntry(raw: string): string {
  return raw ? raw.replace('T', ' ').slice(0, 19) : '';
}

function formatVatRate(rate: string, taxCode: string): string {
  if (taxCode.toUpperCase() === 'ISE' || rate === '0' || rate === '0.00') {
    return `${rate}% (${taxCode || 'ISE'})`;
  }
  return `${rate}%`;
}

const COL = {
  descX: MARGIN_X + 6,
  descW: 230,
  qtyX: MARGIN_X + 286,
  unitX: MARGIN_X + 308,
  priceX: MARGIN_X + 382,
  vatX: MARGIN_X + 436,
  totalX: MARGIN_X + CONTENT_W - 6,
};

function drawTableHeader(pdf: PdfDocBuilder, y: number): number {
  const h = 20;
  pdf.rectFill(MARGIN_X, y, CONTENT_W, h, COLOR.tableHeadBg);
  pdf.line(MARGIN_X, y + h, MARGIN_X + CONTENT_W, y + h, COLOR.border, 0.7);
  pdf.text('Descrição', COL.descX, y + 6, { size: 7.5, font: 'F2', color: COLOR.secondary });
  pdf.text('Qtd', COL.qtyX, y + 6, { size: 7.5, font: 'F2', color: COLOR.secondary, align: 'right' });
  pdf.text('Un.', COL.unitX, y + 6, { size: 7.5, font: 'F2', color: COLOR.secondary, align: 'center' });
  pdf.text('P. Unit.', COL.priceX, y + 6, { size: 7.5, font: 'F2', color: COLOR.secondary, align: 'right' });
  pdf.text('IVA', COL.vatX, y + 6, { size: 7.5, font: 'F2', color: COLOR.secondary, align: 'right' });
  pdf.text('Total', COL.totalX, y + 6, { size: 7.5, font: 'F2', color: COLOR.secondary, align: 'right' });
  return y + h;
}

export function renderFiscalInvoicePdf(payload: InvoiceEmailRequest): Buffer {
  const { store, customer, document: doc, lines, vat_summary: vatSummary, payments } = payload;
  const pdf = new PdfDocBuilder();
  const isVoided = doc.document_status.toUpperCase() === 'A';
  const isSecondCopy = payload.copy_label === 'SECOND_COPY';
  const typeLabel = DOC_TYPE_LABEL_PT[doc.document_type];

  const startPage = () => {
    pdf.newPage();
    if (isVoided) pdf.watermark('ANULADO');
  };

  startPage();

  // --- Header ---
  let leftY = MARGIN_TOP;
  const storeTitle = store.business_name || store.legal_name || 'Estabelecimento';
  pdf.text(storeTitle, MARGIN_X, leftY, { size: 15, font: 'F2', color: COLOR.ink });
  leftY += 18;
  if (store.business_name && store.legal_name && store.business_name !== store.legal_name) {
    pdf.text(store.legal_name, MARGIN_X, leftY, { size: 8.5, font: 'F1', color: COLOR.secondary });
    leftY += 11;
  }
  if (store.nif) {
    pdf.text(`NIF: ${store.nif}`, MARGIN_X, leftY, { size: 8.5, font: 'F2', color: COLOR.secondary });
    leftY += 11;
  }
  const storeAddr = [store.address_detail, [store.postal_code, store.city].filter(Boolean).join(' '), store.country]
    .filter(Boolean)
    .join(', ');
  for (const addrLine of wrapText(storeAddr, 315, 8)) {
    pdf.text(addrLine, MARGIN_X, leftY, { size: 8, color: COLOR.muted });
    leftY += 10.5;
  }
  const storeContact = [store.phone ? `Tel: ${store.phone}` : '', store.email || ''].filter(Boolean).join('  ·  ');
  if (storeContact) {
    pdf.text(storeContact, MARGIN_X, leftY, { size: 8, color: COLOR.muted });
    leftY += 10.5;
  }

  let rightY = MARGIN_TOP;
  const rightEdge = MARGIN_X + CONTENT_W;
  pdf.text(typeLabel, rightEdge, rightY, { size: 13, font: 'F2', color: COLOR.ink, align: 'right' });
  rightY += 17;
  pdf.text(doc.invoice_no, rightEdge, rightY, { size: 11.5, font: 'F2', color: COLOR.accent, align: 'right' });
  rightY += 16;

  // Badges on right
  let badgeX = rightEdge;
  if (isVoided) {
    const bw = 58;
    badgeX -= bw;
    pdf.rectFill(badgeX, rightY, bw, 15, COLOR.dangerBg);
    pdf.rectStroke(badgeX, rightY, bw, 15, COLOR.danger, 0.7);
    pdf.text('ANULADO', badgeX + bw / 2, rightY + 3.5, { size: 7.5, font: 'F2', color: COLOR.danger, align: 'center' });
    badgeX -= 6;
  }
  if (isSecondCopy) {
    const bw = 46;
    badgeX -= bw;
    pdf.rectFill(badgeX, rightY, bw, 15, COLOR.tableHeadBg);
    pdf.rectStroke(badgeX, rightY, bw, 15, COLOR.border, 0.6);
    pdf.text('2.ª via', badgeX + bw / 2, rightY + 3.5, { size: 7.5, font: 'F2', color: COLOR.secondary, align: 'center' });
  }
  if (isVoided || isSecondCopy) rightY += 20;

  let y = Math.max(leftY, rightY) + 8;
  pdf.line(MARGIN_X, y, MARGIN_X + CONTENT_W, y, COLOR.accent, 1.2);
  y += 12;

  // --- Not-an-invoice notice ---
  if (doc.nature_notice) {
    pdf.rectFill(MARGIN_X, y, CONTENT_W, 22, COLOR.warnBg);
    pdf.rectStroke(MARGIN_X, y, CONTENT_W, 22, COLOR.warnBorder, 0.8);
    pdf.text(doc.nature_notice, PAGE_W / 2, y + 6.5, {
      size: 9.5,
      font: 'F2',
      color: COLOR.warnText,
      align: 'center',
    });
    y += 30;
  }

  // --- Voided reason banner ---
  if (isVoided && doc.status_reason) {
    pdf.rectFill(MARGIN_X, y, CONTENT_W, 20, COLOR.dangerBg);
    pdf.rectStroke(MARGIN_X, y, CONTENT_W, 20, COLOR.danger, 0.7);
    pdf.text(`Documento anulado — Motivo: ${doc.status_reason}`, MARGIN_X + 8, y + 6, {
      size: 8,
      font: 'F2',
      color: COLOR.danger,
    });
    y += 28;
  }

  // --- Buyer & Document metadata cards ---
  const boxTop = y;
  const buyerW = 285;
  const metaX = MARGIN_X + buyerW + 14;
  const metaW = CONTENT_W - buyerW - 14;
  const boxH = 66;

  pdf.rectFill(MARGIN_X, boxTop, buyerW, boxH, COLOR.cardBg);
  pdf.rectStroke(MARGIN_X, boxTop, buyerW, boxH, COLOR.border, 0.5);
  pdf.text('CLIENTE', MARGIN_X + 9, boxTop + 7, { size: 7, font: 'F2', color: COLOR.muted });
  const buyerName = customer.company_name || 'Consumidor Final';
  pdf.text(buyerName.slice(0, 48), MARGIN_X + 9, boxTop + 18, { size: 9.5, font: 'F2', color: COLOR.ink });
  pdf.text(`NIF: ${customer.tax_id || '999999990'}`, MARGIN_X + 9, boxTop + 31, { size: 8.5, color: COLOR.secondary });
  const buyerAddr = [customer.address_detail, [customer.postal_code, customer.city].filter(Boolean).join(' '), customer.country]
    .filter(Boolean)
    .join(', ');
  let by = boxTop + 43;
  for (const addrLine of wrapText(buyerAddr, buyerW - 18, 7.5).slice(0, 2)) {
    pdf.text(addrLine, MARGIN_X + 9, by, { size: 7.5, color: COLOR.muted });
    by += 9.5;
  }

  pdf.rectFill(metaX, boxTop, metaW, boxH, COLOR.cardBg);
  pdf.rectStroke(metaX, boxTop, metaW, boxH, COLOR.border, 0.5);
  const metaRows: Array<[string, string, boolean]> = [
    ['Data de emissão', doc.invoice_date, false],
    ['Sistema', formatSystemEntry(doc.system_entry_date), false],
    ['Moeda', doc.currency || 'EUR', false],
    ['ATCUD', doc.atcud || '—', true],
  ];
  let my = boxTop + 8;
  for (const [label, val, isBold] of metaRows) {
    pdf.text(label, metaX + 9, my, { size: 7.5, color: COLOR.muted });
    pdf.text(val, metaX + metaW - 9, my, {
      size: isBold ? 8.5 : 8,
      font: isBold ? 'F2' : 'F1',
      color: COLOR.ink,
      align: 'right',
    });
    my += 13.5;
  }

  y = boxTop + boxH + 10;

  // --- NC / ND Reference strip ---
  if (doc.original_invoice_no || doc.credit_reason) {
    const refParts: string[] = [];
    if (doc.original_invoice_no) refParts.push(`Documento original: ${doc.original_invoice_no}`);
    if (doc.credit_reason) refParts.push(`Motivo: ${doc.credit_reason}`);
    const refLines = wrapText(refParts.join('  ·  '), CONTENT_W - 16, 8);
    const refH = Math.max(20, refLines.length * 11 + 8);
    pdf.rectFill(MARGIN_X, y, CONTENT_W, refH, COLOR.cardBg);
    pdf.rectStroke(MARGIN_X, y, CONTENT_W, refH, COLOR.border, 0.5);
    let ry = y + 6;
    for (const rl of refLines) {
      pdf.text(rl, MARGIN_X + 8, ry, { size: 8, font: 'F2', color: COLOR.secondary });
      ry += 11;
    }
    y += refH + 10;
  }

  // --- Line Items Table ---
  y = drawTableHeader(pdf, y);
  const bottomLimit = PAGE_H - MARGIN_BOTTOM - 26;

  // Despacho 8632/2014 2.2.11: every page names the document and carries the running total of the lines.
  let carriedCents = 0;
  const drawCarried = (label: string) => {
    const amount = `${Math.floor(carriedCents / 100)}.${String(carriedCents % 100).padStart(2, '0')}`;
    pdf.text(label, COL.vatX, y + 5, { size: 8.2, font: 'F2', color: COLOR.secondary, align: 'right' });
    pdf.text(amount, COL.totalX, y + 5, { size: 8.2, font: 'F2', color: COLOR.ink, align: 'right' });
    y += 18;
  };
  const continueOnNextPage = () => {
    drawCarried('A transportar');
    startPage();
    y = MARGIN_TOP;
    pdf.text(`${typeLabel} ${doc.invoice_no} (continuação)`, MARGIN_X, y, {
      size: 9,
      font: 'F2',
      color: COLOR.secondary,
    });
    y += 16;
    y = drawTableHeader(pdf, y);
    drawCarried('Transporte');
  };

  for (const line of lines) {
    const descLines = wrapText(line.description || line.product_code || '-', COL.descW, 8.2);
    const exempParts = [line.tax_exemption_code, line.tax_exemption_reason].filter(Boolean).join(' - ');
    const exempLines = exempParts ? wrapText(exempParts, COL.descW, 6.8) : [];
    const discounted = Number(line.discount_amount) > 0;
    const rowH = Math.max(
      18,
      descLines.length * 10.5 + exempLines.length * 8.5 + (discounted ? 21 : 0) + 7,
    );

    if (y + rowH > bottomLimit) {
      continueOnNextPage();
    }
    carriedCents += Math.round(Number(line.line_gross) * 100);

    let dy = y + 5;
    for (const dl of descLines) {
      pdf.text(dl, COL.descX, dy, { size: 8.2, color: COLOR.ink });
      dy += 10.5;
    }
    for (const el of exempLines) {
      pdf.text(el, COL.descX, dy, { size: 6.8, font: 'F3', color: COLOR.muted });
      dy += 8.5;
    }

    pdf.text(line.quantity, COL.qtyX, y + 5, { size: 8.2, color: COLOR.ink, align: 'right' });
    pdf.text(line.unit_of_measure || 'UN', COL.unitX, y + 5, { size: 7.5, color: COLOR.muted, align: 'center' });
    pdf.text(line.unit_price_gross || line.unit_price_net, COL.priceX, y + 5, {
      size: 8.2,
      color: COLOR.ink,
      align: 'right',
    });
    pdf.text(formatVatRate(line.vat_rate, line.tax_code), COL.vatX, y + 5, {
      size: 7.5,
      color: COLOR.secondary,
      align: 'right',
    });
    const amounts = discounted
      ? ([
          [line.line_before_discount, 'F1'],
          [`-${line.discount_amount}`, 'F1'],
          [line.line_gross, 'F2'],
        ] as const)
      : ([[line.line_gross, 'F2']] as const);
    if (discounted) {
      pdf.text('Desconto', COL.vatX, y + 15.5, { size: 7.5, color: COLOR.muted, align: 'right' });
    }
    amounts.forEach(([amount, font], index) =>
      pdf.text(amount, COL.totalX, y + 5 + index * 10.5, {
        size: 8.2,
        font,
        color: COLOR.ink,
        align: 'right',
      }),
    );

    y += rowH;
    pdf.line(MARGIN_X, y, MARGIN_X + CONTENT_W, y, [0.91, 0.92, 0.935], 0.4);
  }

  if (lines.length === 0) {
    pdf.text('Sem linhas de detalhe.', COL.descX, y + 6, { size: 8, font: 'F3', color: COLOR.muted });
    y += 22;
  }

  // --- Summary + Fiscal Compliance Footer (keep together) ---
  const vatRowsH = Math.max(1, vatSummary.length) * 14 + 28;
  const payRowsH = payments.length > 0 ? payments.length * 13 + 22 : 0;
  const summaryH = Math.max(76, vatRowsH + payRowsH);
  const complianceH = 104;
  const neededBottom = summaryH + 18 + complianceH;

  if (y + 14 + neededBottom > PAGE_H - MARGIN_BOTTOM - 16) {
    continueOnNextPage();
  }
  y += 14;

  // Left: VAT summary + Payments
  const leftSummaryW = 290;
  let sy = y;
  pdf.text('RESUMO DE IVA', MARGIN_X, sy, { size: 7, font: 'F2', color: COLOR.muted });
  sy += 10;
  pdf.rectFill(MARGIN_X, sy, leftSummaryW, 15, COLOR.tableHeadBg);
  pdf.text('Taxa', MARGIN_X + 6, sy + 4, { size: 7, font: 'F2', color: COLOR.secondary });
  pdf.text('Cód.', MARGIN_X + 70, sy + 4, { size: 7, font: 'F2', color: COLOR.secondary });
  pdf.text('Base', MARGIN_X + 195, sy + 4, { size: 7, font: 'F2', color: COLOR.secondary, align: 'right' });
  pdf.text('IVA', MARGIN_X + leftSummaryW - 6, sy + 4, { size: 7, font: 'F2', color: COLOR.secondary, align: 'right' });
  sy += 15;
  for (const v of vatSummary) {
    pdf.text(`${v.vat_rate}%`, MARGIN_X + 6, sy + 3.5, { size: 7.8, color: COLOR.ink });
    pdf.text(v.tax_code || '—', MARGIN_X + 70, sy + 3.5, { size: 7.8, color: COLOR.muted });
    pdf.text(formatMoney(v.taxable_net, doc.currency), MARGIN_X + 195, sy + 3.5, {
      size: 7.8,
      color: COLOR.ink,
      align: 'right',
    });
    pdf.text(formatMoney(v.tax_amount, doc.currency), MARGIN_X + leftSummaryW - 6, sy + 3.5, {
      size: 7.8,
      color: COLOR.ink,
      align: 'right',
    });
    sy += 14;
    pdf.line(MARGIN_X, sy, MARGIN_X + leftSummaryW, sy, [0.91, 0.92, 0.935], 0.4);
  }

  if (payments.length > 0) {
    sy += 10;
    pdf.text('PAGAMENTOS', MARGIN_X, sy, { size: 7, font: 'F2', color: COLOR.muted });
    sy += 10;
    for (const p of payments) {
      pdf.text(p.method || '—', MARGIN_X + 6, sy, { size: 7.8, color: COLOR.secondary });
      pdf.text(formatMoney(p.amount, doc.currency), MARGIN_X + leftSummaryW - 6, sy, {
        size: 7.8,
        font: 'F2',
        color: COLOR.ink,
        align: 'right',
      });
      sy += 13;
    }
  }

  // Right: Totals box
  const totalsW = 210;
  const totalsX = MARGIN_X + CONTENT_W - totalsW;
  const totalsH = 68;
  pdf.rectFill(totalsX, y, totalsW, totalsH, COLOR.cardBg);
  pdf.rectStroke(totalsX, y, totalsW, totalsH, COLOR.border, 0.6);
  pdf.text('Total ilíquido', totalsX + 10, y + 10, { size: 8.5, color: COLOR.secondary });
  pdf.text(formatMoney(doc.net_total, doc.currency), totalsX + totalsW - 10, y + 10, {
    size: 8.5,
    color: COLOR.ink,
    align: 'right',
  });
  pdf.text('Total IVA', totalsX + 10, y + 25, { size: 8.5, color: COLOR.secondary });
  pdf.text(formatMoney(doc.tax_payable, doc.currency), totalsX + totalsW - 10, y + 25, {
    size: 8.5,
    color: COLOR.ink,
    align: 'right',
  });
  pdf.line(totalsX + 10, y + 40, totalsX + totalsW - 10, y + 40, COLOR.border, 0.7);
  pdf.text('TOTAL', totalsX + 10, y + 47, { size: 11, font: 'F2', color: COLOR.ink });
  pdf.text(formatMoney(doc.gross_total, doc.currency), totalsX + totalsW - 10, y + 47, {
    size: 11.5,
    font: 'F2',
    color: COLOR.ink,
    align: 'right',
  });

  // --- Fiscal Compliance Footer (anchored near bottom of last page) ---
  const footerY = Math.max(Math.max(sy, y + totalsH) + 18, PAGE_H - MARGIN_BOTTOM - 118);
  pdf.line(MARGIN_X, footerY, MARGIN_X + CONTENT_W, footerY, COLOR.border, 0.7);

  const qrSize = 86;
  const qrDrawn = pdf.qrCode(doc.qr_content, MARGIN_X, footerY + 10, qrSize);
  const infoX = qrDrawn ? MARGIN_X + qrSize + 14 : MARGIN_X;

  let fy = footerY + 14;
  pdf.text(`ATCUD: ${doc.atcud || '—'}`, infoX, fy, { size: 9.5, font: 'F2', color: COLOR.ink });
  fy += 15;
  pdf.text(doc.certification_text, infoX, fy, { size: 8, color: COLOR.secondary });
  fy += 13;
  pdf.text(`Hash control: ${doc.hash_control}`, infoX, fy, { size: 7.5, font: 'F4', color: COLOR.muted });
  fy += 14;
  const footerStore = [store.legal_name, store.nif ? `NIF ${store.nif}` : '', store.email || '', store.phone || '']
    .filter(Boolean)
    .join('  ·  ');
  for (const fl of wrapText(footerStore, MARGIN_X + CONTENT_W - infoX, 7.5).slice(0, 2)) {
    pdf.text(fl, infoX, fy, { size: 7.5, color: COLOR.muted });
    fy += 10;
  }

  // --- Page numbers across all pages ---
  const totalPages = pdf.pages.length;
  for (let i = 0; i < totalPages; i++) {
    const label = `Página ${i + 1} de ${totalPages}`;
    const drawX = MARGIN_X + CONTENT_W - approxTextWidth(label, 7.5, false);
    const drawY = PAGE_H - (PAGE_H - MARGIN_BOTTOM + 4) - 7.5 * 0.78;
    pdf.pages[i].push(
      `q 0.420 0.447 0.502 rg BT /F1 7.50 Tf 1 0 0 1 ${num(drawX)} ${num(drawY)} Tm ${pdfStringHex(label)} Tj ET Q`,
    );
  }

  return pdf.build();
}
