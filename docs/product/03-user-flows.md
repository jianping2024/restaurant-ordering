# 用户流程

> **状态**：阶段 3 已填充（2026-06-30）  
> **读者**：产品、开发、AI 代理

## 用途

描述核心业务流程的正常路径、异常路径、状态变化与验收标准。防止 AI 乱改状态机逻辑。

**状态图例**

- 会话：`table_sessions.status` → `open` | `billing` | `closed`
- 分单：`bill_splits.status` → `pending` | `confirmed` | `requested` | `paid` | `cancelled`
- 订单：`orders.status` → `pending` | `cooking` | `done`（由 items 推导）
- 订单行：`item_status` → `pending` | `cooking` | `done` | `voided`

---

## 1. 开台流程

### 使用角色

服务员（Waiter）、间接依赖自助餐配置的店主

### 正常流程

1. 服务员进入桌台详情 `/dashboard/waiter/[tableId]`
2. 选择自助餐类型（若餐厅有 active buffet）、录入**成人数**与**儿童数**
3. 点击「确认开台」→ `POST .../staff/waiter/buffet`（人数可为 0）
4. 服务端：`openTableSessionIfAbsent`（无会话则 `table_sessions.status=open`）→ 有人数变化时计价并写入/更新 `buffet_base`
5. 返回桌台详情；`guestOrderingEnabled` 变为 true（有 open session 即可加菜）

### 异常流程

| 情况 | 行为 |
|------|------|
| 人数与当前 active 自助餐完全一致 | no-op，不写库，返回 `unchanged: true` |
| 会话已 `billing` | 服务员自助餐变更被 `session_billing` 拦截 |
| 计价 RPC 失败 | 4xx/5xx，客户端回滚乐观 UI |
| 无自助餐配置 | 开台语义退化为仅创建 `open` 会话；**当前代码仍要求 buffet_base 才能点餐** |

### 状态变化

| 实体 | 变化 |
|------|------|
| `table_sessions` | 无会话 → 插入 `status=open` |
| `orders.items` | 新增或更新 `kind=buffet_base` 行 |
| 看板 | 桌位由空闲变为「用餐中」（有 buffet 或订单行） |

### 验收标准

- 开台前菜单页/加菜 API 返回不可点餐
- 开台后（有 open session）同桌可加菜；人数可后补
- 改人数仅动自助餐行，不动已有 menu 行厨房状态
- `A2C1` 与 `A3C0` 总人数相同但须重算（分项比较）

### 相关代码位置

`lib/buffet-open-table.ts`、`lib/buffet-order.ts`、`lib/table-session-open.ts`、`api/.../staff/waiter/buffet/route.ts`、`lib/guest-table-ordering.ts`

---

## 2. 点餐流程（首次进入菜单）

### 使用角色

顾客（扫码）、服务员（协助点餐 `from=waiter`）

### 正常流程

1. 打开 `/{slug}/menu?table_id=...`（服务员带 `from` / `return` 参数）
2. RSC 调用 `loadCustomerSessionContext` 注入首屏 session + 近期订单；客户端 `useCustomerSessionContext` 挂载后静默 reconcile
3. 条件满足（`open` 会话 + active `buffet_base`）→ 展示菜单、购物车。若店里配置了上架推荐菜，右列类目区下方出现推荐横滑海报轨（点进详情，不是左侧虚拟类目）
4. 顾客选菜、提交 → 进入「加菜流程」
5. 同桌其它已开菜单的手机：他人新下单后侧边飘窗（唯一 `CustomerMenuPeerFloats`；本机刚提交的批次不飘；约 10 秒渐隐）
6. 提交成功后底栏进入**已点态**；点「查看已点」→ `OrderedDrawer` 浏览已提交明细；「查看账单」→ 现有 `BillPage`

### 异常流程

| 情况 | 行为 |
|------|------|
| 未开台 | 门禁关闭，提示需开台（`buffetRequired`） |
| 会话 `billing` | 禁止点餐，提示去账单页 |
| 餐厅 `suspended_at` | 维护页 |
| 地理围栏超限 | 菜单可自由浏览；堂食顾客点下单 / 寿司送厨时校验（外带桌与员工代点不拦），失败/超距弹出交互式引导弹窗（支持重试、开启步骤指引与切回自动复检；超距主文案「请到店后再点餐」）；append / 寿司送厨服务端复核 |
| Demo | `isDemo` 跳过门禁 |

### 状态变化

浏览菜单本身不改变 DB；首次加菜才写 `orders`。

### 验收标准

- 三语菜单可切换，仅展示 `available=true` 菜品
- 未开台时无法提交订单
- `billing` 时菜单不可加菜

### 相关代码位置

`app/[slug]/menu/page.tsx`、`components/menu/MenuPage.tsx`、`components/menu/OrderedDrawer.tsx`、`lib/menu-page-footer.ts`、`lib/customer-menu-order-gate.ts`、`api/.../customer/session/route.ts`

---

## 2b. 寿司自助轮次点餐（`buffet_service_mode = sushi`）

> 完整契约：[`sushi-round-ordering.zh.md`](./sushi-round-ordering.zh.md)

### 使用角色

顾客（多设备同桌）；服务员代点 **不走**本流程

### 正常流程 — 免费菜

1. 扫码进入同一 `/{slug}/menu`（渲染 SushiMenuPage）
2. 免费菜（`price=0`）进购物车 → 下单写入同桌 **本轮篮子**（Realtime 同步）
3. 任意客人在核单点 **送厨本轮** → 本机确认 → 倒计时（默认 25s；期间仍可改篮）
4. 到点 finalize → **一次** append 写单 → **服务端**入队档口出品联 → 厨房
5. 桌级送厨冷却（默认 120s）：期间仍可点免费菜进下一篮；冷却结束才能再送厨

### 正常流程 — 收费菜

- 本地 cart → 即时 append；不进轮次、不等确认

### 异常流程

| 情况 | 行为 |
|------|------|
| finalize_failed | 锁篮，可重试 finalize；不可再改 lines |
| 超轮次上限 | `round_cap_exceeded`（默认 8×人数，仅免费菜；人数为 0 时为 `guest_count_required`） |
| 超整餐免费菜上限 | `per_person_limit_exceeded`（仅 `price=0` 且配了限量） |
| session `billing` / 关台 | round `closed`；禁止操作 |
| 并台 | 来源 round 在 merge RPC **同事务** `closed`，未送厨篮子作废不合并；目标 round 不动 |
| 转台 | session 不变；round.table_id 在 transfer RPC **同事务**更新 |

### 验收标准

- Classic 店无轮次 UI
- 倒计时到点自动送厨；成功后档口有出品联任务（或后厨档口走备餐出票）
- 收费菜与免费轮次可并行
- 转台/并台后无「桌已变、round 仍挂旧桌/旧 session」半截状态（见契约 §11.1）

---

## 3. 加菜流程

### 使用角色

顾客、服务员（同一 append API）

### 正常流程

1. `POST .../orders/append` 携带 `table_id`、购物车 items
2. 校验：活跃会话 `open`、地理围栏（仅堂食顾客流）、rate limit、`guestOrderingEnabled`
3. `resolveAppendCartItems` 服务端解析价格、校验 `available`
4. 合并入同会话已有订单或新建 `orders` 行；`deriveOrderStatusFromItems` 更新订单 status
5. 触发出品联入队 `station_ticket`（`station-ticket-enqueue`）

### 异常流程

| 情况 | HTTP / 错误码 |
|------|----------------|
| 菜品下架 | `menu_item_unavailable` |
| 会话非 open | 拒绝加菜 |
| 限流 | 429 `rate_limited` |
| 乐观锁冲突 | 409 `conflict`（更新已有订单时） |

### 状态变化

| 实体 | 变化 |
|------|------|
| `orders` | 新建或 items 合并；status 可能 `pending`→`cooking` |
| `orders.items[]` | 新增 menu 行，`item_status=pending` |
| `print_jobs` | 新增 `station_ticket`（pending） |

### 验收标准

- 价格以服务端为准
- 加菜后厨房看板可见新行
- 有打印代理时出品联入队

### 相关代码位置

`api/.../orders/append/route.ts`、`lib/resolve-append-cart-items.ts`、`lib/station-ticket-enqueue.ts`、`lib/order-status.ts`

---

## 4. 退菜流程

### 使用角色

后厨（Kitchen void）、楼面（Dashboard `/dashboard/waiter`：**前台 / 收银员** 菜单减菜）。**服务员**（同一 Dashboard 看板，角色无减菜能力）不可菜单减菜；自助餐改人数仍走 buffet API。

### 正常流程（后厨）

1. 厨房看板点击菜品 → 标为 `voided`
2. 弹出 `VoidItemReasonDialog` 必填原因
3. `patchStaffOrderItemsClient` 更新 items → `persistOrderItemsUpdate` 重算订单 status
4. 写审计 `ITEM_DELETED` / 异常操作记录（按原 `item_status` 定风险等级）

### 正常流程（楼面减数量）

1. `/dashboard/waiter` 桌台详情对 `pending`/`cooking` 行点击减号（**无确认弹框**）
2. `POST .../decrement-item`；qty>1 减 1；qty=1 直接取消行（服务端默认 `qty_adjustment`）
3. `decrementOrderItemWithAudit` 持久化（减至 0 写 `void_reason`，不进异常队列；楼面减菜写 `ITEM_QTY_DECREMENTED` 操作记录）

权限由 `lib/order-item-decrement/decrement-policy.ts` 统一判定：需 `orders.menu_decrement` 能力；默认前台/收银/店主员工预设有，服务员/厨房预设无。

### 异常流程

| 情况 | 行为 |
|------|------|
| `done` 状态行（厨房） | 仍可 void，风险 HIGH |
| 自助餐基准行 | 不可 decrement（`buffet_line`）；改人数走 buffet API |
| 服务员菜单减菜 | API `403 menu_decrement_not_allowed`；UI 不显示减号 |
| `billing` 会话 | 楼面/服务员菜单变更被拦截 |
| 缺少 void 原因（楼面减至 0） | 服务端默认 `qty_adjustment` |

### 状态变化

| 实体 | 变化 |
|------|------|
| `orders.items[].item_status` | → `voided` |
| `orders.status` | 由 `deriveOrderStatusFromItems` 重算 |
| `abnormal_operations` | 后厨 void 可能新增 `ITEM_DELETED`；楼面减至 0 不写入 |
| `operation_logs` | 后厨 void：写入；楼面减菜：写 `ITEM_QTY_DECREMENTED` |

### 验收标准

- 后厨 void 行不再计入厨房 relevant 列（或显示 voided）
- **后厨**退菜须留原因；done 行退菜进异常队列
- **楼面**减至 0 自动记 `qty_adjustment`，无需弹框
- 订单 total 随 void 更新

### 相关代码位置

`components/waiter/WaiterTableDetail.tsx`、`lib/order-item-decrement/decrement-policy.ts`、`lib/order-item-void/*`、`api/.../decrement-item/route.ts`、`lib/audit/*`

---

## 5. 修改人数流程（自助餐）

> 指自助餐**成人/儿童数**调整，非分单消费者人数。

### 使用角色

服务员

### 正常流程

1. 已开台桌台，调整成人/儿童 Stepper
2. 客户端 `isBuffetGuestCountsUnchanged` → 有变则 `POST .../staff/waiter/buffet`
3. 服务端重算 `buffet_base` 金额；**不修改**已有 menu 行

### 异常流程

| 情况 | 行为 |
|------|------|
| 人数未变 | 客户端 toast，不发请求；服务端 no-op |
| `billing` | 409 `session_billing` |
| 冲突 | 409，客户端 refresh 详情 |

### 状态变化

仅 `orders` 中 `buffet_base` 行 qty/金额变化；会话保持 `open`。

### 验收标准

- 改人数后自助餐金额变、已点菜品归属与厨房状态不变
- 分项人数比较（非总人数）

### 相关代码位置

`lib/buffet-order.ts`（`isBuffetGuestCountsUnchanged`）、`lib/buffet-open-table.ts`、`WaiterTableDetail` 自助餐面板

---

## 6. 换桌流程（转台 / 并台）

### 使用角色

服务员

### 正常流程 — 转台（transfer）

1. 来源桌有活跃会话；目标桌**无**活跃会话
2. `POST .../staff/waiter/tables/action` `{ action: 'transfer', from_table_id, to_table_id }`
3. RPC `transfer_table_session`：会话、订单、`display_name` 快照迁至目标桌

### 正常流程 — 并台（merge）

1. 来源桌与目标桌**均有**活跃会话，且 `table_id` 不同
2. 来源桌与目标桌均**非**待结账（`billing` 或无 `bill_splits.requested`）
3. 同上 API，`action: 'merge'`
4. RPC `merge_table_sessions`：来源订单挂到目标 `session_id`；来源会话 `closed`，`closed_reason=merged`

### 正常流程 — 同行组一键合并

1. 看板同行组组头「一键合并」：只取组内展示序中状态为用餐中的桌；目标 = 第一张用餐中桌
2. 用餐中不足两桌 → 提示不需要合并
3. 确认弹窗放大目标 `display_name` 后，对其余用餐中桌依次调用同上 merge API
4. 成功后将来源桌 `remove` 出组；待结账等未参与桌保留；不因合并本身 dissolve 整组（移出后若已无成员则自动解散）

### 异常流程

| 情况 | 行为 |
|------|------|
| 来源桌在任一同行组 | 详情禁用转台/并台（不在 action API 层拒绝） |
| 并台目标在同行组 | 目标列表排除组内桌（看板本地 + `action-targets`） |
| 来源桌或目标桌待结账 | 409 `session_billing`；并台目标列表不含待结账桌 |
| 目标桌不符合前置条件 | RPC 失败 400 |
| 相同桌 | `invalid_tables` |

### 状态变化

| 操作 | 会话 | 订单 |
|------|------|------|
| 转台 | 同 session_id，换 `table_id` + `display_name` | 更新 table 快照；寿司 round 同事务改 `table_id`（§2b / 契约 §11.1） |
| 并台 | 来源 closed；目标保留 | 订单改挂目标 session；寿司来源 round 同事务 `closed`、未送厨篮子作废 |

### 验收标准

- 转台后看板来源空、目标显示原订单
- 并台后仅目标桌有活跃会话、账单流合并
- 小票/看板显示目标桌 `display_name`

### 相关代码位置

`api/.../staff/waiter/tables/action/route.ts`、`lib/waiter-table-occupancy.ts`（目标筛选）、`lib/table-party-one-click-merge.ts`、`WaiterBoardPartySections`、`docs/table-transfer-merge-plan.zh.md`

---

## 7. 结账流程

### 使用角色

顾客（呼叫结账）、收银员/前台/店主（确认收款）；服务员不进结账台（恢复点餐 / 关台仅前台·收银桌台能力）

### 正常流程

```text
顾客账单页配置分单
  → 整桌 / 均摊：POST .../checkout/request
      → bill_splits.status = requested；table_sessions.status = billing
  → 按菜：POST 个人呼叫（一机一人一票）
      → 本机票锁定；会话保持可点（他人仍可点菜/认领）；不因本票进入整桌 billing
前台结账台队列展示（仅 /dashboard/checkout 列表+详情）
  → 可选：apply-discount（折扣+原因）
  → 逐人 POST .../checkout/confirm-payment（confirm_bill_split_payment RPC；可带 client_request_id）
  → session_collected_payments 记账；result 行标 paid
全员付清 → RPC 关台：session closed；bill_splits.status = paid
  （客人手机停在已结清面；仅点底栏「返回点单」才回菜单）

前台 / 收银员桌台详情（Dashboard 看板，会话 `open`、未呼叫结账；**服务员同路由但无关台按钮**）
  → 「呼叫结账」（`quick_table_close` 关且有 `tables.checkout_close`）：`checkout/ensure-entry` 生成/沿用结账单 → 进结账页收款 → 最后一笔收款自动关台；总账单按「打印账单」开关自动打印
  → 「关台结账」（`quick_table_close` 开且有 `tables.checkout_close`）：确认后 settled 关台；与「打印发票」互斥；顾客手机仍可呼叫结账；员工 ensure-entry 不可用
  → 「关台」（强制关台）：有 `tables.force_close` 即显示并可关（默认前台/店主；收银勾选后同样生效）；`closed_reason` 按角色记 `*_forced` 仅作审计
```

### 异常流程

| 情况 | 行为 |
|------|------|
| 会话已 `billing` 再次 request | 409 `session_billing`（须先恢复或完成） |
| 空会话结账 | `empty_session` |
| 开台人数为 0 | 呼叫结账放行；**堂食**结账台进详情且本店有自助餐套餐时弹「开台人数为 0，是否确认？」；确认仍收款，或调整人数后刷新结账单。**外卖**会话不弹（人数固定为 0、不按人数收费） |
| 同行组内成员数 > 1 | 400 `party_merge_required`；账单页琥珀警示「请呼叫服务员并桌」；「呼叫结账」禁用；组内仅剩 1 桌（或不在组）才可成功 |
| 分单金额校验失败 | 400 `amount_mismatch` 等 |
| 已有收款后改分单 | `validateCheckoutContinuation` 409 |
| 整桌已付清 | 禁止 `resume-ordering`（`whole_table_paid`） |
| 强制关台 | 见关台流程：`bill_splits`→`cancelled`，订单保留，session `closed`（强制 reason，不计营业额） |
| 并发双人收款 | RPC 原子 + 409 `already_paid` |

### 状态变化

| 阶段 | 会话 | 分单 | 收款 |
|------|------|------|------|
| 整桌/均摊呼叫 | `open`→`billing` | →`requested` | — |
| 按菜个人呼叫 | 保持可点（不锁桌） | `requested`（桌级：有未付呼叫票或员工接管） | — |
| 部分收款 | 整桌/均摊：`billing`；按菜：仍可点 | `requested`，result 部分 `paid` | 写入 collected_payments |
| 恢复点单（整桌/均摊） | `billing`→`open` | 按模式保留/撤销（见 resume 规则） | **不删除**已收台账 |
| 按票解锁（按菜） | 不变 | 该票退回可编辑；会话脚不放「恢复点单」 | **不删除**已收台账 |
| 全部付清 | →`closed` | →`paid` | 完整 |
| 强制关台 / 关台结账 | →`closed` | 未付→`cancelled` | 已收保留（关台结账写 settled 快照） |

### 验收标准

- 开台人数为 0 时仍可呼叫结账进入 `billing`；**堂食**结账台进该单详情弹出人数确认（有自助餐套餐时）；**外卖**不弹
- 同行组内多桌时：底栏并桌提示，「呼叫结账」禁用；并桌/移出后只剩一桌（或不在组）才可呼叫成功
- 呼叫结账后菜单不可加菜；结账中可在结账台改开台人数（`intent=save`）
- 结账台「待收」= 折后应收 − 已收合计
- 部分收款后恢复点餐：已收款项不丢失
- 全员付清后会话关闭、桌位可接新客

### 相关代码位置

`components/menu/BillPage.tsx`、`CheckoutRequestsManager.tsx`、`lib/checkout-request-server.ts`、`lib/checkout-confirm-payment.ts`、`api/.../checkout/*`、`lib/resume-table-session-ordering.ts`、`docs/checkout-dashboard-ui.zh.md`、`docs/checkout-resume-ordering.zh.md`

---

## 8. 打印流程

### 使用角色

系统（自动）、前台（手动打印账单）、打印代理（执行）

### 正常流程

```text
触发源：
  加菜 → station_ticket 自动入队
  呼叫结账 → pre_bill 自动入队（`checkout-request-server`，受 bill_receipt_print 开关）
  前台桌台详情「打印预结单」 → pre_bill 手动入队（`staff_manual`，不受开关限制；仅前台可见）
  确认某人收款 → split_payment 自动；全员付清 → final 自动（同上开关）
  手动「打印账单」/ 历史重打 → checkout_bill（不受开关限制）
  （业务三类 vs 四种 receipt_variant：见 docs/technical/04-printing.md §3.1）
代理：
  配对 claim JWT → GET pending-jobs（服务端 claim→processing）→ 打印 → PATCH done/failed
```

### 异常流程

| 情况 | 行为 |
|------|------|
| 无配对代理 | 跳过或仅 HTML `window.print` 兜底 |
| 打印失败 | `print_jobs.status=failed`，Dashboard 可 retry |
| 任务过期 | ~10 分钟过期清理 |
| 设备吊销 | JWT/RLS 拒绝（须 P0 验收） |
| `bill_receipt_print=false` | 跳过 **自动** pre_bill/split_payment/final 入队；前台手动预结与手动 `checkout_bill` 仍可入队 |

### 状态变化

`print_jobs`：`pending`→`processing`→`done`|`failed`。**不改变**订单/会话状态。

### 验收标准

- 加菜后厨房联入队（有代理且路由配置正确）
- 打印成功不推动订单 status
- 纸面桌名为 `display_name`，无 UUID

### 相关代码位置

`lib/station-ticket-enqueue.ts`、`lib/order-receipt-enqueue.ts`、`lib/checkout-request-server.ts`、`api/print-agent/*`、`apps/print-agent/`、`docs/print-agent-flow.zh.md`

---

## 9. 按人分单流程（均摊 even）

### 使用角色

顾客（主）、服务员协助

### 正常流程

1. 账单页 `/{slug}/bill` 选择「均摊」
2. 录入消费者姓名列表（人数 N）
3. 系统按总额均分（向下取整到分，余数按规则分配）生成 `result[]`
4. `validateBillSplit` 校验总额匹配
5. 确认 → `checkout/request` → 进入结账流程

### 异常流程

| 情况 | 行为 |
|------|------|
| 人数为 0 | 校验失败 |
| 金额合计≠消费总额 | `amount_mismatch` |
| 已有部分收款后改人数 | 分单模式锁定 |

### 状态变化

`bill_splits.split_mode=even`；`persons` 含姓名；`result` 各行 amount。

### 验收标准

- 各人应付之和 = 会话消费总额（±0.01€）
- 结账台按人展示「本次应收」

### 相关代码位置

`components/menu/BillPage.tsx`、`lib/bill-split-validate.ts`、`lib/checkout-split-math.ts`

---

## 10. 按菜分单流程（by_item）

### 使用角色

顾客（主，一机一人一票）；职员台代分/收款

### 正常流程（客人手机）

1. 账单页选择「按菜」
2. 池行与账单明细一致：**有金额的合并行**（€0 不上屏、不进池）
3. 填一次名字（必填，未填时底栏主按钮变「填写名字」并滚回名字栏）；每道菜点份量按钮 +1 / +1/2…+1/5 认领（可「剩下的 €X 都算我」）；他人认领只读可见
4. `guest-claim` / `bill-split-by-item` 算本票金额；不必分完整池即可呼叫
5. 呼叫 → 个人呼叫 API：锁本机票 + 本机加菜；**不锁整桌**
6. 付清本票后本机可开新票续点；名字预填允许改

### 正常流程（职员台）

1. 结账详情按菜工作台：人轨 + 池 + 当前人份额（串行下一未付票；无「+添加人员」）
2. 确认收款定稿见 [`by-item-collect-payment.zh.md`](./by-item-collect-payment.zh.md)
3. 会话脚**不**放「恢复点单」；份额区票级按钮文案仍是「恢复点单」（解锁未收款票）

未提交前，三种分单草稿写入本机 `localStorage`（按 `restaurantId+sessionId`）；客人刷新后本地未付可恢复，已锁票以服务端为准。

### 异常流程

| 情况 | 行为 |
|------|------|
| 本票超额 / 重名未付 | 标红不可呼叫 |
| 本票空份额 | 拒绝呼叫 |
| 员工解锁后 | 本机回到可编辑；可再点、再呼叫 |
| 已付票 | 只读；同人续消费 → **新开一票**（可同名） |
| 新加菜 | 进池供未占用手机/员工分配；不得改写已付票 |

### 状态变化

`split_mode=by_item`。票身份优先 `party_id`。桌级 `requested` = 有未付呼叫票或员工接管（`staff_checkout_requested_at`）。

### 验收标准

- 一机一人一票；呼叫不锁他人点单
- 池分完时各人金额之和 = 消费总额；池未分完可挨个收款（`allow_partial_by_item`）
- 已付票金额不被后一次确认改写（含 1¢）
- 客人底栏无「恢复点单」/「刷新页面」；付清关台后停在已结清面
- 续结规则与 `checkout-split-continuation.ts` / [`../guest-individual-checkout.zh.md`](../guest-individual-checkout.zh.md) §15 一致

### 相关代码位置

`lib/bill-split-by-item.ts`、`lib/guest-claim.ts`、`lib/checkout-by-item-collect.ts`、`lib/bill-split-by-item-lines.ts`、`lib/bill-split-local-draft.ts`、`components/menu/GuestClaimPanel.tsx`、`GuestBillBottomDock`、`components/dashboard/checkout/StaffByItemSplitWorkbench.tsx`、`lib/checkout-split-continuation.ts`

---

## 11. 经营分析查看流程

### 使用角色

店主（Owner only）

### 正常流程

1. 打开 `/dashboard/value-analytics`
2. 选择 按日 / 按周 / 按月 / 按季 / 按年（同一日期窗口）
3. `GET /api/analytics/value-overview?range=…`（日表历史 + 当日现算；懒轧账仅近 7 天有关台日）
4. `GET /api/analytics/menu-item-consumption?grain=month|quarter|year&period=…&sort=desc|asc&page=&page_size=`（该自然月/季/年窗口；唯一来源 `analytics_daily_menu_item_consumption` + 当日现算；选项从最早有日统计起）
5. 展示：区间 KPI、营业额/客流趋势；菜品销量排行（月/季/年选择器 + 点名次正反序 + 分页；不做 Top10，今日热销只在数据概览）

### 异常流程

| 情况 | 行为 |
|------|------|
| 非 owner | 403 / 重定向 |
| 查询超限 | `query_limit_exceeded` |
| 无符合条件会话 | 空图表；缺日按 0 |

### 状态变化

只读展示；日经营表由服务端封账/回填写入，不经关台热路径。

### 验收标准

- 仅统计 qualifying closed session；归属日 = Lisbon `opened_at`（开桌日）
- 历史读 `analytics_daily_restaurant_stats`（无营业不写行）；当天现算；懒轧账仅近 7 天有关台日
- 菜品销量唯一读 `analytics_daily_menu_item_consumption`（全天全菜；与日经营表同次轧账）+ 当日现算；grain 仅 month|quarter|year（真自然周期窗，从最早日统计起可选）；`sort` 正反序绝对名次列表分页
- 客户端按粒度缓存 overview；周/月/季/年从首个有数周期起展示
- 增值页不做 Top10/`topItems`（今日热销只在数据概览）

### 相关代码位置

`components/dashboard/ValueAnalyticsPageClient.tsx`、`lib/analytics/analytics.service.ts`、`lib/analytics/daily-stats.ts`、`api/analytics/value-overview/route.ts`

---

## 流程总览

```text
开台(open) → 点餐/加菜 → [可选: 转台/并台]
                ↓
         配置分单 → 呼叫结账(billing, requested)
                ↓
    确认收款(部分/全部) ←→ 恢复点餐(open)
                ↓
         全员付清 → 关台(closed, paid)
```

## 相关文档

- 业务规则：[`04-business-rules.md`](./04-business-rules.md)
- 关台：[`../table-session-close.zh.md`](../table-session-close.zh.md)
- 结账并发：[`../checkout-confirm-payment-race.zh.md`](../checkout-confirm-payment-race.zh.md)
