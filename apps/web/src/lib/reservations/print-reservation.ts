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

function openPrintDocument(params: {
  lang: UILanguage;
  docTitle: string;
  windowFeatures: string;
  styles: string;
  toolbarText: string;
  printButtonLabel: string;
  bodyHtml: string;
}): boolean {
  const { lang, docTitle, windowFeatures, styles, toolbarText, printButtonLabel, bodyHtml } = params;
  const win = window.open('', '_blank', windowFeatures);
  if (!win) return false;

  win.document.write(`<!doctype html>
<html lang="${escapeHtml(lang)}">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(docTitle)}</title>
    <style>${styles}</style>
  </head>
  <body>
    <div class="no-print">
      <p class="print-summary">${escapeHtml(toolbarText)}</p>
      <button class="print-btn" type="button" onclick="window.print()">${escapeHtml(printButtonLabel)}</button>
    </div>
    ${bodyHtml}
  </body>
</html>`);
  win.document.close();
  win.focus();
  win.print();
  return true;
}

const SHARED_BASE_STYLES = `
  * { box-sizing: border-box; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Noto Sans SC", sans-serif;
    color: #1a1a1a;
    background: #fff;
    margin: 0;
    padding: 28px;
  }
  .store { font-size: 13px; color: #52525b; margin: 0 0 4px; }
  h1 { font-size: 22px; margin: 0; line-height: 1.3; }
  .no-print {
    margin: 0 auto 16px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .print-summary { font-size: 13px; color: #52525b; margin: 0; }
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
  .meta {
    margin-top: 18px;
    padding-top: 12px;
    border-top: 1px dashed #d4d4d8;
    font-size: 12px;
    color: #52525b;
    line-height: 1.6;
  }
  .meta p { margin: 2px 0; }
  @media print {
    body { padding: 0; }
    .no-print { display: none; }
  }
`;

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
 * Sole filter & sort for the daily host-stand reservation list print sheet.
 * Includes active bookings (`new` + `confirmed`) for the given YYYY-MM-DD date,
 * ordered chronologically by slot time.
 */
export function getPrintableDayReservations(
  reservations: ReservationRow[],
  date: string,
): ReservationRow[] {
  return reservations
    .filter((row) => row.reservation_date === date && row.status !== 'declined')
    .sort(
      (a, b) =>
        a.slot_time.localeCompare(b.slot_time) ||
        a.created_at.localeCompare(b.created_at) ||
        a.id.localeCompare(b.id),
    );
}

/**
 * Prints a single reservation confirmation slip.
 * Returns `false` if the browser blocks pop-ups.
 */
export function printReservation(options: {
  item: PrintableReservation;
  restaurantName: string;
  lang: UILanguage;
  timeZone: string;
}): boolean {
  const { item, restaurantName, lang, timeZone } = options;
  const messages = getReservationMessages(lang);
  const t = messages.staff;
  const g = messages.guest;

  const printedLabel = fillTemplate(t.printedAt, {
    time: formatCollectedPaymentTime(lang, new Date().toISOString(), timeZone),
  });

  const styles = `${SHARED_BASE_STYLES}
    .no-print { max-width: 640px; }
    .sheet {
      max-width: 640px;
      margin: 0 auto;
      border: 1px solid #d4d4d8;
      border-radius: 12px;
      padding: 28px;
      break-inside: avoid;
    }
    .header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 16px;
      padding-bottom: 16px;
      border-bottom: 1px solid #e4e4e7;
    }
    .badge {
      display: inline-block;
      padding: 4px 10px;
      border-radius: 999px;
      border: 1px solid #27272a;
      font-size: 12px;
      font-weight: 600;
      white-space: nowrap;
    }
    table { width: 100%; border-collapse: collapse; margin-top: 16px; }
    th, td {
      text-align: left;
      vertical-align: top;
      padding: 10px 0;
      border-bottom: 1px solid #f4f4f5;
      font-size: 14px;
      line-height: 1.5;
    }
    th { width: 130px; color: #52525b; font-weight: 500; padding-right: 16px; }
    td { white-space: pre-wrap; word-break: break-word; }
    @media print {
      .sheet { border: none; padding: 0; max-width: none; margin: 0; }
    }
  `;

  return openPrintDocument({
    lang,
    docTitle: `${restaurantName} — ${t.title} · ${item.whenLabel}`,
    windowFeatures: 'width=760,height=920',
    styles,
    toolbarText: '',
    printButtonLabel: t.print,
    bodyHtml: renderReservationSheet({
      item,
      restaurantName,
      lang,
      timeZone,
      printedLabel,
      t,
      g,
    }),
  });
}

/**
 * Sole browser print entry for a single day's reservation list (host-stand sheet).
 * Returns `false` if there are no active reservations for `date` or pop-ups are blocked.
 */
export function printReservationDayList(options: {
  date: string;
  dateLabel: string;
  reservations: ReservationRow[];
  restaurantName: string;
  lang: UILanguage;
  timeZone: string;
}): boolean {
  const { date, dateLabel, reservations, restaurantName, lang, timeZone } = options;
  const dayRows = getPrintableDayReservations(reservations, date);
  if (dayRows.length === 0) return false;

  const t = getReservationMessages(lang).staff;
  const totalGuests = dayRows.reduce((sum, row) => sum + row.party_size, 0);
  const summaryText = fillTemplate(t.printDaySummary, {
    count: dayRows.length,
    guests: totalGuests,
  });
  const printedLabel = fillTemplate(t.printedAt, {
    time: formatCollectedPaymentTime(lang, new Date().toISOString(), timeZone),
  });

  const rowsHtml = dayRows
    .map((row) => {
      const scrubbed = row.guest_phone === null;
      const tablesText =
        row.assigned_tables && row.assigned_tables.length > 0
          ? row.assigned_tables.map((tb) => tb.displayName).join(' + ')
          : '—';
      const guestNameText = scrubbed ? t.scrubbed : row.guest_name || '—';
      const phoneText = scrubbed || !row.guest_phone ? '—' : row.guest_phone;
      const notes: string[] = [];
      if (row.guest_note) notes.push(`${t.guestNote}: ${row.guest_note}`);
      if (row.merchant_note) notes.push(`${t.merchantNote}: ${row.merchant_note}`);
      const notesText = notes.length > 0 ? notes.join('\n') : '—';
      const statusClass = row.status === 'new' ? 'status-new' : 'status-confirmed';

      return `
        <tr>
          <td class="col-time">${escapeHtml(row.slot_time)}</td>
          <td class="col-guests">${escapeHtml(fillTemplate(t.partySize, { count: row.party_size }))}</td>
          <td class="col-table">${escapeHtml(tablesText)}</td>
          <td class="col-name">${escapeHtml(guestNameText)}</td>
          <td class="col-phone">${escapeHtml(phoneText)}</td>
          <td class="col-status"><span class="status-pill ${statusClass}">${escapeHtml(t.status[row.status])}</span></td>
          <td class="col-note">${escapeHtml(notesText)}</td>
        </tr>
      `;
    })
    .join('');

  const styles = `${SHARED_BASE_STYLES}
    .no-print { max-width: 960px; }
    .day-sheet {
      max-width: 960px;
      margin: 0 auto;
    }
    .header {
      display: flex;
      align-items: flex-end;
      justify-content: space-between;
      gap: 16px;
      padding-bottom: 14px;
      border-bottom: 2px solid #18181b;
    }
    .summary-badge {
      font-size: 13px;
      font-weight: 600;
      color: #18181b;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 12px;
      font-size: 13px;
      line-height: 1.45;
    }
    thead { display: table-header-group; }
    th {
      text-align: left;
      font-size: 12px;
      font-weight: 600;
      color: #52525b;
      padding: 8px 10px 8px 0;
      border-bottom: 1px solid #d4d4d8;
      white-space: nowrap;
    }
    td {
      text-align: left;
      vertical-align: top;
      padding: 10px 10px 10px 0;
      border-bottom: 1px solid #e4e4e7;
      word-break: break-word;
    }
    tr { break-inside: avoid; page-break-inside: avoid; }
    .col-time { font-weight: 700; font-variant-numeric: tabular-nums; white-space: nowrap; width: 68px; }
    .col-guests { font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; width: 64px; }
    .col-table { font-weight: 600; white-space: nowrap; width: 88px; }
    .col-name { width: 150px; }
    .col-phone { font-variant-numeric: tabular-nums; white-space: nowrap; width: 130px; }
    .col-status { white-space: nowrap; width: 80px; }
    .col-note { white-space: pre-wrap; color: #3f3f46; }
    .status-pill {
      display: inline-block;
      padding: 1px 7px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      border: 1px solid #d4d4d8;
    }
    .status-new { border-color: #d97706; color: #92400e; background: #fffbeb; }
    .status-confirmed { border-color: #059669; color: #065f46; background: #ecfdf5; }
    @media print {
      @page { margin: 12mm; }
      .day-sheet { max-width: none; }
    }
  `;

  const bodyHtml = `
    <main class="day-sheet">
      <header class="header">
        <div>
          <p class="store">${escapeHtml(restaurantName)}</p>
          <h1>${escapeHtml(t.title)} · ${escapeHtml(dateLabel)}</h1>
        </div>
        <span class="summary-badge">${escapeHtml(summaryText)}</span>
      </header>
      <table>
        <thead>
          <tr>
            <th>${escapeHtml(t.printDayColTime)}</th>
            <th>${escapeHtml(t.printDayColGuests)}</th>
            <th>${escapeHtml(t.printDayColTable)}</th>
            <th>${escapeHtml(t.printDayColName)}</th>
            <th>${escapeHtml(t.printDayColPhone)}</th>
            <th>${escapeHtml(t.printDayColStatus)}</th>
            <th>${escapeHtml(t.printDayColNote)}</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>
      <footer class="meta">
        <p>${escapeHtml(printedLabel)}</p>
      </footer>
    </main>
  `;

  return openPrintDocument({
    lang,
    docTitle: `${restaurantName} — ${t.title} · ${date}`,
    windowFeatures: 'width=1024,height=840',
    styles,
    toolbarText: summaryText,
    printButtonLabel: t.print,
    bodyHtml,
  });
}
