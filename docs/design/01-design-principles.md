# 设计原则

> **状态**：阶段 4 已填充（2026-06-30）  
> **读者**：设计、前端开发、AI 代理

## 用途

UI 修改的设计依据。禁止凭感觉或临时截图改页面；改前先对照本文与 [`02-layout-patterns.md`](./02-layout-patterns.md)。

---

## 1. 餐馆员工操作优先

现场员工在嘈杂、忙碌环境中使用，**完成一单比好看更重要**。

| 做法 | 反例 |
|------|------|
| 结账台先展示「待收金额」与「收款 €X」按钮 | 把消费明细铺满首屏 |
| 服务员看板用颜色区分待结账 / 用餐 / 空闲 | 仅靠小图标区分状态 |
| 桌号 `display_name` 用大号标题（结账详情 `text-3xl`） | 展示 table UUID |
| 操作失败用 Toast + 可理解文案 | 仅 console.error |

**默认用户**：前台收银员、服务员、后厨 — 不是设计师或开发者。

---

## 2. 移动端优先

主路径在手机完成：

- 顾客扫码点餐 `MenuPage`
- 顾客账单分单 `BillPage`
- 服务员看板 `WaiterDisplay`、桌台详情
- 结账台手机端全屏详情 + 返回列表

Dashboard 在 `lg` 以下有**顶部汉堡栏 + 固定侧栏抽屉**；内容区 `pt-20` 避让顶栏。

**断点约定**（Tailwind 默认）：

| 断点 | 典型用途 |
|------|----------|
| 默认 | 单列、抽屉、全屏详情 |
| `sm:` | 略增内边距、按钮横排 |
| `lg:` | Dashboard 侧栏常驻、结账主从分栏 |

---

## 3. 高频操作明显

主 CTA 唯一使用 **`Button variant="gold"`**（强浮雕 + 按下内凹；触控档 `size="action"` = 52px）。次要 `outline` / `soft` / `ghost` 等用同一文件里的**轻**浮雕（`buttonPressReliefSoftClass`）；chip / 图标钮用**紧凑**浮雕（`buttonPressReliefCompactClass`）。

| 场景 | 主操作样式 |
|------|------------|
| 提交订单 | 购物车抽屉底部 gold 全宽按钮 |
| 确认收款 | `Button gold` + `action`「收款」，金额旁置 |
| 确认开台 | 服务员桌台 gold 主按钮 |
| 次要操作 | `outline` / `soft`（轻浮雕按下，勿手写 shadow） |

**字号**：结账行动金额（队列待收 / 本票应收 / 待收人旁 / 收款弹窗）唯一 `CHECKOUT_ACTION_AMOUNT_CLASS`（`text-lg` + `font-semibold` + `text-brand-gold`）；摘要条中「待收」用 `font-semibold text-brand-gold`（随条字号）。

---

## 4. 危险操作二次确认

禁止使用 `window.confirm`。统一用应用内对话框：

| 场景 | 组件 |
|------|------|
| 通用确认（关台、恢复点餐等） | `ConfirmModal`（可选 `variant="danger"`） |
| 须选原因 + 可选详情 | `ReasonConfirmDialog` |
| 后厨退菜（须选原因 + 可选详情） | `VoidItemReasonDialog`（封装 `ReasonConfirmDialog`） |
| 简单提示 | `PromptModal`（少用） |

危险动作用 **`danger`** 或 **`close`**（关台玫瑰色边框）变体，须明确后果文案。

---

## 5. 页面结构保持一致

### Shell 模式

| 区域 | Dashboard | 服务员/后厨 | 顾客 |
|------|-----------|-------------|------|
| 导航 | 顶栏 `DashboardTopBar` | `StaffPersonalTopBar`（品牌/店名/角色 + 设置） | 页内顶栏 + 语言切换 |
| 背景 | `bg-brand-bg` | 同左 | 同左 |
| 内容卡片 | `bg-brand-card border border-brand-border rounded-xl` | 看板卡片分状态色 | `MenuItemCard` 网格 |

### 标题层级

- 页面主标题：`font-heading`（= body 栈）+ `text-brand-gold` 或 `text-brand-text`
- 桌号/金额：大号数字；金额类名 `.mesa-money`（同 body + `tabular-nums`）；看板 KPI 件数/% 用 `DASHBOARD_METRIC_TYPE.figure`（body + `tabular-nums`），禁止数值挂 `font-heading`
- 辅助说明：`text-brand-text-muted` + `text-[13px]` 或 `text-sm`

### 三语

所有面向用户的文案走 `getMessages(lang)` 或模块 messages（如 `MENU_PAGE_MESSAGES`），**禁止硬编码单语**（Demo/开发注释除外）。

---

## 6. 不为了视觉效果牺牲效率

| 原则 | Farvoo 实践 |
|------|-----------|
| 减少层级 | 结账菜品列表**默认折叠** |
| 一屏一事 | 手机结账：列表 OR 详情，不同时挤在一起 |
| 不炫动画 | 仅 `transition-colors`、`Modal` 淡入；禁止长动画阻塞操作 |
| 表格克制 | 经营分析、订单历史可用表；服务员/顾客路径用卡片 |
| 复用组件 | 新按钮用 `Button`；新弹窗用 `Modal` 壳 |

---

## 视觉令牌（须复用）

定义于 `apps/web/src/app/globals.css` + `tailwind.config.ts`：

| 令牌 | 用途 |
|------|------|
| `brand-bg` | 页面背景（米纸） |
| `brand-card` | 卡片、抽屉、Modal 底 |
| `brand-border` | 分割线、边框 |
| `brand-ink` | **品牌主色**（靛青 azulejo）：主 CTA、选中态、页面标题、导航强调、**顶栏 FARVOO 字标** |
| `brand-gold` | **点缀**：金额、细线、营销/登录页字标（落地页 `ProductLogo` 默认 tone） |
| `brand-text` | **正文主色**（菜品名、金额、桌号、时长必须用此色，禁止淡灰） |
| `brand-text-muted` | 次要说明、标签、**顶栏未选中导航与餐厅名**（ink-soft；与 `brand-ink` 选中态/字标拉开对比；菜品名/金额仍用 `brand-text`）。**不是**输入框空字段提示色 |
| `brand-placeholder` | **唯一**输入框/文本域空字段提示色（`::placeholder`）；暗/亮各自弱于 `brand-text`。产品写法唯一：`FORM_CONTROL_PLACEHOLDER_CLASS`（`placeholder:text-brand-placeholder`）；react-select 等非 Tailwind 面用同一 CSS 变量 `--color-brand-placeholder` |
| `brand-on-ink` | 靛青实心底上的文字 |
| `font-heading` / `font-body` / `.mesa-money` / `.mesa-status-vertical` | **唯一产品正文字体** = `--font-jost`（`layout.tsx` 的 `next/font/local`，仓库内 OFL Jost 可变字重）+ `--font-cjk-sans`（系统无衬线）。禁止再用 `next/font/google` 拉 Jost（CI/`next build` 不得依赖 Google）。`font-heading` 与 `font-body` 同栈；**欧元价码**仍走 `.mesa-money` 类名（同 body + `tabular-nums`），禁止再挂 Cormorant / 独立 money `@font-face`；看板 KPI 数值唯一写法为 `DASHBOARD_METRIC_TYPE`（`money` / `figure`）；竖排状态 `.mesa-status-vertical` 同 body。禁止在 `globals.css` 用字面量 `@font-face` 再写一份 Latin 字体。 |

**可选 chip 选中态（唯一）**：`mesaSelectionChipStrongClass` / `mesaSelectionChipSoftClass` + `mesaSelectionChipShellClass`（`lib/mesa-selection-chip.ts`）。**强** = 换整页/整块内容（一级分类、列表筛选、分单模式）；**软** = 同组勾选项（备注芯片、过敏源、二级分类、周几）。禁止业务页再手写一套 `bg-brand-gold/20` 无金边当选中。对照图：`docs/design/mesa-chip-selected-strong-vs-soft.png`。

参照稿（楼面视觉唯一真理）：`docs/design/farvoo-floor-board-mockup.html`。产品只保留骨架（顶栏壳、Provider/Realtime、sticky lane、弹层与路由）；KPI / 搜索 / 桌卡内外视觉与该 HTML 一一对应。

### 楼面文字角色（服务员看板 / 桌台详情）

**桌台详情**以已点菜品为锚；角色类在 `waiterFloorType`（`waiter-table-detail-ui.tsx`），禁止业务页再写零散 `text-[13px]` 扛套餐名或主操作。

| 角色 | 字号 | 用途 |
|------|------|------|
| 页面标题 | `font-heading` + `text-2xl`/`3xl` | 桌台详情标题 |
| 列表/区块正文 | `text-lg font-semibold text-brand-text` | **已点菜名**、**Buffet 套餐名**（同级） |
| 控件 | `Button size="action"`（`min-h-[52px]` / `text-base`） | 确认开台、继续点餐、转台、结账收款等；Modal 取消/确认脚钮走唯一 `ModalConfirmActions` |
| 价格/人数 | `text-[15px] font-medium text-brand-text` | 成人/儿童价、人数标签（非灰） |
| 次要说明 | `text-sm` + muted | 仅加载中等非关键文案 |

**服务员看板**角色类在 `waiterBoardType` / `WAITER_BOARD_LANE_CHROME`（`waiter-board-card-theme.ts`）。楼面 lane 与「同行组」入口 **同一 chrome**（普通 tab，无下拉）；选中为实心 `bg-brand-ink` + `text-brand-on-ink`（`WAITER_BOARD_SELECTED_EMPHASIS`，无 ring 双线）。lane meta 唯一写法 `formatWaiterBoardLaneCountLabel`：`{n} 桌`，有用餐人数时再加 ` · A… C…`（与用餐中 KPI 同源；无权限或全 0 不写 A/C）。点「同行组」→ 看板主区整页列表（`WaiterBoardPartyListPage`，「创建」仅在列表顶）；点行 → 既有组详情；详情左上 `‹ 同行组` 回列表。桌卡壳为 `mesa-scroll-frame` + `is-dining` / `is-pending` / `is-free`（双线裱边）。桌卡展示唯一形状为 `WaiterBoardCardViewModel`（`metaChips` + 竖排 `statusLabel` + 唯一金边 `titleBadge`：`{ relation, tokens }` 单 pill 内竖排大人→小孩 token，勿再拼 `A3-C2` 横串）；KPI 为 `mesa-stat` + **唯一底色修饰** `WAITER_BOARD_KPI_SURFACE_CLASS`（`is-dining` / `is-pending` / `is-free` 与桌卡共用 CSS 实心底；`all` = `is-all` 品牌中性；选中只加粗金线，不用 ink 实心）。新建同行组 `sort_order` **append**（列表按 ASC；条上仅一个合计入口）。

| 角色 | 用途 |
|------|------|
| `pageTitle` | 看板页标题（`text-brand-ink`） |
| `kpiCount` / `kpiLabel` / `kpiHeadcountWing` / `kpiCountRowWithWings` + `WAITER_BOARD_KPI_SURFACE_CLASS` | 顶部 KPI（标签上、**居中大号**桌数下、色线；格底与桌卡同态；`kpiCount` = `text-4xl font-bold` + `text-center`；**仅「用餐中」且角色有 `dashboard.waiter_board.dining_headcount.view`** 时用 `kpiCountRowWithWings`：内容宽 A\|桌数\|C + **同一** `gap-x-1.5`（空挡相对桌数左右相等；禁止等宽翼槽——短 `C4` 会显得比 `A999` 离桌数更远）；翼面 = `text-[15px] font-medium text-brand-text`；没有该权限或其它 KPI 无翼，只显示桌数） |
| 桌卡 / 桌台详情金额 | sole 权限 `dashboard.waiter_board.table_detail_amounts.view` → `canViewTableDetailAmounts`：无权限则桌卡与详情不展示 €（开台自助餐价、结账页不受此 key） |
| `laneLabel` / `laneMeta` | 楼面 lane 与同行组合计 tab：窄屏竖排满宽按钮（组名过长截断），`sm+` 横滑 chip（组名不截断）；sole 条 `WAITER_BOARD_LANE_TABLIST_CLASS` = `.mesa-board-lane-tablist`（勿再用 `mesa-chip-scroll` 画楼面 lane）；楼面簇 `WAITER_BOARD_LANE_FLOOR_TABLIST_CLASS`；同行组入口仍紧跟最后一桌组。外壳 `WAITER_BOARD_LANE_STICKY_SHELL`（`sticky` + `waiterStaffStickyChrome.belowStaffTopBar`；窄屏 `max-h` + 壳内竖滚，`sm+` 不限高；条↔卡唯一间距 `WAITER_BOARD_LANE_TO_CARD_CLEARANCE`）+ 唯一尾随 `WAITER_BOARD_LANE_STICKY_SCROLL_CLEARANCE`（窄屏对齐 sticky 高，`sm+` `pb-24`） |
| `cardTitle` / `cardOpener` / `cardOpenerSlot` / `cardBadge` / `cardMeta` / `cardAmount` / `cardAmountSlot` / `cardCta` / `cardStatusSlot` / `cardStatus` / `cardRailBelow*` | 桌卡唯一排版面：桌号（display，body 面 `text-4xl`，≥2× 旧 `text-lg`）、金边角标（status rail `statusBadge`：`{ relation, tokens }`）、元信息行（`cardMeta` 固定一行 `h-4` + `flex-nowrap`，座位±用时）、**开桌人仅在横线下方**（`cardOpenerSlot` 固定 `h-5` 空/有名同高 + `cardOpener` 面）、金额（body 面 `text-[22px]` + `font-semibold` + `tabular-nums` + `brand-ink`；**不**用 `.mesa-money` / `font-heading` / 淡金/按态 `mesa-text-*`；状态只走壳/竖排/CTA）、金额槽 `cardAmountSlot`（空/有价同 `h-7`）、CTA、竖排状态（`cardStatusSlot` 固定 `h-[4.5rem]` + `.mesa-status-vertical`）、右侧 `cardRailBelow` 始终占位（无 badge 时空槽，与 opener+amount 镜像）；禁止在卡片组件另写平行 badge/meta/cta/status/opener class；`WAITER_BOARD_CARD_THEME` 无 `amount` 字段 |

支持 **明/暗主题**（`ThemeProvider` 写 `data-theme`）。Tailwind `dark:` 必须跟随 `[data-theme="dark"]`（见 `tailwind.config.ts`），**禁止**依赖系统 `prefers-color-scheme`。改色须同时检查 `:root` 与 `[data-theme='light']` 两套 CSS 变量。

状态色（业务语义，经 `--color-status-*` / `mesa-badge-*` / `mesa-scroll-frame`）：

- 待结账 `checkout`：warning（琥珀）→ `is-pending`
- 用餐中 `dining`：danger（红）→ `is-dining`
- 空闲 `idle`：success（绿）→ `is-free`
- 看板卡片壳：`mesa-scroll-frame` + 上列 modifier；外框统一 `2px`（idle 虚线；边框 `status-*-border` @ ~50%）；正文一律 `brand-text`；**内底唯一写法**为 `rgb(status-*-bg)` 实心（`.mesa-scroll-frame.is-* .mesa-scroll-frame__inner` 与 `.mesa-stat.is-*` 同选择器组），禁止 `[data-theme]` 硬编码 RGB / 禁止平行第二套楼面色板 / 禁止 KPI 再写 badge 浅底或 Tailwind 第二套 RGB
- Modal 等面板：`mesa-panel-frame`（外靛内金）
- 成功态徽章：`mesa-badge-success`（不是按钮；收款走 `Button gold`）
- 危险操作：`Button danger` / `mesa-text-danger`

`Button variant="gold"` 视觉主面为 **靛青**（API 名保留 `gold`）；金额与结账金额区仍用 `brand-gold`。

---

## 修改 UI 时的检查清单

1. 主操作是否一眼可见？
2. 手机单列是否可完成全流程？
3. 金额是否 `tabular-nums` 且对齐？菜品名/金额是否为 `brand-text` 或 `brand-gold`（非灰）？
4. 危险操作是否有确认 + 原因？
5. 文案是否三语？
6. 是否复用 `components/ui/*` 与 status/`mesa-*` 令牌（不另起一套 Tailwind 色盘 + `dark:` media）？
7. 是否破坏结账/看板/账单页已有信息顺序（见 layout-patterns）？
8. 明暗主题切换后，关键文字对比度是否仍清晰？

---

## 相关文档

- [`02-layout-patterns.md`](./02-layout-patterns.md)
- [`03-component-rules.md`](./03-component-rules.md)
- [`04-mobile-rules.md`](./04-mobile-rules.md)
- 结账 UI 专项：[`../checkout-dashboard-ui.zh.md`](../checkout-dashboard-ui.zh.md)
