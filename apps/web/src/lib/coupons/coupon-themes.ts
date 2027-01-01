import type { CouponCampaignDraft } from '@/lib/coupons/coupon-rules';

/**
 * Theme templates shipped with the program (on-prem stores have no Ops database). `days` = MM-DD
 * start/end; moving feasts have none and the store fills in the dates.
 */
type CouponTheme = {
  key: string;
  name: { pt: string; en: string; zh: string };
  days: [string, string] | null;
};

export const COUPON_THEMES: readonly CouponTheme[] = [
  { key: 'new_year', name: { pt: 'Ano Novo', en: 'New Year', zh: '新年' }, days: ['01-01', '01-06'] },
  { key: 'valentines', name: { pt: 'Dia dos Namorados', en: "Valentine's Day", zh: '情人节' }, days: ['02-10', '02-14'] },
  { key: 'fathers_day', name: { pt: 'Dia do Pai', en: "Father's Day", zh: '父亲节' }, days: ['03-15', '03-19'] },
  { key: 'easter', name: { pt: 'Páscoa', en: 'Easter', zh: '复活节' }, days: null },
  { key: 'mothers_day', name: { pt: 'Dia da Mãe', en: "Mother's Day", zh: '母亲节' }, days: null },
  { key: 'santos_populares', name: { pt: 'Santos Populares', en: 'Popular Saints', zh: '圣安东尼节' }, days: ['06-10', '06-29'] },
  { key: 'christmas', name: { pt: 'Natal', en: 'Christmas', zh: '圣诞节' }, days: ['12-15', '12-25'] },
];

/** A new campaign from a template: this year's dates, or next year's once they have passed. */
export function campaignFromTheme(theme: CouponTheme, today: string): CouponCampaignDraft {
  const year = Number(today.slice(0, 4));
  const startYear = theme.days && `${year}-${theme.days[1]}` < today ? year + 1 : year;
  return {
    name: theme.name,
    starts_on: theme.days ? `${startYear}-${theme.days[0]}` : null,
    ends_on: theme.days ? `${startYear}-${theme.days[1]}` : null,
    reward_type: 'cash',
    amount: 5,
    reward_payload: {},
    valid_days: 30,
  };
}
