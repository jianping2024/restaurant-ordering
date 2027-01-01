import { fillTemplate } from '@/lib/i18n/fill-template';
import { resolveMenuImageDisplayUrl } from '@/lib/menu-image';
import type { ReservationGuestLocale } from '@/lib/reservations/reservation-rules';

const POWERED: Record<ReservationGuestLocale, string> = {
  pt: 'Enviado por OULIN (hello@oulin.eu) em nome de {store}.',
  en: 'Sent via OULIN (hello@oulin.eu) on behalf of {store}.',
  zh: '本邮件由 OULIN（hello@oulin.eu）受 {store} 委托发送。',
};

export function storeEmailPoweredLine(locale: ReservationGuestLocale, restaurantName: string): string {
  return fillTemplate(POWERED[locale], { store: restaurantName });
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Email clients cannot load relative `/storage/v1/...` paths or `http://localhost`.
 * Resolves to a public `https://` URL when possible, else `null` (monogram fallback).
 */
export function resolvePublicEmailLogoUrl(
  logoUrl: string | null | undefined,
  publicOrigin: string | null | undefined,
): string | null {
  const display = resolveMenuImageDisplayUrl(logoUrl);
  if (!display || display.startsWith('//') || display.includes('\\')) return null;
  try {
    const url = display.startsWith('/') && publicOrigin
      ? new URL(display, publicOrigin)
      : new URL(display);
    const host = url.hostname;
    if (url.protocol !== 'https:' || url.username || url.password ||
        !host.includes('.') || host.endsWith('.localhost') || host.endsWith('.local') ||
        /^\d+\.\d+\.\d+\.\d+$/.test(host)) return null;
    return url.href;
  } catch {
    return null;
  }
}

/** Sole HTML frame for e-mails a store sends to its guests: logo, name, status pill, body, footer. */
export function storeEmailHtml(params: {
  locale: ReservationGuestLocale;
  restaurantName: string;
  logoUrl?: string | null;
  publicOrigin?: string | null;
  pill: string;
  pillStyle: string;
  /** Already escaped HTML. */
  bodyHtml: string;
  footerHtml: string;
}): string {
  const resolvedLogo = resolvePublicEmailLogoUrl(params.logoUrl, params.publicOrigin);
  const initial = escapeHtml((params.restaurantName.trim().charAt(0) || 'O').toUpperCase());
  const logoHtml = resolvedLogo
    ? `<img src="${escapeHtml(resolvedLogo)}" width="64" height="64" alt="${escapeHtml(params.restaurantName)}" style="display:block;width:64px;height:64px;border-radius:14px;object-fit:cover;border:1px solid #e6e1d8;margin:0 auto 12px;" />`
    : `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 12px;"><tr><td width="64" height="64" align="center" valign="middle" style="width:64px;height:64px;border-radius:14px;background-color:#faf7f0;border:1px solid #e6e1d8;font-family:Georgia,serif;font-size:26px;font-weight:bold;color:#b8862b;">${initial}</td></tr></table>`;

  return `<!DOCTYPE html>
<html lang="${params.locale}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#f6f4ef;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Segoe UI',Roboto,sans-serif;color:#1f1d1a;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f6f4ef;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e6e1d8;border-radius:16px;overflow:hidden;">
        <tr><td height="4" style="background-color:#b8862b;font-size:0;line-height:0;">&nbsp;</td></tr>
        <tr><td align="center" style="padding:26px 24px 18px;border-bottom:1px solid #f0ece3;">
          ${logoHtml}
          <div style="font-size:19px;font-weight:bold;color:#1f1d1a;">${escapeHtml(params.restaurantName)}</div>
          <div style="display:inline-block;margin-top:12px;padding:5px 14px;border-radius:999px;font-size:12px;font-weight:bold;${params.pillStyle}">${escapeHtml(params.pill)}</div>
        </td></tr>
        <tr><td style="padding:24px;">
          ${params.bodyHtml}
          <div style="margin-top:18px;padding-top:16px;border-top:1px solid #f0ece3;font-size:12px;line-height:1.7;color:#77716a;text-align:center;">
            ${params.footerHtml}
          </div>
        </td></tr>
        <tr><td align="center" style="padding:14px 24px 20px;background-color:#faf8f4;border-top:1px solid #f0ece3;font-size:11px;color:#8d867d;">
          ${escapeHtml(storeEmailPoweredLine(params.locale, params.restaurantName))}
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}
