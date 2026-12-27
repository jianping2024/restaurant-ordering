import type { SupabaseClient } from '@supabase/supabase-js';
import { insertPlatformAdminAudit } from '@mesa/shared';

export type AuditInsert = {
  actorUserId: string;
  action: string;
  targetType: string;
  targetId: string;
  restaurantId?: string | null;
  metadata?: Record<string, unknown>;
};

export const PLATFORM_AUDIT_ACTION_LABELS: Record<string, string> = {
  'restaurant.create': '创建餐厅',
  'owner.reset_password': '重置店主密码',
  'ops.login': '运营登录',
  'ops.bootstrap_admin': 'Bootstrap 首个运营账号',
  'device.revoke': '吊销打印设备',
  'device.support_token.issue': '签发打印排障令牌',
  'device.support_token.consume': '使用打印排障令牌',
  'pairing.revoke': '吊销配对码',
  'restaurant.suspend': '暂停餐厅',
  'restaurant.resume': '恢复餐厅',
  'restaurant.update': '更新餐厅信息',
  'restaurant.delete': '删除餐厅',
  'license.set_valid_until': '设置授权截止日',
  'license.extend': '续期授权',
  'license.set_offline_grace_days': '设置离线宽限天数',
  'restaurant.pro_set_valid_until': '设置 Pro 截止日',
  'restaurant.pro_extend': '续期 Pro',
  'restaurant.pro_grants_set': '设置本店 Pro 功能包',
  'settings.pro_prices_updated': '更新 Pro 功能定价',
  'settings.subscription_prices_updated': '更新订阅定价（基础+Pro）',
  'platform_admin.create': '创建运营账号',
  'platform_admin.disable': '停用运营账号',
  'platform_admin.enable': '启用运营账号',
  'platform_admin.role_change': '变更运营角色',
  'staff.disable': '停用员工账号',
  'staff.enable': '启用员工账号',
  'staff.link': '关联员工账号到本店',
  'staff.unlink': '解除员工账号本店关联',
  'fleet_upgrade.upgrade': '下发店机升级',
  'fleet_upgrade.rollback': '下发店机回滚',
  'fleet_upgrade.promote': '店机任务改为立即升级',
  'fleet_upgrade.cancel': '取消店机任务',
  'fleet_upgrade.release_hold': '恢复店机升级',
  'fleet_release.register': '登记店机签名版本',
  'fleet_rollout.create': '创建店机分批发布',
  'fleet_rollout.pause': '暂停店机分批发布',
  'fleet_rollout.resume': '继续店机分批发布',
  'fleet_rollout.abort': '中止店机分批发布',
};

export function platformAuditActionLabel(action: string): string {
  return PLATFORM_AUDIT_ACTION_LABELS[action] || action;
}

export async function writePlatformAudit(
  admin: SupabaseClient,
  entry: AuditInsert,
): Promise<void> {
  await insertPlatformAdminAudit(admin, entry);
}
