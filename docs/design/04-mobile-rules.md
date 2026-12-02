# 移动端规则

> **状态**：阶段 4 已填充（2026-06-30）  
> **读者**：设计、前端开发、AI 代理

## 用途

餐馆现场 **手机** 操作的专项约束。与 [`01-design-principles.md`](./01-design-principles.md) 移动端优先原则配套执行。

---

## 1. 手机端不要塞复杂表格

### 禁止

- 服务员看板用多列表格扫桌态
- 按菜分单用「行=菜、列=客人」矩阵
- 结账详情在首屏堆完整订单宽表

### 替代

| 场景 | 移动布局 |
|------|----------|
| 桌位状态 | 单列卡片网格，颜色 + 桌号 + 副标题 |
| 按菜分单 | `GuestClaimPanel` ①填一次名字（必填）②全桌认领进度（我/其他人/待认领）③每菜一张 `GuestClaimDishCard`（单价 · 剩余 · 份量按钮 · 我的份数与金额），纵向列表 |
| 结账菜品 | 默认折叠「本桌菜品」，点开才展开 |
| 订单历史 | 订单卡片 + chips；筛选器堆叠 |
| 经营分析 | 允许表横向滚动，但 Top 列表优先简列 |

### 验收

在 **375px 宽** 视口下无需横向滚动即可完成：点餐提交、呼叫结账、确认单笔收款。

---

## 2. 高频操作路径要短

### 目标路径（点击次数参考）

| 角色 | 任务 | 路径 |
|------|------|------|
| 顾客 | 加菜并提交 | 扫码 → 点菜品 → 购物车 → 提交（≤4 步） |
| 顾客 | 呼叫结账 | 账单页 → 选分单 → 确认（≤3 步） |
| 服务员 | 开台 | 看板 → 桌台 → 确认开台（≤3 步） |
| 收银员 | 收一桌钱 | 结账 → 选桌 → 点收款（≤3 步） |

### 规则

- 少全页跳转：购物车用 **抽屉**；结账手机用 **列表↔详情** 而非新路由
- 服务员点餐提交后 **立即自动回桌台**（无 success toast；见 `menu-order-submit-outcome.ts`）
- Dashboard 手机：**汉堡菜单** 一次展开导航，避免每页重复顶栏按钮

### 避免

- 仅为「好看」增加中间落地页
- 把打印、关台与收款放在同一拥挤底栏 — 收款区优先，次要操作放底部次要行

---

## 3. 分单人数多时不要全部平铺

### 均摊（even）

- 顾客手机填均摊人数与名单（`useGuestEvenSplit`）；默认/下限 1 人
- 人数多时纵向列表；勿改横向挤一排头像

### 按菜（by_item）

- **一道菜一张卡**（`GuestClaimDishCard`）；顶部一次名字（`GuestClaimPanel`），不是每人一行矩阵
- 份量按钮 `+1 / +1/2 … +1/5` 即「加」，点一下加到本机名下（无展开、无「先选大小再按 +」）；− 撤回上次加的那种；分母跟死；「剩下的 €X 都算我」
- 每道菜「我的 €」与底栏金额同源（`guestClaimLineAmounts`），不用单价×份数
- 他人认领只读可见；超额标红不可呼叫
- 不必分完整池即可呼叫本票

### 结账待收款

- 每人一行：姓名 + **本次金额** + 收款按钮
- 不采用「九宫格客人按钮」以免金额看不清

---

## 4. 点餐和结账按钮必须明显

### 点餐

| 元素 | 规范 |
|------|------|
| 购物车入口 | 底部贴底固定条（栏内 safe area），显示件数 + 合计 |
| 提交订单 | 抽屉内 **全宽 gold** `提交订单` / `Place order` |
| 禁用态 | `disabled:opacity-50` + 门禁文案（未开台等） |

### 结账

| 元素 | 规范 |
|------|------|
| 呼叫结账 | 客人 sole `GuestBillBottomDock` 上 gold；文本框 focus 时整条底栏隐藏 |
| 返回点单 | 同底栏描边；待结账/已结清仅此钮 |
| 确认收款 | `Button gold` + `action`（52px）；结账详情收款钮可约 2× action 宽 |
| 待收金额 | 列表卡片 **最大数字 = 待收**（非消费总额） |

### 对比度

- 主按钮不得用 `ghost` 或纯文字
- 与背景对比：`Button gold`（靛青墨面）在 `brand-card` 上

---

## 5. 状态反馈必须清楚

### 加载

- 按钮 `loading` 旋转图标；列表用骨架或「加载中」文案
- 结账 Realtime 刷新时勿整页闪白 — 局部更新 requests

### 成功

- 客人菜单加菜/提交：底栏 ✓ + 购物袋 pop（无成功 toast）
- 收款：Toast + 列表/详情更新待收
- 开台：详情刷新或乐观更新后对齐服务端

### 失败

- Toast 错误 + 可理解 i18n（结账错误 sole `messageForCheckoutRequestError` / 错误注册表）
- 退菜/原因类：对话框 `externalError` 字段内联

### 禁用原因

- 恢复点单、折扣锁定、菜单门禁 — **可见说明文字**，不只 `disabled` 灰掉
- 示例：`guestOrderingActionHint` 区分整桌 `billing` vs 未开台 vs 按菜本机占用

### 声音（员工提示）

- 员工提示音唯一：`playStaffAlertChime`（do–mi–sol 三角木琴短句）+ 共用 `AudioContext`（`unlockStaffAlertSound`；禁止每次新建再关掉；禁止另起预览合成与产品并行）
- 厨房：本屏**新的待备餐行**响（`collectScreenPendingLineKeys`），同桌加菜也要响；不是只认新 `order.id`
- 各端本机开关可关：收款台 `mesa-checkout-sound`；厨房大屏 `mesa-kitchen-sound`（默认开）

---

## 触控与 Safe Area

| 项 | 约定 |
|----|------|
| 最小点击目标 | 约 44×44px（`py-2 px-3` 及以上） |
| 底部固定栏 | 考虑 `pb-safe` / 留底边距，避免 Home 条遮挡 |
| Modal / Drawer | `max-h-[calc(100dvh-*)]` 使用 dynamic viewport |
| 顶栏 | Dashboard / Waiter 职员顶栏：内容行 `h-14` + `flex-nowrap` + `safe-area-inset-top/left/right`（`staffTopBarChrome` 三区：`brand` \| `nav` \| `trailing`）；**FARVOO + 餐厅名**：窄屏 `brand` `min-w-0 flex-1`（让宽），宽屏 `lg:flex-initial`（不占中间空档）；店名唯一节点 `ProductTopBarRestaurantName` + 唯一拟合 `fitStaffTopBarRestaurantName`（多词从右整词丢掉，剩一词再前缀+`…`；无空格中文当一词）；可见类 `restaurantNameClassName`（`whitespace-nowrap` + `overflow-hidden`，**禁止**平行 CSS `truncate`）；**nav** 窄屏 `shrink-0`（☰），`lg:flex-1 lg:min-w-0` 让 `.mesa-chip-scroll` 占满店名→账号之间（chips 从店名右侧起排，**禁止**整组 `justify-end` 贴右留空）；**trailing** 账号/许可证 `shrink-0` 贴内容区右缘；窄屏 trailing 文案宽度唯一 token：`STAFF_TOP_BAR_TRAILING_TEXT_MAX_CLASS`；**禁止**用 header `overflow-x-clip` 藏溢出；整行不得撑出文档横滑；`<lg` 仅 ☰ + 角色菜单；看板 lane / 桌台详情吸顶用 `waiterStaffStickyChrome` |
| 表单字号 | 可聚焦的 `input` / `select` / `textarea` 统一 ≥16px；唯一 token：`FORM_CONTROL_TEXT_CLASS`（`apps/web/src/lib/form-control-text.ts`）。共享控件（`Input` / `IntegerInput` / `DecimalInput` / buffet field styles / customer form styles）必须引用该 token；裸控件写 `text-base`。禁止 `text-sm` 等盖掉；字号写在控件自身，不靠外层 label 继承 |
| 空字段提示色 | 唯一 `FORM_CONTROL_PLACEHOLDER_CLASS`（同文件；令牌 `brand-placeholder`）。禁止 `placeholder-brand-muted` / `placeholder:text-brand-text-muted` / 透明度变体 |
| 职员 `main` | 共用 `STAFF_SHELL_MAIN_CLASS`（仅纵向 `py-*`）+ 内层唯一内容栏 `STAFF_SHELL_CONTENT_CLASS`（`max-w-[120rem]` ≈ 1920 + 含 safe-area 的左右 pad，与顶栏 row **同一左缘**）；**禁止**在 dashboard 业务页或顶栏 row 再包一层 max-w / 第二套 `pl/pr`；**禁止**在 `main`/顶栏 header 上设 `overflow-x-clip/hidden`；故意横滑只在 `.mesa-chip-scroll` |

---

## 主要移动端页面检查表

| 页面 | 必查项 |
|------|--------|
| `MenuPage` | 店面带、底栏购物车、左侧类目栏可竖滑、外观胶囊、同桌飘窗 |
| `BillPage` | 三模式芯片、按菜认领卡、`GuestBillBottomDock`、无客人恢复/刷新 |
| `WaiterDisplay` | 筛选 chip、桌卡可点区域够大、待结账色明显；桌子组 + 同行组 lane 窄屏竖排满宽按钮（`.mesa-board-lane-tablist`），上滑后吸在职员顶栏下（`waiterStaffStickyChrome.belowStaffTopBar`；组多时壳内自滚） |
| `WaiterTableDetail` | 自助餐步进器、订单列表不截断主按钮 |
| `CheckoutRequestsManager` | 返回列表、收款钮、金额字号 |
| `KitchenScreenBoard` / `KitchenStationPane` | 档口格子可勾选备餐、最大化不挡操作 |

---

## 相关文档

- [`02-layout-patterns.md`](./02-layout-patterns.md) — 结账/分单布局
- [`03-component-rules.md`](./03-component-rules.md) — 按钮/金额/确认组件
- 产品流程：[`../product/03-user-flows.md`](../product/03-user-flows.md)
