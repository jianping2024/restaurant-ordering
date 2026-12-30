/**
 * Sole source of truth for client-visible web/ops release notes.
 *
 * Versions match `getWebAppBuildInfo().version` (`MESA_WEB_VERSION` on-prem/central tag
 * or Vercel short SHA). Keep entries newest-first in plain Chinese.
 * Safe for client + Edge — no server imports.
 */

export type ReleaseNoteEntry = {
  /** Exact build/tag version string matching `getWebAppBuildInfo().version`. */
  version: string;
  /** Release date in `YYYY-MM-DD`. */
  date: string;
  /** Short Chinese summary title for this release. */
  title: string;
  /** Chinese bullet points describing user-visible changes. */
  items: readonly string[];
};

export const RELEASE_NOTES_COPY = {
  triggerFallback: '更新记录',
  modalTitle: '版本与更新记录',
  currentBadge: '当前版本',
  currentVersionLabel: '当前运行版本',
  unlistedVersionHint: '当前运行版本暂未录入更新说明，下方展示历史版本记录。',
  empty: '暂无更新记录。',
} as const;

export const RELEASE_NOTES: readonly ReleaseNoteEntry[] = [
  {
    version: 'mesa-web-v2026.12.30-han23',
    date: '2026-12-30',
    title: '菜品编辑、手动订座与后台界面统一',
    items: [
      '菜品编辑弹窗重做为双栏分页签样式，优化封面卡片、高度锁定、素食开关与手机端操作体验。',
      '菜品档口打印设置由三连框简化为开关行。',
      '支持员工手动创建订座，并精简订座收件箱头部布局。',
      '统一声音提醒开关，并对齐设置页与员工收件箱内容列宽。',
    ],
  },
  {
    version: 'mesa-web-v2026.12.30-han22',
    date: '2026-12-30',
    title: '订座分桌时间轴与线上外卖解绑',
    items: [
      '新增订座分桌与时间轴视图，仅允许已确认订座入座，并优化首尾刻度对齐。',
      '支持订座单张与批量浏览器打印。',
      '线上外卖订单解绑物理外卖桌，改为每日独立序号与独立结账流程。',
      '统一小数价格输入框，线上外卖打包费支持两位小数。',
    ],
  },
  {
    version: 'mesa-web-v2026.12.29-han21',
    date: '2026-12-29',
    title: '发票 PDF 累计金额与外卖同步优化',
    items: [
      '发票 PDF 携带累计金额，并打印代理返回的强制说明文本。',
      '线上外卖订单关联桌台会话并自动同步关台状态。',
      '统一线上外卖订单页组件并补充同步回归脚本与 UI 组件规范检查。',
    ],
  },
];

/** Exact trimmed match between a release note entry and the running build version. */
export function isCurrentRelease(entryVersion: string, currentVersion: string): boolean {
  const normalizedCurrent = currentVersion.trim();
  if (!normalizedCurrent) return false;
  return entryVersion.trim() === normalizedCurrent;
}

/** Label shown on the clickable footer button in tenant web and Ops. */
export function formatReleaseTriggerLabel(version: string, appLabel = 'Mesa Web'): string {
  const trimmed = version.trim();
  return trimmed ? `${appLabel} ${trimmed}` : RELEASE_NOTES_COPY.triggerFallback;
}
