import assert from 'node:assert/strict';
import test from 'node:test';
import { parseInvoiceEmailRequest, type InvoiceEmailRequest } from './types';
import { buildInvoiceEmailCopy, buildInvoicePdfFileName } from './email-copy';
import { renderFiscalInvoicePdf } from './pdf';

function samplePayload(overrides: Partial<InvoiceEmailRequest> = {}): InvoiceEmailRequest {
  return {
    request_key: 'req-001',
    to: 'Cliente@Empresa.PT',
    reply_to: 'loja@restaurante.pt',
    locale: 'pt-PT',
    copy_label: 'ORIGINAL',
    store: {
      nif: '517535009',
      legal_name: 'Empresa Exemplo Lda',
      business_name: 'Restaurante Exemplo',
      address_detail: 'Rua Exemplo 10',
      city: 'Lisboa',
      postal_code: '1000-001',
      country: 'PT',
      phone: '+351 210 000 000',
      email: 'loja@restaurante.pt',
      software_certificate_number: '1234',
    },
    customer: {
      tax_id: '501234567',
      company_name: 'Cliente Lda',
      address_detail: 'Av. Liberdade 1',
      city: 'Lisboa',
      postal_code: '1250-001',
      country: 'PT',
    },
    document: {
      document_id: 'doc-123',
      document_type: 'FT',
      invoice_no: 'FT 2026/12',
      atcud: 'ABCD1234-12',
      invoice_date: '2026-12-25',
      system_entry_date: '2026-12-25T10:15:30',
      document_status: 'N',
      hash_4chars: 'AbCd',
      hash_control: 1,
      qr_content: 'A:517535009*B:501234567*C:PT*D:FT*E:N*F:20261225*G:FT 2026/12*H:ABCD1234-12*I1:PT*N:2.30*O:12.30*Q:AbCd*R:1234',
      currency: 'EUR',
      net_total: '10.00',
      tax_payable: '2.30',
      gross_total: '12.30',
    },
    lines: [
      {
        line_number: 1,
        product_code: 'P001',
        description: 'Prato do Dia — Bacalhau à Brás',
        quantity: '1',
        unit_of_measure: 'UN',
        unit_price_net: '10.00',
        unit_price_gross: '12.30',
        line_net: '10.00',
        line_tax: '2.30',
        line_before_discount: '12.30',
        discount_amount: '0.00',
        line_gross: '12.30',
        vat_rate: '23',
        tax_code: 'NOR',
      },
    ],
    vat_summary: [
      {
        vat_rate: '23',
        tax_code: 'NOR',
        taxable_net: '10.00',
        tax_amount: '2.30',
      },
    ],
    payments: [
      {
        method: 'MULTIBANCO',
        amount: '12.30',
      },
    ],
    ...overrides,
  };
}

test('parseInvoiceEmailRequest accepts valid payload and normalizes email/locale', () => {
  const res = parseInvoiceEmailRequest(samplePayload({ locale: 'invalid' as 'pt-PT' }));
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.data.to, 'cliente@empresa.pt');
    assert.equal(res.data.locale, 'pt-PT');
    assert.equal(res.data.reply_to, 'loja@restaurante.pt');
  }
});

test('parseInvoiceEmailRequest rejects invalid email and non-whitelisted doc types', () => {
  assert.deepEqual(parseInvoiceEmailRequest(samplePayload({ to: 'bad-email' })), {
    ok: false,
    error: 'invalid_email',
  });
  const badType = samplePayload();
  badType.document.document_type = 'GR' as 'FT';
  assert.deepEqual(parseInvoiceEmailRequest(badType), {
    ok: false,
    error: 'doc_type_not_emailable',
  });
});

test('buildInvoicePdfFileName sanitizes invoice_no and appends _2via for SECOND_COPY', () => {
  assert.equal(buildInvoicePdfFileName('FT 2026/12', 'ORIGINAL'), 'FT_2026_12.pdf');
  assert.equal(buildInvoicePdfFileName('FT 2026/12', 'SECOND_COPY'), 'FT_2026_12_2via.pdf');
});

test('buildInvoiceEmailCopy supports pt-PT, en, zh and PF notice', () => {
  const pt = buildInvoiceEmailCopy(samplePayload({ locale: 'pt-PT' }), 'Fallback');
  assert.equal(pt.subject, 'Fatura FT 2026/12 - Restaurante Exemplo');

  const en = buildInvoiceEmailCopy(samplePayload({ locale: 'en' }), 'Fallback');
  assert.equal(en.subject, 'Invoice FT 2026/12 - Restaurante Exemplo');

  const zh = buildInvoiceEmailCopy(samplePayload({ locale: 'zh' }), 'Fallback');
  assert.equal(zh.subject, '发票 FT 2026/12 - Restaurante Exemplo');

  const pf = samplePayload();
  pf.document.document_type = 'PF';
  const pfCopy = buildInvoiceEmailCopy(pf, 'Fallback');
  assert.match(pfCopy.subject, /^Fatura Pró-Forma/);
  assert.match(pfCopy.text, /não serve de fatura/);
});

test('renderFiscalInvoicePdf outputs valid A4 PDF with QR rectangles, ATCUD, and special states', () => {
  const buf = renderFiscalInvoicePdf(samplePayload());
  const raw = buf.toString('latin1');
  assert.match(raw, /^%PDF-1\.4\n/);
  assert.match(raw, /\/MediaBox \[0 0 595\.28 841\.89\]/);
  assert.match(raw, /\nxref\n/);
  assert.match(raw, /%%EOF\n$/);
  // Vector QR code draws many `re` rectangles
  const reCount = (raw.match(/ re\n/g) ?? []).length;
  assert.ok(reCount > 100, `expected vector QR rectangles, got ${reCount}`);

  // Voided + SECOND_COPY + PF + NC render cleanly with multiple lines
  const multi = samplePayload({
    copy_label: 'SECOND_COPY',
    lines: Array.from({ length: 65 }, (_, i) => ({
      line_number: i + 1,
      product_code: `P${i + 1}`,
      description: `Artigo de teste número ${i + 1} com descrição longa para testar quebra de linha`,
      quantity: '2',
      unit_of_measure: 'UN',
      unit_price_net: '5.00',
      unit_price_gross: '6.15',
      line_net: '10.00',
      line_tax: '2.30',
      line_before_discount: '12.30',
      discount_amount: '0.00',
      line_gross: '12.30',
      vat_rate: '23',
      tax_code: 'NOR',
    })),
  });
  multi.document.document_status = 'A';
  multi.document.status_reason = 'Erro de emissão';
  multi.document.document_type = 'NC';
  multi.document.original_invoice_no = 'FT 2026/11';
  multi.document.credit_reason = 'Devolução parcial';

  const multiBuf = renderFiscalInvoicePdf(multi);
  const multiRaw = multiBuf.toString('latin1');
  assert.match(multiRaw, /\/Count [2-9]/, 'expected multi-page PDF for 65 lines');
  assert.match(multiRaw, /%%EOF\n$/);
});

test('a discounted line shows menu price, discount and what was paid', () => {
  const sample = samplePayload();
  const discounted = {
    ...sample.lines[0]!,
    line_before_discount: '13.67',
    discount_amount: '1.37',
  };
  const parsed = parseInvoiceEmailRequest(samplePayload({ lines: [discounted] }));
  assert.equal(parsed.ok && parsed.data.lines[0]!.discount_amount, '1.37');

  const text = (lines: InvoiceEmailRequest['lines']) =>
    renderFiscalInvoicePdf(samplePayload({ lines })).toString('latin1').toUpperCase();
  const hex = (value: string) => `<${Buffer.from(value, 'latin1').toString('hex').toUpperCase()}>`;
  const withDiscount = text([discounted]);
  for (const part of ['Desconto', '-1.37', '13.67', '12.30']) {
    assert.ok(withDiscount.includes(hex(part)), part);
  }
  assert.ok(!text(sample.lines).includes(hex('Desconto')));
});
