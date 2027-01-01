import {
  escapeHtml,
  storeEmailHtml,
  storeEmailPoweredLine,
} from '@/lib/email/store-email-layout';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { MEMBER_OTP_LENGTH } from '@/lib/customers/member-rules';
import type { ReservationGuestLocale } from '@/lib/reservations/reservation-rules';

export type MemberMailStore = {
  name: string;
  address: string | null;
  phone: string | null;
  logoUrl: string | null;
  publicOrigin: string | null;
};

const COPY = {
  pt: {
    codeSubject: '{code} é o seu código · {store}',
    codePill: 'Cartão de membro',
    codeLead: 'Introduza este código na página do restaurante:',
    codeExpiry: 'Válido durante 15 minutos. Só pode ser usado uma vez.',
    linkLead: 'Ou abra a ligação e carregue em «Confirmar»:',
    linkCta: 'Abrir a página de confirmação',
    codeIgnore: 'Se não pediu este código, ignore este email. Nada será alterado.',
    changedSubject: 'O email do seu cartão de membro foi alterado · {store}',
    changedPill: 'Email alterado',
    changedLead:
      'O email do seu cartão de membro em {store} foi alterado. Se não foi você, contacte o restaurante.',
  },
  en: {
    codeSubject: '{code} is your code · {store}',
    codePill: 'Membership card',
    codeLead: 'Enter this code on the restaurant page:',
    codeExpiry: 'Valid for 15 minutes. It can be used once.',
    linkLead: 'Or open the link and press “Confirm”:',
    linkCta: 'Open the confirmation page',
    codeIgnore: 'If you did not ask for this code, ignore this email. Nothing will change.',
    changedSubject: 'Your membership email was changed · {store}',
    changedPill: 'Email changed',
    changedLead:
      'The email of your membership card at {store} was changed. If this was not you, contact the restaurant.',
  },
  zh: {
    codeSubject: '{code} 是您的验证码 · {store}',
    codePill: '会员卡',
    codeLead: '请在餐厅页面输入这个验证码：',
    codeExpiry: '15 分钟内有效，只能使用一次。',
    linkLead: '或者打开下面的链接，再按「确认」：',
    linkCta: '打开确认页面',
    codeIgnore: '如果不是您本人申请，请忽略这封邮件，不会有任何改动。',
    changedSubject: '您的会员邮箱已更改 · {store}',
    changedPill: '邮箱已更改',
    changedLead: '您在 {store} 的会员邮箱已更改。如非本人操作，请联系门店。',
  },
} as const;

const PILL_STYLE = 'background-color:#faf3e3;color:#8a6416;border:1px solid #ecdcb5;';

function mail(
  locale: ReservationGuestLocale,
  store: MemberMailStore,
  parts: { subject: string; pill: string; bodyHtml: string; lines: string[] },
) {
  const contact = [store.address, store.phone].filter((part): part is string => Boolean(part));
  return {
    subject: parts.subject,
    text: [...parts.lines, '', store.name, ...contact, storeEmailPoweredLine(locale, store.name)].join('\n'),
    html: storeEmailHtml({
      locale,
      restaurantName: store.name,
      logoUrl: store.logoUrl,
      publicOrigin: store.publicOrigin,
      pill: parts.pill,
      pillStyle: PILL_STYLE,
      bodyHtml: parts.bodyHtml,
      footerHtml: contact.map(escapeHtml).join(' · '),
    }),
  };
}

const paragraph = (text: string, style = '') =>
  `<p style="margin:0 0 14px;font-size:14px;line-height:1.65;color:#4a453e;${style}">${escapeHtml(text)}</p>`;

/** Verification e-mail: the code, plus the confirm link when the store has a public address. */
export function buildMemberCodeEmail(params: {
  locale: ReservationGuestLocale;
  store: MemberMailStore;
  code: string;
  link: string | null;
}) {
  const t = COPY[params.locale];
  const { code, link, store } = params;
  return mail(params.locale, store, {
    subject: fillTemplate(t.codeSubject, { code, store: store.name }),
    pill: t.codePill,
    bodyHtml: [
      paragraph(t.codeLead),
      `<p style="margin:0 0 14px;text-align:center;font-family:monospace;font-size:30px;font-weight:bold;letter-spacing:${MEMBER_OTP_LENGTH}px;color:#1f1d1a;">${code}</p>`,
      paragraph(t.codeExpiry),
      link
        ? `${paragraph(t.linkLead)}<p style="margin:0 0 18px;text-align:center;"><a href="${escapeHtml(link)}" style="display:inline-block;padding:11px 20px;border-radius:10px;background-color:#1f3a5f;color:#ffffff;font-size:14px;font-weight:bold;text-decoration:none;">${escapeHtml(t.linkCta)}</a></p>`
        : '',
      paragraph(t.codeIgnore, 'color:#77716a;font-size:12px;'),
    ].join(''),
    lines: [t.codeLead, code, t.codeExpiry, ...(link ? ['', t.linkLead, link] : []), '', t.codeIgnore],
  });
}

/** Notice to the previous address: neither the new address nor any link. */
export function buildMemberEmailChangedNotice(params: { locale: ReservationGuestLocale; store: MemberMailStore }) {
  const t = COPY[params.locale];
  const lead = fillTemplate(t.changedLead, { store: params.store.name });
  return mail(params.locale, params.store, {
    subject: fillTemplate(t.changedSubject, { store: params.store.name }),
    pill: t.changedPill,
    bodyHtml: paragraph(lead),
    lines: [lead],
  });
}
