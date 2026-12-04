# 本次改动业务场景测试报告：厨房补打区显示备餐时刻

## 1. 本次修改

- **内容：**
  1. 补打区（已备餐 / 已出餐）菜品行将原「等 N 分」（点单至今等待分钟）改为展示真实备餐时刻（同日 `备餐 HH:mm`、跨日 `备餐 MM/DD HH:mm`，使用门店运营时区 `Europe/Lisbon` 24 小时制）；缺少 `started_at` 与 `ready_at` 的旧数据行不再拿点单时间冒充备餐时间，隐藏该时间段。
  2. 补打区按桌折叠组头（`KitchenGroupHeader` `surface="rail"`）将原「最久 N 分」及满 15 分钟标红提醒改为展示该桌最新备餐时刻（`最近备餐 HH:mm` / `最近备餐 MM/DD HH:mm`），与补打区按最新备餐时间倒序一致。
  3. 统一把 `mesa-kitchen-pane-host`（`@container mesa-kitchen-pane` 容器查询宿主页）包裹在工作台与补打区共同外层，修复补打区此前脱离该容器导致的移动端菜名被挤窄、桌面端行勾选框未按 `3.75rem` 与组头全选框对齐的问题。
- **文件：**
  - `apps/web/src/components/kitchen/kitchen-board-lines.ts`
  - `apps/web/src/components/kitchen/kitchen-screen-labels.ts`
  - `apps/web/src/components/kitchen/KitchenStationPane.tsx`
  - `apps/web/src/components/kitchen/kitchen-board-lines.test.ts`
  - `AGENTS.md`、`docs/agent-sole-index.zh.md`
- **角色 / 页面：** 厨师 / 管理员 · `/{slug}/kitchen/[screenId]`（双档口与单档口）
- **流程：** 工作台勾选备餐 → 打开补打区校验桌头/菜行备餐时刻与排序 → 勾选补打 → 跨天记录校验 → 移动端窄屏折行校验

## 2. 核心业务规则

1. 【本次新增】`KitchenBoardLine.preppedAtMs` 只记录真实的 `item.started_at || item.ready_at`（无记录时为 `null`）；`partitionStationLines` 排序时用 `preppedAtMs ?? orderedAtMs` 保持旧数据兼容排序，但展示层仅在 `preppedAtMs` 非空时显示备餐时间。
2. 【本次新增】`KitchenGroupSummary` 通过唯一函数 `summarizeKitchenGroup` 计算 `latestPreppedAtMs`（组内最大非空 `preppedAtMs`），供补打区桌组头展示「最近备餐 {time}」，且不在补打区应用 `isKitchenWaitHot`（≥15 分钟标红）。
3. 【本次新增】`formatKitchenPrepTime` 复用 `getZonedCalendarParts` 与 `DASHBOARD_DISPLAY_TZ`（`Europe/Lisbon`），保证 SSR 首屏与客户端大屏时钟水合一致、统一 24 小时制；非当日（里斯本日历）自动带 `MM/DD` 前缀。
4. 【已实现】工作台（`pending`）与备餐区（`KitchenPrepTray`）保持「等 N 分」/「最久 N 分」及 15 分钟标红提示不变；补打区状态徽章继续按 `effectiveItemStatus`（`cooking` / 到期 `ready`）自动更新。

## 3. 覆盖维度说明

- **正常流程 / 操作顺序：** 已实测工作台「生鱼」先备 `A-03` 再备 `A-04`，进入补打区验证 `A-04` 在上、`A-03` 在下，桌头与展开行均展示 `13:58` 备餐时刻及 `[已备餐]` 徽章，随后到点自动流转为 `[已出餐]` 并完成打印回执。
- **并发与跨终端：** 本次改动为前端大屏展示层与纯模型计算，未修改 `POST /staff/kitchen/prep` 服务端写入及 `updated_at` 乐观锁；跨端 Realtime 刷新仍共用同一 `KitchenStationPane` 渲染逻辑（本次未在双浏览器并发点击）。
- **边界与历史数据：** 跨天未关台订单已用 `手握` 档口 `A-01 桌`（`started_at: 2026-12-03T11:48:38.491Z`）实测展示 `12/03 11:48`；缺失 `started_at` 与 `ready_at` 的历史行返回 `preppedAtMs = null` 及 `formatKitchenPrepTime = null` 已由单测覆盖（未在生产库造无 `started_at` 脏行做页面实测）。
- **多端/响应式与回归：** 实测桌面端 `1280×800` 与移动端 `390×844` 补打区，验证工作台「手握」`A-03 桌` 仍正常展示 `等 12 分` / `最久 12 分`，且多语种字典（`zh`/`en`/`pt`/`es`/`fr`/`de`）齐全。

## 4. 详细测试场景

### 场景 1：工作台备餐进入补打区（桌面端 `1280×800`）

- **前置状态：** 管理员账号 `luckytea@gmail.com` 登录 `http://localhost:3005/lucky-tea-mulcs62n/kitchen/4afb6904-5b8a-4e80-b3e9-dc42ad2d3715`（「寿司前餐」：左「生鱼」、右「手握」）；试测桌 `A-03`（`2109 三文鱼片卷`×2 → 生鱼、`2103 三文鱼手握`×1 → 手握）与 `A-04`（`2203 三文鱼刺身`×1 → 生鱼）均处于待备餐状态。
- **操作过程：**
  1. 在「生鱼」工作台先勾选 `A-03 桌` 点「备餐」，再勾选 `A-04 桌` 点「备餐」；
  2. 点击「生鱼」底栏「已备餐/已出餐 · 3」打开补打区，依次展开 `A-04 桌` 与 `A-03 桌`；
  3. 勾选 `2203 三文鱼刺身`，点击底栏「打印」。
- **预期结果：** 工作台备餐前显示 `等 1 分` / `最久 1 分`；打开补打区后默认两桌折叠且 `A-04 桌` 在 `A-03 桌` 上方；折叠桌头显示 `1 道 · 共 1 份 · 最近备餐 13:58`（中性灰字色、无标红、无 `最久`）；展开后行内显示 `备餐 13:58` 与 `[已备餐]`（到点后自动变为 `[已出餐]`），行勾选框与组头全选框垂直对齐；点「打印」提示 `已打印` 且勾选复位。
- **数据验证：** DOM 实测 `A-04 桌`（`y=160`）位于 `A-03 桌`（`y=227`）之前；`A-04` 组头全选框中心 `x=87`，`2203 三文鱼刺身` 行勾选框中心 `x=87`（与工作台 `3.75rem` 缩进完全对齐）；打印后 `已选 0/1`、按钮恢复禁用；浏览器控制台与网络请求零报错。
- **异常恢复：** 测试后通过 `POST /api/restaurants/lucky-tea-mulcs62n/close-table-session` 关闭试测桌 `A-03`、`A-04`。

### 场景 2：跨天历史备餐展示与「已出餐」共存（桌面端）

- **前置状态：** 「手握」档口已有前一日 `A-01 桌` `2103 三文鱼手握`（`started_at: 2026-12-03T11:48:38.491Z`），右侧「手握」工作台另有 `A-03 桌`（已等 12 分钟）。
- **操作过程：** 点击「手握」底栏「已备餐/已出餐 · 1」打开补打区 → 观察折叠桌头 → 点击 `A-01 桌` 展开 → 点击「收起」返回工作台。
- **预期结果：** 桌头显示 `A-01 桌` / `1 道 · 共 1 份 · 最近备餐 12/03 11:48`（虽然距今已超 24 小时，但无 `最久` 且不标红）；展开行内显示 `× 1`、`备餐 12/03 11:48` 与 `[已出餐]` 徽章，无 `等 N 分`；收起后工作台恢复正常，且 `A-03 桌` 仍显示 `等 12 分` / `最久 12 分`。
- **数据验证：** `A-01 桌` 组头及行文本精确匹配 `12/03 11:48`，组头全选与行勾选中心同为 `x=87`。
- **异常恢复：** 收起后工作台「手握」状态完好。

### 场景 3：窄屏（移动端 `390×844`）补打区折行与防挤窄

- **前置状态：** 「生鱼」补打区打开且 `A-04 桌` 展开。
- **操作过程：** 将视口切换至 `390×844`，测量菜名、数量、备餐时刻、状态徽章与组头摘要盒模型并截屏，随后恢复 `1280×800`。
- **预期结果：** `@container mesa-kitchen-pane (max-width: 26rem)` 生效：组头隐藏 `1 道 ·`，仅保留 `共 1 份 · 最近备餐 13:58` 单行展示；菜品行菜名独占首行（最多两行），`× 1`、`备餐 13:58`、`[已备餐]` 折行至下方第二行，无截断挤窄、无横向滚动条。
- **数据验证：** `2203 三文鱼刺身` `.mesa-kitchen-row-title` 宽 `232px`（不再被挤窄），`× 1` 与 `[已备餐]` 落于其下方 `y≈309–311`；组头 `.mesa-kitchen-group-summary` 宽 `179.76px`、高 `20px` 单行展示；页面 `bodyBox.width=386` 无横向溢出。
- **异常恢复：** 恢复 `1280×800` 后布局自动切回桌面单行与 `3.75rem` 缩进。

### 场景 4：无 `started_at` 旧数据兜底与夏令时/跨天时区单测

- **前置状态：** `kitchen-board-lines.test.ts` 构造夏令时（UTC+1）、跨天（`22:45Z` 跨至次日 `01:10Z`）、缺失 `started_at`/`ready_at` 的历史 `ready` 行。
- **操作过程：** 在 `apps/web` 运行 `node --import tsx --test src/components/kitchen/kitchen-board-lines.test.ts`。
- **预期结果：** 夏令时返回 `13:42`；跨天返回 `08/10 23:45`；缺失 `started_at`/`ready_at` 时 `preppedAtMs`、`latestPreppedAtMs` 与 `formatKitchenPrepTime` 均返回 `null`，且 `partitionStationLines` 仍通过 `preppedAtMs ?? orderedAtMs` 保持原有排序位置。
- **数据验证：** 25/25 断言全部通过。
- **异常恢复：** 无。

## 5. 实际测试结果

| 场景 | 结果 | 标签 |
|---|---|---|
| 1 桌面端工作台备餐 → 补打区 `最近备餐 HH:mm` / `备餐 HH:mm` / 对齐 / 打印 | pass：`A-04` 置顶，`x=87` 垂直对齐，`已打印` 成功 | 【已验证】 |
| 2 跨天 `12/03 11:48`「已出餐」展示与工作台回归 | pass：无标红无「最久」，工作台仍保留 `等 12 分` | 【已验证】 |
| 3 移动端 `390×844` 补打区容器折行与无横向溢出 | pass：菜名独占首行 `232px`，摘要单行不溢出 | 【已验证】 |
| 4 缺失 `started_at` 历史行返回 `null` 与夏令时/跨天格式化 | pass：`kitchen-board-lines.test.ts` 25/25 通过 | 【已验证】 |
| 真实库造无 `started_at` 脏行 UI / 双浏览器并发点击 / 非中文语言页面实点 | 仅单测与静态字典核对，未在页面切语种或双端并发实点 | 【未验证】UI 脏行/切语种/双端并发 |

## 6. 风险与待确认

- 所有时刻格式化使用固定运营时区 `Europe/Lisbon`（与全站看板、历史订单、顾客下单时间一致）；若未来接入跨时区门店需独立配置，可在 `formatKitchenPrepTime` 增加透传 `timeZone` 参数。
- 试测临时桌 `A-03`、`A-04` 已通过 `close-table-session` 清理；功能分支 `feat/kitchen-ready-rail-prep-time` 本地测试服务运行于 `http://localhost:3005`（未合进 `main` 前按规则保留）。
