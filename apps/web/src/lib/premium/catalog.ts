import type { PremiumKey } from '@mesa/shared';

/** Nav item id → premium catalog key (sole mapping). */
export const NAV_PREMIUM_KEY = {
  valueAnalytics: 'value_analytics',
  abnormalOps: 'abnormal_ops',
  operationLogs: 'operation_logs',
  reservations: 'online_reservation',
  onlineTakeaway: 'online_takeaway',
} as const satisfies Record<string, PremiumKey>;
