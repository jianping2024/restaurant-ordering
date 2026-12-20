import type { PremiumKey } from '@mesa/shared';

/** Sole Ops label per Pro add-on (Pro settings price table + restaurant Pro panel). */
export const PREMIUM_LABELS: Record<PremiumKey, string> = {
  value_analytics: '增值分析',
  abnormal_ops: '异常操作',
  operation_logs: '操作记录',
  menu_dish_video: '菜品动图',
  menu_dish_list_video: '点餐列表动图',
  online_reservation: '在线订座',
  online_takeaway: '线上外卖',
};
