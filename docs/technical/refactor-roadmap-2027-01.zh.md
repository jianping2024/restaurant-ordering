# 代码重构进度与遗留问题交接（2027-01）

> 用于新会话接续；所有结论均基于本轮实际代码检查、单测与本地 Docker（`.env.local.dev` → `127.0.0.1:54321`）实测。

## 1. 已合入本地 `main` 的重构与修复（未 `push`）

| 阶段 | 提交 | 内容与结果 |
|---|---|---|
| Phase 1 | `2267f413` | 拆分 6 语言大字典：`messages.ts` 5,317 → 2,476 行，`messages-es/fr/de.ts` 各 ~1,528 → 970 行；新增 5 个域文件（`menu-manager` / `checkout` / `buffet-admin` / `print-assistant` / `feature-settings`）。6 语言 `getMessages()` 与旧版 `assert.deepStrictEqual` 全一致。 |
| Phase 2a | `6e4e16d1` | `MenuOrderingController.tsx` 与 `SushiMenuPage.tsx` 共用 `resolveGuestOrderGate`（`customer-menu-order-gate.ts`）与 `handleMenuOrderSubmitFailure`（`menu-order-submit.ts`）；修 `orderUpdatedAt: undefined` 键问题；+14 条全分支单测。 |
| Phase 2b | `bc9ea8eb` | 新增 `use-customer-dish-detail-draft.ts`，收拢 6 组详情草稿状态与 `executeConfiguredDetailAdd`（保留寿司 `canCommitCart` 免费菜配额守卫与 `ensureDetailCartLine`）；两页累计净删 202 行；+8 条单测。 |
| 修复 1 | `bfa64f0e` | 新增 `applyCartItemQty(prev, item, nextQty, lineId?)`；详情弹窗 `+`/`-` 传 `detailCartEntry?.lineId` 原地改份数，不再拆出第 2 行无备注。 |
| 修复 2 | `6a77379c` | 新增 `findPlainCartLine(cart, menuItemId)`；列表页角标与 `+`/`-`（含寿司免费/付费菜）只操作空配置行，完整保留“同菜不同备注拆行”原始需求。本地 Docker 真实带规格+必选加料菜品验证通过。 |
| Phase 4a | `9d9a749a` | `OpsUpgradesDashboard.tsx` 1,458 → 1,227 行；抽出 `fleet-upgrade-format.ts`（+4 条单测）和 `FleetUpgradeTableCells.tsx`。 |
| Phase 4b | `48fdaacd` | `ChainBossClient.tsx` 2,161 → 1,632 行；抽出 `chain-boss-format.ts`（+5 条单测）和 `ChainBossControls.tsx`；`ChainBossDemoClient.tsx` 去重并统一为 `fr-FR` 欧式千分位分组。 |
| 铁律 | `6208e159` | 在 `docs/agent-sole-index.zh.md` 写入 **「真机页面点击测试铁律（Will）」**：真机登录 + 完整页面 + 非空数据逐项核对（DB/API → UI）。 |
| Phase 3b | `2cb3e12f` | `dashboard-menu-server.ts` 1,745 → 717 行；拆出 `shared.ts` / `media.ts` / `categories.ts` / `print-stations.ts` / `recommended.ts`（无转发包装层，6 个调用方直连）。4 个 API 全套增改删闭环 + 真机 191 道菜完整后台页 6 个 tab 验证通过。 |
| Phase 3a（切片 1） | `b26a031f` | `MenuManager.tsx` 2,975 → 2,079 行；抽出 `MenuItemEditorModal.tsx`（1,108 行）。 |
| Phase 3a（终态收口） | `456974f9` | `MenuManager.tsx` → 1,778 行（累计净减 1,197 行）；`MenuItemEditorModal.tsx` 1,108 → 524 行（Props 39 → 22 个纯业务数据/回调，收回全部 5 个弹窗 UI 状态 + 表单/提交状态 + `useLanguage()`）；拆出 `menu-item-editor/`（纯模块 `menu-item-editor-form.ts` + 6 条单测全过 + 4 个 tab 子组件）；`isValidBuffetPriceDraft` 迁入纯模块消除反向依赖；升级 `<form noValidate>` + `onBlur` 即时行内报错 + `onChange` 实时重验 + 从上到下逐项聚焦（含限量/超额双向配对报错）。本地 Docker 191 道菜全字段新建/编辑/传图/删图/跳转链接/UI+DB 双核对全过，0 残留。 |
| Phase 6（切片 1） | `ff189ed9` | `ReservationsInbox.tsx` 927 → 336 行（净减 591 行）；拆出 `ReservationsOnlineBar.tsx`（103 行，1 prop）、`ReservationInboxCard.tsx`（463 行，5 props，共用 `ReservationPrinterIcon`）、纯 TS 模块 `src/lib/reservations/reservation-inbox.ts`（123 行 + 4 条新单测，预订域 43/43 单测全过）。本地 Docker 真页全流程（5 个筛选芯片、在线开关往返、视图切换、打印日期、新建预订、商家备注保存/刷新回显、重开置顶/确认/拒绝、DB 核对）全过，0 残留。 |
| 门禁卡尺 | `123e6760` | 在 `scripts/agent-gates/check-ui-components.mjs` 新增 `no-oversized-component` 棘轮规则：新 `.tsx` 组件上限 `400` 行 / `6` 个 `useState`；老胖文件宽限净增 `≤ +20` 行且 `useState` 只降不升（`9/9` 正反例实测全过）。 |

## 2. 本轮实测仍留下的已知盲区（待补验）

- **Phase 4a `OpsUpgradesDashboard`**：本轮仅跑了单测、`@mesa/ops` lint/typecheck 及 `/ops/login` 200 / `/ops/upgrades` 307；**未**登录 Ops 控制台做非空升级列表点击实测。
- **Phase 4b `/chain`**：已完成真机登录并点测了 `刷新数据`、`StoreScopeDropdown`、`DateRangePopover`、`SegmentedGroup` 和明细 tab，但当时本地两家店均为 `€0 / 0 桌`（仅 1 条异常记录 `€47,80`）；**未**验证有非空多门店营业额、趋势图、占比 %、分页及账单详情侧栏的正式 `/chain` 数据。
- **Phase 3b 图片/短视频上传**：`apps/web/src/app/api/restaurants/[slug]/menu/items/[id]/image/route.ts` 的**静态图片上传与删除**已在 Phase 3a 切片 1 实测通过（`POST .../image` `200`、`.jpg` + `-list.webp` 生成与清空）；**短视频上传/编码**仍未在浏览器里实测。
- **Phase 3a 尾项**：`MenuItemEditorModal` 已收口到位（`456974f9`），全字段新增/编辑/校验/静态图/「管理口味分组」跳转均已 DB+UI 双核对通过；未覆盖：短视频上传/编码、列表拖拽排序、宽屏左右双栏（内嵌浏览器物理宽度锁定 `609px`）；「管理口味分组」切 tab 后 URL query 仍保留 `?tab=items`（既有 `switchTab` 行为）。
- **生产构建**：按仓库日常规范未跑 `npm run build -w @mesa/web` / `@mesa/ops`，发版或打包前须补跑。

## 3. 本轮发现但未顺手改动的既有问题 / 观察

- **既有 lint 警告（4 条，均在结账域，留待 Phase 5 一并清理）**：
  - `apps/web/src/components/dashboard/checkout/CheckoutRequestDetailHost.tsx:257`（缺 `billT.evenSplitLocked` 依赖）
  - `apps/web/src/lib/use-by-item-split-state.ts:95, 99, 222`（`useMemo` 依赖警告）
- **既有单测失败（2 条，均在本次拆分前已存在）**：
  - `apps/web/src/lib/dashboard-menu.test.ts`：`parseMenuItemBody` 期待旧形状不含 `blocked_availability: null`
  - `apps/web/src/lib/menu-item-order.test.ts`：引用已被移除的 `applyOrderedMenuItemSortOrders`
- **无害 UI 观察**：
  - 390px 窄屏展开菜卡 `− 1 +` 胶囊时，`−` 按钮会短暂遮住价格 `€4.50`（点击正常）。
  - `/preview/chain-boss` 关闭态右侧 `[role="dialog"]` 留在 DOM 且未加 `invisible`，窗口跨 `768px` 宽度时会短暂动画滑过。
  - `/dashboard/r/[slug]/menu?tab=items` 列表页绿色上下架开关的白色圆点略偏出胶囊右边界（弹窗内开关对齐正常）。
  - `/dashboard/r/[slug]/menu?tab=items` 普通 `page.reload()` 偶发读到旧缓存，带 `?uatcheck=...` 参数可立即读到最新 SSR。
- **环境陷阱（重要）**：
  - `.env.local` 指向远端 **`spgnhkaqtsbytvletpdm.supabase.co`**，**不是**本地 Docker。
  - 本地 Docker 配置文件是 **`.env.local.dev`（`http://127.0.0.1:54321`）**；以后跑本地测试数据脚本或另起 `:3002` 实例时，必须显式加载 `.env.local.dev` 并先断言 `hostname === '127.0.0.1'`。
  - （本轮曾误用 `.env.local` 临时写入 2 个 `menu_choice_groups` + 4 个选项并绑定 2 道菜，发现后已立即还原 `choice_bindings: []` 并删除全部临时行，核验 0 残留。）
- **远端上线提醒**：
  - 本地 `main` 领先 `origin/main` 33 个提交，除了本轮重构/修复外还包含**会员体系 Phase 1 / 2 / 3a（顾客档案、会员卡、发券、核销）**；推上线前须重点核对那批功能的数据库迁移与联调，而不是只看本轮重构。

## 4. 后续待重构清单（按风险与建议顺序）

1. **Phase 3a（弹窗已终态收口，按需继续列表/分类）**：[MenuManager.tsx](file:///Users/chenjianping/Documents/restaurant-ordering/apps/web/src/components/dashboard/MenuManager.tsx) 已由 2,975 → 1,778 行；菜品弹窗已完成终态收口（`456974f9`）。如需继续瘦身，再考虑分类面板/列表区块（**开工前先给出终态方案并等 Will 确认**）。
2. **Phase 5（最敏感，绝不动核心算钱公式）**：
   - [CheckoutRequestDetailHost.tsx](file:///Users/chenjianping/Documents/restaurant-ordering/apps/web/src/components/dashboard/checkout/CheckoutRequestDetailHost.tsx)（1,436 行、24 `useState`、18 `useCallback`）
   - [WaiterTableDetail.tsx](file:///Users/chenjianping/Documents/restaurant-ordering/apps/web/src/components/waiter/WaiterTableDetail.tsx)（1,610 行、19 `useState`、8 `useEffect`）
   - [StaffByItemSplitWorkbench.tsx](file:///Users/chenjianping/Documents/restaurant-ordering/apps/web/src/components/dashboard/checkout/StaffByItemSplitWorkbench.tsx)（1,213 行、6 `useState`、5 `useEffect`）
   - `bill-split-by-item.ts`（1,031 行，纯函数、39 导出 / 78 引用、高测试覆盖 — **不建议硬拆**）
   - 必须跑 `npm run test:checkout-parity` + 本地 Docker 真机结账回归。
3. **Phase 6（防长胖收口）**：
   - [OnlineTakeawayGuestPage.tsx](file:///Users/chenjianping/Documents/restaurant-ordering/apps/web/src/components/online-takeaway/OnlineTakeawayGuestPage.tsx)（1,120 行、24 `useState`、8 `useEffect`、0 个域单测 — 拆前须先补纯函数单测）
   - `ReservationsInbox.tsx`（已完成，见 `ff189ed9`）
   - `features/route.ts`（469 行，结构干净 — **不建议硬拆**）
4. **i18n 尾项（按需）**：
   - `orderHistory`、`abnormalOps` 目前仍留在 `messages.ts`（兼容 `scripts/phase4-table-session-close-ui.mjs`、`scripts/phase5-abnormal-operations-ui.mjs`），迁移前须同步更新这两个脚本。

## 5. 新会话接续提醒

- 严格遵守 [agent-sole-index.zh.md](../agent-sole-index.zh.md) → `### 真机页面点击测试铁律（Will）`。
- 改任意“疑似 bug”前，先查 `docs/`、`agent-sole-index.zh.md`、`git log` 确认原始需求。
- 端口隔离：`:3000` 只留给 `main`，开发/UAT 用 `:3002` + `MESA_NEXT_DIST_DIR=.next-uat` + `.env.local.dev`。
