# 菜单加单（顾客 / 服务员代点）：实现契约（单管道）

## 目的

顾客扫码点菜与服务员代点，**共用同一条服务端写单管道**（`orders/append`），仅在入口鉴权、地理围栏与提交后 UI 分流。实现须 **简洁、安全、高效**：一条写单出口、一条出品入队出口，禁止为 guest / waiter 各写一套 insert 逻辑。

**前置依赖**：须先完成自助餐开台（`buffet_base` 行存在），见 [`buffet-open-table.zh.md`](buffet-open-table.zh.md)。  
**价格信任**：客户端仅提交 `menu_item_id + qty + note?`，服务端查价，见 [`menu-order-append-price-trust.zh.md`](menu-order-append-price-trust.zh.md)。

---

## 业务规则（锁定）

1. **开台优先**：`table_sessions.status = open` 且 session 内存在未作废的 `buffet_base` 行，才允许加菜（`guestOrderingEnabled`）。否则客户端禁用购物车、服务端返回 `buffet_required`。
2. **结账中不可加单**：`session.status = billing` → `session_billing`（409）。
3. **自助餐行不可经 append 创建**：请求体不得含 `kind: buffet_base`、`buffet:` 前缀或客户端价格字段；自助餐仅走 `POST .../staff/waiter/buffet`。
4. **同餐次合并写单**：session 内若已有「最新一条」order，新批次 **merge 进该 order**（追加 `items`、重算 `total_amount` 与 `status`）；否则 **insert** 新 order。首单与加单由响应 `is_first_order` / `had_done_before` 区分。**写库唯一入口**为 SQL `append_order_items`（会话 advisory lock + 最新订单行 `FOR UPDATE` 后再拼 `items`）；禁止在应用层对 `orders.items` 无锁读改写（并发会丢菜仍回成功）。
5. **地理围栏仅堂食顾客流**：餐厅配置了 `geo_latitude/longitude` 且未关闭围栏开关时，**非** `waiter_flow` 且会话 `ordering_channel !== 'takeaway'` 须带合法 `latitude/longitude` 且在 `order_radius_meters` 内（本地 dev host 可 bypass）。
6. **服务员代点须鉴权**：`waiter_flow: true` 时须通过 `verifyOpenTableStaffAuth`（owner / waiter / frontdesk）；否则 `unauthorized`（401）。
7. **出品联自动入队**：append 成功后返回短期 `enqueue_token`；客户端再调 `station-tickets/auto` 按档口分组入队（无手动「打印」按钮）。
8. **下单冷却（本机 UI）**：功能管理配置 `order_cooldown_seconds`（5–1800）。菜单页每次 **提交成功** 后，**当前设备** 购物车提交按钮倒计时该秒数（灰、不可点）；同桌其他设备互不影响。服务端 append **不** 按桌 session 冷却；仅保留 IP 限流防滥用。
9. **寿司同桌轮次（`buffet_service_mode = sushi`）**：免费菜（`price=0`）须先经 `table_order_round_*` 合单与全员确认，再由 finalize **内部** 调用本 append 管道 **一次**；收费菜与 `waiter_flow` **不**经 round，直调 append。契约：[`sushi-round-ordering.zh.md`](sushi-round-ordering.zh.md)。**禁止**顾客路径绕过 round 直写免费菜 append。
10. **提交幂等**：每次「确认下单」意图必须带 UUID `client_request_id`。服务端以 `(session_id, client_request_id)` 唯一；首次写单并落 `order_append_idempotency`（completed）；同键重放返回同一 `order_id`/`batch_id` 并重签 `enqueue_token`（`idempotent_replay: true`），**不再**追加 `items`。缺号/非法号 → `invalid_client_request_id`（400）。并发同号且仍 `pending` → `append_in_progress`（409）。客户端：同步提交锁防连点；网络失败且购物车未变时复用同一 `client_request_id`。Round finalize 使用固定 `append_client_request_id` 与 round 行绑定，防双送。

---

## 唯一管道（服务端）

`POST /api/restaurants/[slug]/orders/append` 必须按序执行，**不得**为 guest / waiter 分叉写库。

```
① 限流   orderAppendRateLimitCheck(clientIp)  → 429 rate_limited

② 解析   table_id（UUID）、client_request_id（UUID，必填）、items[]、waiter_flow?、latitude/longitude?

③ 上下文 loadAppendWriteContext（合并原 ⑥⑦⑨ 读路径；先验表有效且已开台）
         verifyOrderAppendGate（waiter 鉴权在前；顾客 geo 在拿到 session.ordering_channel 后校验，外带豁免）
         session + session orders（pending/cooking/done）
         → guestOrderingEnabled 扫全 session orders
         写单 merge 目标 = created_at 最新一条

⑤ 幂等   claimAppendIdempotency(session_id, client_request_id)
         → replay | in_progress | claimed
         replay：重签 enqueue_token 后直接返回（不写 items）

⑥ 定价   resolveAppendCartItems
         menu_items + 仅 cart 所需 category 祖先链（非全树）

⑦ 写单   writeAppendBatch → RPC `append_order_items`
         （会话锁 + 最新单 FOR UPDATE：合并 items 或 insert）
         失败则 release pending claim，允许同号重试

⑧ 完成   completeAppendIdempotency（pending → completed + order/batch 快照）
         写单已成功则仍向客户端返回 200（避免客户端再当失败重试写单）

⑨ 签名   signOrderEnqueueToken({ restaurant_id, order_id, batch_id })

⑩ 返回   { ok, order_id, batch_id, session_id, enqueue_token,
            is_first_order, had_done_before, idempotent_replay }
```

**禁止**

- guest / waiter 各写一套 insert/update 分支
- 信任客户端 `price`、`name_*`、`batch_id`（`batch_id` 由 `generateAppendBatchId` 在服务端生成）
- 未经 `guestOrderingEnabled` 写 menu 行
- 在 append 内创建或修改 `buffet_base`
- 无 `client_request_id` 的半套兼容写单（强制带号）
- 对 `pending` 幂等行「过期回收后再写第二批」（禁止，以免崩溃后双写）
---

## 提交后管道（出品入队）

append 与入队 **解耦**：入队凭 token，不重复走 staff 密码。

```
客户端收到 enqueue_token
    → POST /api/restaurants/[slug]/station-tickets/auto
       body: { order_id, batch_id, enqueue_token }

服务端
    ① verifyOrderEnqueueToken（10 分钟 TTL）
    ② autoEnqueueRateLimitCheck
    ③ enqueueStationTicketsForOrder（按 effective_station_id 分组 insert station_ticket）
    ④ 返回 ok 或 nothing_enqueued / no_station_bound_lines 等
```

**客户端策略**（`autoEnqueueStationTicketsAfterSubmit`）

- 顾客流：await 入队；非静默错误可 toast
- 服务员流（`waiterFlow`）：同上；`nothing_enqueued` 静默

---

## 客户端：共用 `MenuPage`

**唯一 UI 组件**：`apps/web/src/components/menu/MenuPage.tsx`  
**唯一 submit 出口**：`submitOrder()` → `fetch(.../orders/append)`（全库仅此一处调用 append）。

### 进入菜单

| 来源 | URL 形态 | `returnToWaiterHref` |
|------|----------|----------------------|
| 顾客扫码 | `/{slug}/menu?table_id={uuid}` | `null` |
| 服务员（Dashboard 看板） | `.../menu?table_id=...&from=waiter&return=/dashboard/waiter/...` | 见下节；账单 CTA 仅 desk 角色 |
| Demo | `/demo/menu?...` | `/demo/waiter/...` |

`returnToWaiterHref` 由服务端页面解析（`[slug]/menu/page.tsx`、`demo/menu/page.tsx`）：

- `from !== waiter` → `null`（顾客流）
- `from === waiter` 且 `return` 以 **允许前缀** 开头 → 使用 `return`（legacy `/{slug}/waiter` 会规范到 `/dashboard/waiter`）
- 否则回退默认看板：`/dashboard/waiter`（demo 为 `/demo/waiter`）

**允许的回跳前缀（契约，须防开放重定向）**

| 前缀 | 场景 |
|------|------|
| `/dashboard/waiter` | 生产楼面看板（服务员 / 前台 / 收银） |
| `/{slug}/waiter` | 旧书签（解析后规范到 Dashboard） |
| `/demo/waiter` | Demo |

**实现状态**：契约函数为 `resolveWaiterMenuReturnHref` / `resolveStaffAssistedFlow`（`staff-routes.ts`）；协助结账能力看登录角色（`canAssistBillCheckout`），不看 return 是否像 Dashboard。

### 会话同步（加菜门禁 UI）

顾客菜单**不**后台定时刷新；挂载期间不轮询，但**进入页面时**必须与服务器对齐（与桌台详情同一新鲜度契约）。

```
① Boot   resolveCustomerSessionBootContext
           published waiter model（有 session）> SSR/Router cache
② Reconcile  mount / tableId 变化 → GET .../customer/session（useRestaurantStaffEntryReconcile）
           sessionResolved 仅在 reconcile 完成后为 true
③ Gate   guestOrderingEnabled(activeSession, recentOrders)
           已 resolved 且可点 → 直接加菜
           未 resolved → 加菜前 await 同一 in-flight reconcile
           已 resolved 不可点 → 加菜 / 提交前 refresh，重算门禁
④ 页内   不自动更新已下单区；顾客提交后 refresh；服务员代点跳回桌台 reconcile
```

服务员看板 → 菜单：`WaiterTableDetail` 仅在 `detailLoaded` 后 prefetch 菜单 RSC，避免缓存开台前快照。

与开台管道对齐：开台后进入菜单，boot + reconcile 应直接显示 `buffet_base` 并放开门禁，**不应**先显示「还没有提交订单」再等用户点击。  
恢复点单后：本地仍显示「结账中」时，点「+ 加入」会先 refresh session，`billing → open` 后即可加菜。

**不自动更新**：已下单区菜品状态、顶部横幅，在页内挂着不动时不刷新；进入页、加菜、提交或整页刷新时会更新。

### 提交流程（`submitOrder`）

**列表步进器**：`MenuItemCard` 底行右侧为内容宽动作槽；静止时为一个 36px 金色圆：`qty=0` 为「+」，`qty>0` 为份数（价格始终可见）；点「+」或份数展开 `− / n / +` 胶囊盖住整条底行（`MENU_ITEM_CARD_QTY_PILL_CLASS`，金色 + 在原位），约 3 秒无操作 / 点外部 / 减到 0 收回；售完显示「已售完」。外壳唯一 `MENU_ITEM_CARD_SHELL_CLASS`（`rounded-2xl` + `p-4`，内边距≥圆角；不 `overflow-hidden`，裁切只在图/名/风味槽），底行钮完整落在卡内、不被切。数量仅改本地 `cart`。列表不用 `CartQtyStepper`（抽屉 `compact`、详情等 `default`）。**已下单**区为服务端 `recent_orders`，不可在菜单页删减。

**顾客流**（`!returnToWaiterHref`）：

```
① 限量预检  车内有限量菜且 session 不新鲜 → 一次 refresh('full')；否则用缓存 recent_orders
         （整段在 submitting=true 下；无限量菜不为此拉 full）
② 门禁     ensureGuestCanPlaceOrder（缓存可跳过网络）
③ 定位     餐厅有 geo 且非 takeaway/waiter_flow → resolveCustomerGeoForOrder（warm / 已授权静默预热 / 粗定位秒放行或高精度复核；失败弹引导弹窗）
④ 请求     POST append { table_id, items, latitude?, longitude?, client_request_id }
⑤ 后置     scheduleMenuOrderPostSubmitEffects（入队 + session 刷新，不阻塞 UI）
⑥ 反馈     completeGuestOrderSubmit（清车 + 底栏 ✓ 提示，不弹 toast）
```

**服务员代点**（`returnToWaiterHref` 有值）：

```
① 门禁   同顾客
② 定位   跳过 geo
③ 请求   POST append { ..., waiter_flow: true }
④ 入队   void autoEnqueueStationTicketsAfterSubmit（不阻塞）
⑤ 反馈   清购物车，无 success toast
⑥ 跳转   router.push(returnHref?from=menu_submit)
         桌台页进入：router.refresh()（当前桌台 RSC）+ 一次 fetchWaiterTableDetailClient
         完成后 router.replace 去掉 query（`staff-assisted-return-sync.ts`）
         进入菜单时 router.prefetch(returnHref)；路由 loading.tsx 占位
```

**Demo**：不发真实 append；清空购物车。服务员 demo 走 `completeStaffAssistedOrderSubmit`（无 toast、立即跳回看板）；顾客 demo 展示专用 demo Banner，不发 `orderSuccess`。

### 提交后反馈（锁定）

加单成功后须 **轻量、非阻断**，便于顾客连续点菜；**禁止**全屏遮罩阻断菜单。

| 反馈 | 行为 |
|------|------|
| 成功反馈 | **仅顾客流**：`useCustomerMenuSubmitFeedback` → 底栏主按钮位变为「✓ `t.orderSuccess`」约 2s + 已点角标 pop；**不弹** success toast（toast 会盖住底栏按钮）。失败/提示类 toast 居中浮在底栏上方（`--mesa-toast-bottom`） |
| 购物车 | 清空并关闭抽屉 |
| 已下单列表 | **仅顾客流**：`refreshSessionContext` 后更新；`batch_id` 对应行 **NEW** 约 15s |
| 服务员代点 | **无** success toast；跳回桌台后由桌台页完成 SSR+client 一次 reconcile（`?from=menu_submit`） |

**禁止**：全屏 modal / 模糊遮罩阻断点菜；成功态不得占用 3s 不可交互时间。

### 服务员看板 → 菜单链接

`WaiterTableDetail` / `WaiterDisplay` 使用 `waiterMenuHref(slug, tableId, options)`（内部设置 `from=waiter` 与 `return=waiterTableHref(...)`）。

`waiterTableHref` 映射：

| 场景 | 看板 / 桌台路径 |
|------|----------------|
| 默认楼面 | `/dashboard/waiter`、`/dashboard/waiter/{tableId}` |
| Demo | `/demo/waiter/...` |

代点完成后应回到 **发起代点的同一路径**（dashboard 须回 `/dashboard/waiter/...`，不得落到 `/{slug}/waiter` 触发服务员页鉴权）。

---

## 错误码（append）

| HTTP | `error` | 含义 | 客户端处理 |
|------|---------|------|------------|
| 400 | `invalid_table_id` / `invalid_items` / `invalid_client_request_id` / `location_required` | 参数或购物车非法 | toast 提交失败 / 定位；缺号则刷新页面 |
| 401 | `unauthorized` | waiter_flow 无 staff 会话 | toast 提交失败 |
| 403 | `buffet_required` / `location_too_far` | 未开台 / 超距 | 等待开台 / 距离提示 |
| 409 | `session_billing` | 结账中 | 账单提示 |
| 409 | `append_in_progress` | 同号仍在写单 | 短暂后重试（同号） |
| 429 | `rate_limited` | IP 限流 | 限流提示 |
| 5xx | `order_*_failed` 等 | 写库失败 | 提交失败；同购物车保留 `client_request_id` 重试 |

---

## 代码地图

| 职责 | 模块 |
|------|------|
| 菜单 UI + 唯一 submit | `components/menu/MenuOrderingController.tsx` |
| 提交按钮冷却倒计时 | `lib/use-submit-cooldown-remaining.ts`、`lib/order-submit-cooldown-client.ts` |
| 列表金色圆 + 数量胶囊 | `components/menu/MenuItemCard.tsx` |
| 抽屉 / 详情数量步进器 | `components/menu/CartQtyStepper.tsx` |
| 顾客菜单路由 | `app/[slug]/menu/page.tsx` |
| 加菜门禁（开台） | `lib/guest-table-ordering.ts` → `guestOrderingEnabled` |
| 购物车解析 + 服务端定价 | `lib/resolve-append-cart-items.ts` |
| append API（薄编排） | `app/api/restaurants/[slug]/orders/append/route.ts` |
| 提交幂等 | `lib/append-idempotency.ts` |
| 租户解析 | `lib/order-restaurant-context.ts` → `resolveOrderRestaurant` |
| 鉴权 / geo 门禁 | `lib/order-submit-gate.ts` → `verifyOrderAppendGate` |
| 合并读上下文 | `lib/append-write-context.ts` → `loadAppendWriteContext` |
| 写单 | `lib/append-write-batch.ts` → `writeAppendBatch` |
| 服务员代点鉴权 | `lib/staff-api-auth.ts` → `verifyOpenTableStaffAuth` |
| 活跃 session | `lib/table-session-open.ts` → `findActiveTableSession` |
| 入队 token | `lib/order-enqueue-token.ts` |
| 提交后入队（客户端） | `lib/auto-enqueue-station-tickets.ts` |
| 提交后反馈（顾客 vs 代点） | `lib/menu-order-submit-outcome.ts` |
| 入队 API | `app/api/restaurants/[slug]/station-tickets/auto/route.ts` |
| 档口分组入队 | `lib/station-ticket-enqueue.ts` |
| 会话上下文（SSR + boot + entry reconcile） | `lib/customer-session-context.ts`、`lib/use-customer-session-context.ts`、`lib/customer-menu-order-gate.ts` |
| 看板 → 菜单链接 | `lib/staff-routes.ts` → `waiterMenuHref` |
| 看板回跳路径（契约） | `lib/staff-routes.ts` → `waiterTableHref`、`resolveWaiterMenuReturnHref` |
| 代点回桌台新鲜度契约 | `lib/staff-assisted-return-sync.ts` |
| 桌台详情 client | `components/waiter/useWaiterTableDetail.ts` |
| 开台前置（另一管道） | [`buffet-open-table.zh.md`](buffet-open-table.zh.md) |

---

## 扩展新规则时

- **新的加菜前置条件**：只改 ⑥⑦（例如时段菜单），或 `guestOrderingEnabled`；**不要**新开第二条写单 API。
- **寿司轮次免费菜**：只改 `table-order-round` finalize → append 调用链；**不要**为顾客免费菜新开第二条 insert 路径。
- **新的鉴权角色**：只改 `openTableAuthFromRequest` / `OPEN_TABLE_AUTHORIZED_STAFF_ROLES`。
- **新的回跳来源**：在 `resolveWaiterMenuReturnHref` 增加允许前缀；**不要**在 `MenuPage` 硬编码路径。
- **合并语义变化**（例如按批次拆单）：只改 ⑨ 写单策略，保持 append 单出口。
