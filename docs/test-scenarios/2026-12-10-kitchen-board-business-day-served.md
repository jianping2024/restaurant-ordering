# 本次改动业务场景测试报告：后厨看板保留未关台菜品与已上桌留存补打

## 1. 本次修改

- **内容**：
  1. **只按“未关台活跃会话”显示（无日期过滤）**：`fetchKitchenBoard`（服务端）与 `collectStationBoardLines`（前端）移除所有按日期 / `05:00` 切分过滤逻辑；仅从活跃会话 `table_sessions.status IN ('open', 'billing')` 读取未关台订单（屏蔽已关台订单与 `session_id IS NULL` 无会话孤儿单）。
  2. **已上桌（`done`）继续留在补打区且支持补打**：工作台与底栏补打区统一通过 `isKitchenBoardOpenStatus` 接纳 `pending | cooking | ready | done`（排除退菜 `voided`），`fetchKitchenBoard` 同步拉取 `orders.status IN ('pending', 'cooking', 'done')`；补打区与接口权限统一复用 `isKitchenReadyRailStatus`（`cooking | ready | done`），允许对已上桌菜品再次勾选补打小票（`POST /staff/kitchen/print`），直到退菜或该桌关台才离开看板。
- **文件**：
  - `apps/web/src/lib/order-status.ts`（`isKitchenBoardOpenStatus` 纳入 `done`；新增唯一底栏/补打谓词 `isKitchenReadyRailStatus`）
  - `apps/web/src/lib/staff-board.ts`（`fetchKitchenBoard` 仅查活跃 `session_id` + `status IN ('pending', 'cooking', 'done')`，移除 `!o.session_id` 孤儿单旁路）
  - `apps/web/src/lib/kitchen-prep-serve.ts`（`applyKitchenPrint` 改用 `isKitchenReadyRailStatus`，放开 `done` 补打；`applyKitchenPrep` 仍禁止重复备餐）
  - `apps/web/src/components/kitchen/kitchen-board-lines.ts`（复用 `isKitchenBoardOpenStatus` / `isKitchenReadyRailStatus`，`lineRailSortAtMs` 兼顾 `preppedAtMs ?? (done_at || orderedAtMs)`）
  - `apps/web/src/components/kitchen/KitchenStationPane.tsx`（`statusTone` / `readyRailAccentClass` 新增 `done` 中性灰蓝样式 `已上桌`）
  - `apps/web/src/app/demo/kitchen/page.tsx`（保留演示 `done` 订单用于展示全已上桌桌台与补打）
  - `apps/web/src/components/kitchen/kitchen-board-lines.test.ts`、`apps/web/src/lib/order-status.test.ts`
  - `docs/product/station-kitchen-screens.zh.md`、`docs/agent-sole-index.zh.md`
- **角色 / 页面 / 接口**：厨师、前台/服务员 · `/demo/kitchen`、`/{slug}/kitchen/[screenId]`、`GET /staff/kitchen/board`、`POST /staff/kitchen/prep`、`POST /staff/kitchen/serve`、`POST /staff/kitchen/print`
- **主流程**：开台点菜 → 待备餐（工作台）→ 备餐（进底栏补打区）→ 上桌标 `done`（继续留补打区展示 `已上桌` 并可补打）→ 退菜或关台离开看板

---

## 2. 核心业务规则

1. 【本次调整】**活跃未关台唯一准入**：看板仅从 `table_sessions.status IN ('open', 'billing')` 读取订单，不做日期过滤（未关台则继续显示）；屏蔽已关台订单与 `session_id IS NULL` 孤儿单。
2. 【本次调整】**已上桌留存与排序**：`isKitchenBoardOpenStatus` 纳入 `done`、`isKitchenReadyRailStatus` 覆盖 `cooking | ready | done`；即使整单 `orders.status === 'done'`，未关台期间仍留在底栏补打区，显示中性灰蓝 `已上桌` 标签（非红标超时态），排序沿用 `preppedAtMs ?? (done_at || orderedAtMs)`。
3. 【本次调整】**已上桌可补打、退菜/关台才离板**：`applyKitchenPrint` 使用 `isKitchenReadyRailStatus` 放开 `done` 行补打出品联；`applyKitchenPrep` 仍拒绝 `done` 重复备餐；退菜（`voided`）与关台会话不进看板。

---

## 3. 覆盖维度说明

- **正常流程 / 状态转换**：覆盖开台 → 下单 → 备餐（`pending -> cooking`）→ 上桌（`cooking -> done`，整单 `orders.status = 'done'`）→ 接口与 UI 补打（HTTP 200）→ 关台离板。
- **跨日期未关台与孤儿单边界**：实测门店库内 10–11 月及 `12-02` 活跃未关台历史桌（`A-03`、`A-01`、`A-05` 等）正常显示且不按日期隐藏；临时构造 `session_id = null` 当日 `cooking` 孤儿单确认被彻底过滤。
- **单测与回归**：43/43 聚焦单元测试全通过；`voided` 过滤、工作台按桌/按菜切图、默认折叠与 `已上桌` 中性徽章回归均正常。
- **未测范围**：未触发真实打印机硬件队列端到端出纸（`recentJobsCount` 未校验到物理设备取单），且沿用原有双端 Realtime 通道未在多端并发点击下压测。

---

## 4. 详细测试场景

### 场景 1：演示看板 `/demo/kitchen` 保留全已上桌桌台并支持补打

- **前置状态**：`http://localhost:3010/demo/kitchen`，演示单含 `2 桌`（`cooking` + `done`）与 `8 桌`（整单 `status: 'done'`，共 3 份）。
- **操作过程**：
  1. 检查页面加载及控制台状态，点击 `热菜` 底栏「`已备餐/已出餐 · 4`」展开补打区；
  2. 展开 `8 桌`，确认行状态徽章文本与样式；
  3. 勾选 `Arroz de Pato`，点击「`打印 · 1`」。
- **预期结果**：0 控制台错误、0 失败请求；`8 桌` 显示 `Pastel de Nata` 与 `Arroz de Pato` 灰蓝 `已上桌` 徽章；点击打印弹出 `已打印` 提示并清空勾选。

### 场景 2：真实门店未关台跨日期保留与孤儿单屏蔽

- **前置状态**：`restaurant-mohnrib5`（`MESA_UAT_BASE=http://localhost:3010`），库内已有 `2026-10` / `2026-11` / `2026-12-02` 的 9 笔活跃未关台订单，并临时插入 1 条 `session_id = null`、`status = 'cooking'` 孤儿单（`ORPHAN-UAT`）。
- **操作过程**：
  1. 调用 `GET /api/restaurants/restaurant-mohnrib5/staff/kitchen/board` 检查返回列表；
  2. 打开真实浏览器访问 `http://localhost:3010/restaurant-mohnrib5/kitchen/e5c19440-d631-4201-b90d-94c8eba97226`，观察工作台与控制台；
  3. 验证完毕立即从库内删除临时 `ORPHAN-UAT` 孤儿单。
- **预期结果**：接口返回全部活跃未关台会话订单并严格排除 `ORPHAN-UAT`；浏览器 `寿司` 工作台正常展示 `A-03 桌`、`A-01 桌`、`A-05 桌`，控制台 0 报错、0 水合警告。

### 场景 3：实时开台 → 备餐 → 上桌全部 `done` 留存与 UI/API 补打 + 关台清空

- **前置状态**：空闲桌 `A-07` 开启活跃会话并追加 `005 鲜榨橙汁`（`厨房`）与 `114 Lemon Spritz`（`寿司`）。
- **操作过程**：
  1. 对两道菜分别调用 `POST /staff/kitchen/prep` 备餐，回溯 `started_at` 至 25 分钟前（满足待上桌时长）后调用 `POST /staff/kitchen/serve` 全部标为 `done`（整单 `orders.status = 'done'`）；
  2. 调用 `POST /staff/kitchen/print` 接口对 `item_index: 1`（`005 鲜榨橙汁`）补打；
  3. 刷新实时大屏，展开 `厨房` 与 `寿司` 补打区 `A-07 桌`，勾选 `寿司` 下的 `114 Lemon Spritz` 点击「`打印 · 1`」；
  4. 调用 `POST /close-table-session` 关闭 `A-07` 并复查 `GET /staff/kitchen/board`。
- **预期结果**：全单 `done` 后 `A-07` 仍在接口与大屏两档口补打区保留并展示灰蓝 `已上桌`；接口与 UI 点击补打均返回 HTTP 200 `{ ok: true, printed_tables: ["A-07"] }` 并弹出 `已打印`；关台后 `A-07` 立即从看板消失。

### 场景 4：单元测试与状态不变量

- **前置状态**：`kitchen-board-lines.test.ts`、`order-status.test.ts` 等 5 组厨房相关测试集。
- **操作过程**：运行 `cd apps/web && node --import tsx --test src/components/kitchen/kitchen-board-lines.test.ts src/lib/order-status.test.ts src/lib/station-ticket-prep-enqueue.test.ts src/lib/kitchen-board-menu-catalog.test.ts src/lib/kitchen-prep-request.test.ts`。
- **预期结果**：`isKitchenBoardOpenStatus`、`isKitchenReadyRailStatus`、跨日期活跃单留存、`done` 留存排序、`voided` 剔除全部通过（43/43）。

---

## 5. 实际测试结果

| 场景 | 结果 | 标签 |
|---|---|---|
| 1 演示页 `/demo/kitchen` 全已上桌留存与补打 | pass：`8 桌` 全 `done` 展示灰蓝 `已上桌`，`Arroz de Pato` 打印弹出 `已打印`，0 控制台错误 | 【已验证】 |
| 2 真实门店跨日期未关台保留 + 孤儿单屏蔽 | pass：接口与 `寿司` 工作台展示 `A-03`/`A-01`/`A-05`，`ORPHAN-UAT` 完全屏蔽，0 水合/控制台错误 | 【已验证】 |
| 3 实时备餐上桌 `done` 留存 + API/UI 补打 + 关台 | pass：`A-07` 整单 `done` 留存两档口补打区，API 与 UI 补打均 200 且提示 `已打印`，关台后离板 | 【已验证】 |
| 4 厨房看板与状态谓词单元测试 | pass：43/43 用例全通过，0 失败、0 跳过 | 【已验证】 |
| 物理打印客户端实际出纸 / 多端并发点击 | 仅验证本地 Web 服务接口返回 200 与浏览器状态，未连接实体热敏打印机或双浏览器并发压测 | 【未验证】物理出纸/并发压测 |
