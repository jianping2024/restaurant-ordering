import { escapeHtml, storeEmailHtml, storeEmailPoweredLine } from '@/lib/email/store-email-layout';
import { formatCalendarDayWithWeekday } from '@/lib/format-dashboard-date';
import { fillTemplate } from '@/lib/i18n/fill-template';
import type { ReservationGuestLocale } from '@/lib/reservations/reservation-rules';

export type ReservationDecisionKind = 'confirmed' | 'declined';

export type ReservationEmailParams = {
  kind: ReservationDecisionKind;
  locale: ReservationGuestLocale;
  restaurantName: string;
  restaurantAddress?: string | null;
  restaurantPhone?: string | null;
  logoUrl?: string | null;
  publicOrigin?: string | null;
  guestName: string;
  reservationDate: string;
  slotTime: string;
  partySize: number;
  merchantNote?: string | null;
};

type LocaleCopy = {
  confirmedSubject: string;
  declinedSubject: string;
  confirmedPill: string;
  declinedPill: string;
  greeting: string;
  confirmedLead: string;
  declinedLead: string;
  dateLabel: string;
  partyLabel: string;
  partyValue: string;
  guestLabel: string;
  noteLabel: string;
  confirmedCta: string;
  declinedCta: string;
  addrLabel: string;
  telLabel: string;
  noReplyHint: string;
};

const COPY: Record<ReservationGuestLocale, LocaleCopy> = {
  pt: {
    confirmedSubject: 'Reserva confirmada em {store} · {date} {time}',
    declinedSubject: 'Sobre o seu pedido de reserva em {store} · {date} {time}',
    confirmedPill: '✓ Reserva confirmada',
    declinedPill: 'Sem disponibilidade neste horário',
    greeting: 'Olá {name},',
    confirmedLead: 'A sua reserva em {store} está confirmada. Teremos todo o gosto em recebê-lo!',
    declinedLead:
      'Agradecemos o seu contacto com {store}. Lamentamos informar que já não temos mesa disponível para o horário pedido.',
    dateLabel: 'Data e hora',
    partyLabel: 'Pessoas',
    partyValue: '{count} pessoas',
    guestLabel: 'Nome',
    noteLabel: 'Mensagem do restaurante',
    confirmedCta: 'Ligar para o restaurante',
    declinedCta: 'Ligar para ver outro horário',
    addrLabel: 'Morada',
    telLabel: 'Telefone',
    noReplyHint: 'Por favor não responda a este email. Para alterar ou cancelar, ligue diretamente para o restaurante.',
  },
  en: {
    confirmedSubject: 'Booking confirmed at {store} · {date} {time}',
    declinedSubject: 'Update on your booking request at {store} · {date} {time}',
    confirmedPill: '✓ Booking confirmed',
    declinedPill: 'No availability for this slot',
    greeting: 'Hi {name},',
    confirmedLead: 'Your table at {store} is confirmed. We look forward to welcoming you!',
    declinedLead:
      'Thank you for reaching out to {store}. Unfortunately, we are fully booked for your requested time.',
    dateLabel: 'Date & time',
    partyLabel: 'Guests',
    partyValue: '{count} guests',
    guestLabel: 'Name',
    noteLabel: 'Note from the restaurant',
    confirmedCta: 'Call the restaurant',
    declinedCta: 'Call to check another time',
    addrLabel: 'Address',
    telLabel: 'Phone',
    noReplyHint: 'Please do not reply directly to this email. To change or cancel, call the restaurant.',
  },
  zh: {
    confirmedSubject: '【{store}】您的订座已确认 · {date} {time}',
    declinedSubject: '【{store}】关于您的订座请求 · {date} {time}',
    confirmedPill: '✓ 订座已确认',
    declinedPill: '该时段暂无法安排',
    greeting: '{name} 您好，',
    confirmedLead: '您在 {store} 的订座已确认，我们已为您预留好座位，期待您的光临！',
    declinedLead: '感谢您选择 {store}。很抱歉，您预约的时段目前桌位已满，暂无法安排。',
    dateLabel: '日期时间',
    partyLabel: '人数',
    partyValue: '{count} 位',
    guestLabel: '预订人',
    noteLabel: '餐厅留言',
    confirmedCta: '致电餐厅',
    declinedCta: '致电另约时间',
    addrLabel: '餐厅地址',
    telLabel: '联系电话',
    noReplyHint: '请勿直接回复此邮件。如需改期或取消，请直接致电餐厅。',
  },
};

export function buildReservationDecisionEmail(params: ReservationEmailParams): {
  subject: string;
  text: string;
  html: string;
} {
  const t = COPY[params.locale];
  const isConfirmed = params.kind === 'confirmed';
  const dateText = formatCalendarDayWithWeekday(params.locale, params.reservationDate);
  const partyText = fillTemplate(t.partyValue, { count: params.partySize });
  const dateTimeText = `${dateText} · ${params.slotTime}`;

  const subject = fillTemplate(isConfirmed ? t.confirmedSubject : t.declinedSubject, {
    store: params.restaurantName,
    date: dateText,
    time: params.slotTime,
  });
  const pill = isConfirmed ? t.confirmedPill : t.declinedPill;
  const greeting = fillTemplate(t.greeting, { name: params.guestName });
  const lead = fillTemplate(isConfirmed ? t.confirmedLead : t.declinedLead, {
    store: params.restaurantName,
  });
  const ctaLabel = isConfirmed ? t.confirmedCta : t.declinedCta;
  const note = params.merchantNote?.trim() || null;
  const phone = params.restaurantPhone?.trim() || null;
  const address = params.restaurantAddress?.trim() || null;
  const powered = storeEmailPoweredLine(params.locale, params.restaurantName);

  const textLines = [
    `${params.restaurantName} — ${pill}`,
    '',
    greeting,
    lead,
    '',
    `${t.dateLabel}: ${dateTimeText}`,
    `${t.partyLabel}: ${partyText}`,
    `${t.guestLabel}: ${params.guestName}`,
    ...(note ? ['', `${t.noteLabel}: ${note}`] : []),
    ...(address ? [`${t.addrLabel}: ${address}`] : []),
    ...(phone ? [`${t.telLabel}: ${phone}`] : []),
    '',
    t.noReplyHint,
    powered,
  ];

  const pillStyle = isConfirmed
    ? 'background-color:#eaf7f0;color:#1f7a4c;border:1px solid #b7e3cb;'
    : 'background-color:#f4f1ea;color:#6f685f;border:1px solid #dfd8cb;';

  const noteHtml = note
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:18px;background-color:#fffaf0;border-left:3px solid #b8862b;border-radius:0 10px 10px 0;">
        <tr><td style="padding:11px 14px;font-size:13px;line-height:1.55;color:#4a453e;">
          <div style="font-size:12px;font-weight:bold;color:#8a5a00;margin-bottom:3px;">${escapeHtml(t.noteLabel)}</div>
          ${escapeHtml(note)}
        </td></tr>
      </table>`
    : '';

  const ctaHtml = phone
    ? `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:20px auto 8px;">
        <tr><td align="center" style="border-radius:10px;background-color:${isConfirmed ? '#b8862b' : '#ffffff'};${isConfirmed ? '' : 'border:1px solid #d7cfc0;'}">
          <a href="tel:${escapeHtml(phone)}" style="display:inline-block;padding:11px 22px;font-size:13px;font-weight:bold;color:${isConfirmed ? '#ffffff' : '#1f1d1a'};text-decoration:none;">${escapeHtml(ctaLabel)}</a>
        </td></tr>
      </table>`
    : '';

  const contactParts: string[] = [];
  if (address) contactParts.push(`${escapeHtml(t.addrLabel)}: ${escapeHtml(address)}`);
  if (phone) {
    contactParts.push(
      `${escapeHtml(t.telLabel)}: <a href="tel:${escapeHtml(phone)}" style="color:#b8862b;text-decoration:none;font-weight:bold;">${escapeHtml(phone)}</a>`,
    );
  }

  const html = storeEmailHtml({
    locale: params.locale,
    restaurantName: params.restaurantName,
    logoUrl: params.logoUrl,
    publicOrigin: params.publicOrigin,
    pill,
    pillStyle,
    bodyHtml: `<p style="margin:0 0 10px;font-size:15px;font-weight:bold;color:#1f1d1a;">${escapeHtml(greeting)}</p>
          <p style="margin:0 0 18px;font-size:14px;line-height:1.65;color:#4a453e;">${escapeHtml(lead)}</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#faf8f3;border:1px solid #e8e1d3;border-radius:12px;margin-bottom:18px;">
            <tr><td style="padding:14px 16px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td style="padding:0 0 8px;border-bottom:1px solid #efeae0;font-size:13px;color:#77716a;">${escapeHtml(t.dateLabel)}</td>
                  <td align="right" style="padding:0 0 8px;border-bottom:1px solid #efeae0;font-size:13px;font-weight:bold;color:#1f1d1a;">${escapeHtml(dateTimeText)}</td>
                </tr>
                <tr>
                  <td style="padding:8px 0;border-bottom:1px solid #efeae0;font-size:13px;color:#77716a;">${escapeHtml(t.partyLabel)}</td>
                  <td align="right" style="padding:8px 0;border-bottom:1px solid #efeae0;font-size:13px;font-weight:bold;color:#1f1d1a;">${escapeHtml(partyText)}</td>
                </tr>
                <tr>
                  <td style="padding:8px 0 0;font-size:13px;color:#77716a;">${escapeHtml(t.guestLabel)}</td>
                  <td align="right" style="padding:8px 0 0;font-size:13px;font-weight:bold;color:#1f1d1a;">${escapeHtml(params.guestName)}</td>
                </tr>
              </table>
            </td></tr>
          </table>
          ${noteHtml}
          ${ctaHtml}`,
    footerHtml: `${contactParts.length > 0 ? `<div>${contactParts.join(' · ')}</div>` : ''}
            <div style="margin-top:4px;">${escapeHtml(t.noReplyHint)}</div>`,
  });

  return { subject, text: textLines.join('\n'), html };
}
