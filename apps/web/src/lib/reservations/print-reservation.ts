import { formatCollectedPaymentTime } from '@/lib/format-dashboard-date';
import type { UILanguage } from '@/lib/i18n';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getReservationMessages, type ReservationMessages } from '@/lib/i18n/reservation-messages';
import type { ReservationRow } from '@/lib/reservations/reservation-rules';

export type PrintableReservation = {
  row: ReservationRow;
  whenLabel: string;
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderRow(label: string, value: string): string {
  return `
    <tr>
      <th>${escapeHtml(label)}</th>
      <td>${escapeHtml(value)}</td>
    </tr>
  `;
}

function renderReservationSheet(params: {
  item: PrintableReservation;
  restaurantName: string;
  lang: UILanguage;
  timeZone: string;
  printedLabel: string;
  t: ReservationMessages['staff'];
  g: ReservationMessages['guest'];
}): string {
  const { item, restaurantName, lang, timeZone, printedLabel, t, g } = params;
  const { row, whenLabel } = item;
  const scrubbed = row.guest_phone === null;
  const partyLabel = fillTemplate(t.partySize, { count: row.party_size });
  const statusLabel = t.status[row.status];
  const createdLabel = fillTemplate(t.createdAt, {
    time: formatCollectedPaymentTime(lang, row.created_at, timeZone),
  });

  const detailRows: string[] = [
    renderRow(g.time, whenLabel),
    renderRow(g.party, partyLabel),
  ];

  if (row.assigned_tables && row.assigned_tables.length > 0) {
    detailRows.push(
      renderRow(
        t.assignedTablesLabel,
        row.assigned_tables.map((tb) => tb.displayName).join(' + '),
      ),
    );
  }

  if (scrubbed) {
    detailRows.push(renderRow(g.contactTitle, t.scrubbed));
  } else {
    if (row.guest_name) detailRows.push(renderRow(g.name, row.guest_name));
    if (row.guest_phone) detailRows.push(renderRow(g.phone, row.guest_phone));
    if (row.guest_email) detailRows.push(renderRow(g.email, row.guest_email));
  }

  if (row.guest_note) {
    detailRows.push(renderRow(t.guestNote, row.guest_note));
  }
  if (row.merchant_note) {
    detailRows.push(renderRow(t.merchantNote, row.merchant_note));
  }

  const metaItems: string[] = [createdLabel];
  if (row.source) {
    metaItems.push(fillTemplate(t.source, { source: row.source }));
  }
  if (row.email_status === 'sent') {
    metaItems.push(t.emailSent);
  } else if (row.email_status === 'failed') {
    metaItems.push(t.emailFailed);
  }
  if (row.handled_at && row.handled_by_name) {
    metaItems.push(
      `${statusLabel}: ${fillTemplate(t.handledBy, {
        name: row.handled_by_name,
        time: formatCollectedPaymentTime(lang, row.handled_at, timeZone),
      })}`,
    );
  }

  return `
    <main class="sheet">
      <header class="header">
        <div>
          <p class="store">${escapeHtml(restaurantName)}</p>
          <h1>${escapeHtml(t.title)} · ${escapeHtml(whenLabel)}</h1>
        </div>
        <span class="badge">${escapeHtml(statusLabel)}</span>
      </header>
      <table>
        <tbody>
          ${detailRows.join('')}
        </tbody>
      </table>
      <footer class="meta">
        <p>${escapeHtml(metaItems.join(' · '))}</p>
        <p>${escapeHtml(printedLabel)}</p>
      </footer>
    </main>
  `;
}

/**
 * Sole browser print entry for reservations (single card and batch share one sheet renderer).
 * Returns `false` if there is nothing to print or the browser blocks pop-ups.
 */
export function printReservations(options: {
  items: PrintableReservation[];
  restaurantName: string;
  lang: UILanguage;
  timeZone: string;
}): boolean {
  const { items, restaurantName, lang, timeZone } = options;
  if (items.length === 0) return false;

  const messages = getReservationMessages(lang);
  const t = messages.staff;
  const g = messages.guest;

  const win = window.open('', '_blank', 'width=760,height=920');
  if (!win) return false;

  const printedLabel = fillTemplate(t.printedAt, {
    time: formatCollectedPaymentTime(lang, new Date().toISOString(), timeZone),
  });

  const sheets = items
    .map((item) =>
      renderReservationSheet({
        item,
        restaurantName,
        lang,
        timeZone,
        printedLabel,
        t,
        g,
      }),
    )
    .join('');

  const docTitle =
    items.length === 1
      ? `${restaurantName} — ${t.title} · ${items[0].whenLabel}`
      : `${restaurantName} — ${t.title} (${items.length})`;

  win.document.write(`<!doctype html>
<html lang="${escapeHtml(lang)}">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(docTitle)}</title>
    <style>
      * { box-sizing: border-box; }
      body {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Noto Sans SC", sans-serif;
        color: #1a1a1a;
        background: #fff;
        margin: 0;
        padding: 32px;
      }
      .sheet {
        max-width: 640px;
        margin: 0 auto 24px;
        border: 1px solid #d4d4d8;
        border-radius: 12px;
        padding: 28px;
        page-break-inside: avoid;
        break-inside: avoid;
      }
      .sheet:last-of-type {
        margin-bottom: 0;
      }
      .header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 16px;
        padding-bottom: 16px;
        border-bottom: 1px solid #e4e4e7;
      }
      .store { font-size: 13px; color: #52525b; margin: 0 0 4px; }
      h1 { font-size: 22px; margin: 0; line-height: 1.3; }
      .badge {
        display: inline-block;
        padding: 4px 10px;
        border-radius: 999px;
        border: 1px solid #27272a;
        font-size: 12px;
        font-weight: 600;
        white-space: nowrap;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        margin-top: 16px;
      }
      th, td {
        text-align: left;
        vertical-align: top;
        padding: 10px 0;
        border-bottom: 1px solid #f4f4f5;
        font-size: 14px;
        line-height: 1.5;
      }
      th {
        width: 130px;
        color: #52525b;
        font-weight: 500;
        padding-right: 16px;
      }
      td {
        white-space: pre-wrap;
        word-break: break-word;
      }
      .meta {
        margin-top: 20px;
        padding-top: 14px;
        border-top: 1px dashed #d4d4d8;
        font-size: 12px;
        color: #52525b;
        line-height: 1.6;
      }
      .meta p { margin: 2px 0; }
      .no-print {
        max-width: 640px;
        margin: 0 auto 16px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      .print-count {
        font-size: 13px;
        color: #52525b;
        margin: 0;
      }
      .print-btn {
        cursor: pointer;
        border: 1px solid #18181b;
        background: #18181b;
        color: #fff;
        border-radius: 8px;
        padding: 8px 16px;
        font-size: 14px;
        font-weight: 600;
      }
      @media print {
        body { padding: 0; }
        .no-print { display: none; }
        .sheet {
          border: none;
          padding: 0;
          max-width: none;
          margin: 0;
          page-break-after: always;
          break-after: page;
        }
        .sheet:last-of-type {
          page-break-after: auto;
          break-after: auto;
        }
      }
    </style>
  </head>
  <body>
    <div class="no-print">
      <p class="print-count">${items.length > 1 ? escapeHtml(fillTemplate(t.selectedCount, { count: items.length })) : ''}</p>
      <button class="print-btn" type="button" onclick="window.print()">${escapeHtml(t.print)}</button>
    </div>
    ${sheets}
  </body>
</html>`);
  win.document.close();
  win.focus();
  win.print();
  return true;
}
