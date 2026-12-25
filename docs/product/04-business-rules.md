# 业务规则

> **状态**：阶段 3 已填充（2026-06-30）  
> **读者**：产品、开发、AI 代理

## 用途

集中定义状态规则、数据口径与异常处理边界。**代码变更涉及下列规则时，须同步更新本文档。**

---

## 1. 桌位状态规则

### 数据事实

- `restaurant_tables` **无**独立 `status` 列；桌位仅有 `display_name`、`sort_order`、`deleted_at`
- 活跃餐次：`table_sessions` 中 `status IN ('open','billing')` 且同一 `(restaurant_id, table_id)` 最多一条（`uniq_active_table_session`）

### 展示状态（推导）

| 看板表现 | 判定条件 |
|----------|----------|
| 空闲 | 无活跃 `open` 会话 |
| 用餐中 | 活跃 `open` 会话（可尚未录人数或加菜） |
| 待结账 | 存在 `bill_splits.status='requested'` 或会话 `billing` |
| 已删除 | `restaurant_tables.deleted_at IS NOT NULL`，不参与新业务 |

### 硬规则

1. **`table_id`** 为稳定 UUID；**`display_name`** 为唯一纸面桌名（1–16 字符）
2. **禁止**恢复 `table_number` 或纸面打印 UUID
3. 订单/分单/打印 payload 须同时带 `table_id` + `display_name` 快照
4. 转台/并台/关台须原子 RPC，禁止只改 `table_sessions` 一行
5. **并台**：来源桌与目标桌均不得处于待结账（与看板 `checkout` 判定一致）；目标选择列表不展示待结账桌；API 双端校验，禁止并入或并出结算中会话
6. **停用桌位（软删）**：须 `PasswordConfirmDialog` 输入当前登录密码；服务端 `verifyStaffPassword` 通过后才执行；支持 `table_ids` 批量（整批原子：任一桌有 `open`/`billing` 会话则全部不删）
7. **桌位设置保存**：仅提交有改动的桌位（桌号 / 座位范围）；服务端在合并后校验全店 `display_name` 唯一；新增、停用桌位仍走独立 API

### 相关代码

`lib/restaurant-tables.ts`、`lib/waiter-table-occupancy.ts`、`lib/table-checkout-pending.ts`、`docs/restaurant-tables-design.zh.md`

---

## 2. 订单状态规则

### 订单级 `orders.status`

| 值 | 含义 |
|----|------|
| `pending` | 厨房相关行均为 pending，或全 void 后的空厨房列 |
| `cooking` | 至少一行 `cooking` 或 `done`，且未全部完成 |
| `done` | 厨房相关行均为 `done` 或 `voided`；或仅含 buffet_base |

### 推导规则（`deriveOrderStatusFromItems`）

1. **厨房相关行** = 非 `buffet_base` 的 menu 行（`kitchenRelevantItems`）
2. 无厨房行但有 `buffet_base` → 订单 `done`（厨房列不展示）
3. 厨房行全 `voided` → 订单 `pending`
4. 厨房行全 `done|voided` → 订单 `done`
5. 存在 `cooking` 或 `done` → 订单 `cooking`
6. 否则 → `pending`

### 硬规则

- 订单 status **不得**与 items 手动脱节；持久化前须 `deriveOrderStatusFromItems`
- `orders.items` 为 JSONB 真相源；`total_amount` 须与有效行一致
- 订单绑定 `session_id`、`table_id`、`display_name` 快照

### 相关代码

`types/index.ts`、`lib/order-status.ts`、`lib/order-items.ts`

---

## 3. 菜品状态规则

### 菜单侧（`menu_items`）

| 字段 | 规则 |
|------|------|
| `available` | `true` 可加菜；`false` 顾客不可见/不可点 |
| `active`（分类） | 分类层级控制 |
| 推荐 | 仅 `menu_recommended_items` 有序 id；顾客可见 = 策展 ∩ `available`；空则隐藏「推荐」节 |

### 订单行侧（`orders.items[]`）

| `item_status` | 含义 |
|---------------|------|
| `pending` | 已下单 / 待厨房处理 |
| `cooking` | 备餐中 |
| `ready` | 已出餐（开了后厨的档口；见档口大屏方案） |
| `done` | 已上桌（开了后厨时由楼面「上桌」写入；语义以档口方案为准） |
| `voided` | 已退菜 |

> **档口后厨大屏（已锁定）**：状态流转、备餐出票、自动已出餐（**展示计算、不写库**）、上桌、大屏编排、当日检索与厨房补单 → [`station-kitchen-screens.zh.md`](./station-kitchen-screens.zh.md)。未开后厨的档口/菜保持历史行为（下单自动出品联；多端不强制进度 UI）。

### 推导与兼容

- 旧数据无 `item_status` 时，按订单 `status` fallback（`normalizeOrderItemStatus`）
- 旧数据无 `ready`：到期展示与懒晋升规则见档口方案 §4
- `kind=buffet_base` 为自助餐人头行，服务员不可 decrement

### 硬规则

- 退菜必须 `voided` + 原因；**后厨不可退菜**（减餐仅 `orders.menu_decrement`）
- void 行不参与分单金额加总（过滤 voided）
- 厨房侧不再提供 void；楼面减 `done`/`ready` 行的风险规则以实现时审计为准

### 相关代码

`lib/order-item-void/*`、`lib/resolve-append-cart-items.ts`、`components/kitchen/KitchenScreenBoard.tsx` / `KitchenStationPane.tsx`（档口大屏；退菜仅楼面）

---

## 4. 今日菜单规则

### 定义

**「今日菜单」= 当前时刻 `menu_items.available === true` 的菜品集合。**

- **不是**按自然日自动重置的日结菜单
- **不是**独立「今日菜单」表或计划任务

### 行为

| 操作 | 效果 |
|------|------|
| 店主下架（`available=false`） | 立即从顾客菜单消失；append 拒绝 |
| 重新上架 | 立即恢复可点 |
| 删除菜品 | 软逻辑删除或 unavailable，历史订单仍保留名称快照 |

### 硬规则

- 加菜价格与可点性以 **append 时服务端查询** 为准
- 下架不影响已在订单中的行（除非 void）

### 寿司自助（`buffet_service_mode = sushi`）

**完整契约**：[`sushi-round-ordering.zh.md`](./sushi-round-ordering.zh.md)

#### 业态与页面

- 餐厅业态：`restaurants.buffet_service_mode` = `classic` | `sushi`（**仅 Ops** 开店必选 / 餐厅详情可改；店内 Dashboard **不展示、不可改**；默认 classic）
- 功能设置「寿司同桌轮次」整卡：仅 `sushi` 业态展示；`classic` 不展示，保存与 `PATCH /api/restaurant/features` 均不写入该组字段（库内已有值保留）
- On-prem：认领快照与 check-in 同步该字段到本机营业库
- 顾客 URL **不变**（`/{slug}/menu`）；`sushi` 渲染 **SushiMenuPage**（轮次 UI），`classic` 渲染 **ClassicMenuPage**

#### 免费菜 vs 收费菜

- **免费菜**：`menu_items.price = 0` — 参与同桌轮次合单 + 送厨确认（功能设置可关轮次则退化为立即 append）
- **收费菜**：`price > 0` — **不进轮次**、不计轮次份数上限、不受整餐免费菜 per-dish 限量；即时 `orders/append`

#### 整餐免费菜限量（仅 `price = 0`）

- 菜品须同时配置 `per_person_qty_limit` + `over_limit_unit_price`（成对；缺一则该菜无整餐限量）
- 免费额度 = 每人限量 ×（成人+儿童，多套餐求和）；人数为 0 时不可成功下单免费限量菜
- 客人：不可超过免费额度（**进本轮篮即硬拦**，与送厨 append 同一规则）；员工代点可超额（交互见下）
- 计数：本餐该菜未作废总份数 +（寿司轮次）本轮篮内该菜份数；void/减份释放额度；多机写篮 session 级串行。细则见 [`sushi-round-ordering.zh.md`](./sushi-round-ordering.zh.md) §2.3

#### 同桌轮次（`sushi` + 功能设置开启）

- 免费菜写入 `table_order_round_lines`；行身份 `(菜, guest_client_id, note)`——同备注合并、不同备注分行；菜卡数量只表示购物车草稿，本轮编辑在核单（`CartQtyStepper`）。细则见 [`sushi-round-ordering.zh.md`](./sushi-round-ordering.zh.md) §12 / §12.1
- 任意客人可 **发起送厨** → 倒计时到点 finalize（投票/暂缓已取消，见轮次契约）
- 送厨成功 → session 级送厨冷却（默认 120s；只拦再送厨，不拦点免费菜进下一篮）；仍走唯一 `orders/append`
- 员工代点：**绕过**轮次与确认，即时 append
- **转台 / 并台**：须在既有 `transfer_table_session` / `merge_table_sessions` **同一事务**内处理 round（转台改 `table_id`；并台来源 round `closed`、未送厨篮子作废不合并）。详见 [`sushi-round-ordering.zh.md`](./sushi-round-ordering.zh.md) §11.1

#### 员工代点超额（整餐限量）

- 可超过免费额度；下单**不拆价**（一律菜单价落库）；加车/提交须提示超额份数与单价
- 第一次跨过免费额度时确认；已在超额区内再加份仅提示；提交时若车内仍有超额再汇总确认

#### 计费与关台

- **计费投影（读）**：从「订单原始行 + 行上限量快照 + 当前人数」派生免费/收费份；下单时快照写入订单行
- **关台结账落账（`quick_table_close`）**：写入 `table_sessions.settled_payable_amount`；**不**改 `orders.items`；与收款台账路径互斥
### 相关代码

`components/dashboard/MenuManager.tsx`、`lib/resolve-append-cart-items.ts`、`lib/sushi-buffet-limits.ts`（实现须对齐 `price=0` 门槛）；轮次见 `docs/product/sushi-round-ordering.zh.md` §16

---

## 5. 退菜规则

### 操作入口

| 入口 | 允许状态 | 须原因 |
|------|----------|--------|
| 后厨大屏 | — | **禁止退菜**（只备餐/出餐/上桌） |
| 前台 decrement | `pending`/`cooking` | 减至 0 时自动记 `qty_adjustment`（无需弹框） |
| 收银员 decrement | `pending`/`cooking` | 同前台 |
| 服务员 decrement | — | **禁止**（菜单减菜仅楼面有权限角色；自助餐改人数走 buffet API） |
| 强制关台 | 不 void 订单 | 关台原因 / 异常标记 |

### 风险等级（`riskLevelForVoidedItem`）

| 原 `item_status` | 风险 |
|------------------|------|
| `pending` | LOW |
| `cooking` | MEDIUM |
| `done` | HIGH |

### 审计

- **楼面**（前台 / 收银员）decrement 减至 0 写 `void_reason`（reason 默认 `qty_adjustment`），写 `ITEM_QTY_DECREMENTED` 操作记录，不进异常队列
- 后厨大屏**不**写退菜审计（无退菜入口）

### 硬规则

- 自助餐 `buffet_base` 行不可通过 decrement 删除（须改人数流程）
- `billing` 会话下楼面不可 decrement
- decrement / void 后必须重算 `orders.status` 与 `total_amount`
- 后厨不可退菜（减餐仅楼面有权限角色）

### 相关代码

`lib/order-item-decrement/decrement-policy.ts`、`lib/order-item-void/decrement-order-item.service.ts`、`lib/abnormal-operations.ts`

---

## 6. 结账规则

### 会话状态

| 状态 | 允许操作 |
|------|----------|
| `open` | 加菜、配置分单、首次呼叫结账（不因开台人数为 0 拦截） |
| `billing` | 确认收款、折扣（无收款前）、恢复点餐、强制关台；**禁止**加菜、转台、并台；结账台可 `intent=save` 改开台人数（不加菜） |
| `closed` | 只读历史 |

### 分单状态机

```text
pending / confirmed ──(顾客确认分单)──→ requested
requested ──(逐人收款)──→ result[].paid=true
requested ──(全员付清 RPC)──→ paid（整单）
pending|confirmed|requested ──(强制关台)──→ cancelled
```

- **队列定义**：`bill_splits.status='requested'` 驱动结账台与 nav badge
- **呼叫结账 RPC** 同时将 `table_sessions.status` 设为 `billing`
- **开台人数**：呼叫结账（`checkout/request` / 按菜个人呼叫 / 员工 ensure-entry）**不再**因成人+儿童为 0 返回 `guest_count_required`。**堂食**结账台进入详情且本店有自助餐套餐、人数为 0 时，弹「开台人数为 0，是否确认？」；确认后本单本次不再弹；选调整人数则结账中可改人数并刷新结账单。**外卖**会话（开台渠道 `takeaway`）不弹、不进调整人数（开台人数固定为 0、不按人数收费）
- **同行组前置**：本桌若在同行组且组内成员数 > 1，则 `party_merge_required`；账单页提示先并桌并禁用「呼叫结账」；不在组或组内仅剩 1 桌时可呼叫

### 收款规则

按菜确认收款步骤与硬规矩以定稿 [`by-item-collect-payment.zh.md`](./by-item-collect-payment.zh.md) 为准。摘要：

1. **本次应收（按菜）** = 该票折后应付 − 该票已收台账；**不要**与摘要待收取较小
2. **摘要待收** = 折后应收合计 − 已收台账合计（整桌视角，不夹断单票）
3. **按菜 person_index** = `bill_splits.result` 创建顺序下标（禁止按名字排序后的下标收款）；票身份优先 `party_id`
4. **确认收款**认弹窗金额；只核/只写当前票；禁止整桌重算改写其它票（尤其已付票）；职员按菜 upsert 带 `allow_partial_by_item`
5. **已付票**金额冻结（`locked_amount` / `result.paid` 后 merge 保留原 amount）；禁止往已付票叠菜（续消费新开票）
6. 确认收款走 `confirm_bill_split_payment` RPC（原子、防并发）
7. 有收款记录后：**禁止**丢失 `session_collected_payments`；折扣通常禁用
8. 按菜池未分完可挨个收款；**池分完**时各人合计必须等于消费总额
9. **付款方式**仅 `CASH` / `MULTIBANCO` / `MIXED`；混合拆额唯一落点 `payment_lines`；预结/账单税汇总与免责句、人头费 IVA、FS/FT 门槛见定稿 [`collect-payment-receipt-iva.zh.md`](./collect-payment-receipt-iva.zh.md)

### 折扣

- `apply-discount` 写 `bill_splits.discount_rate` + 原因
- 折扣率 ≥10% MEDIUM、≥30% HIGH 异常风险
- 须记 `DISCOUNT_APPLIED` 审计

### 恢复点单 / 按票解锁

| 分单模式 | 入口 | 零收款 | 有收款 |
|----------|------|--------|--------|
| `whole_table` | 结账详情会话脚「恢复点单」→ `resume_table_session_ordering` | 可取消整桌计划 | 保留分单与已收；整桌已付清 → `whole_table_paid` 禁用 |
| `even` | **会话脚不放「恢复点单」**（`resumeCheckoutBlockReason` → `even_session`；`omitsSessionResumeOrdering`） | — | — |
| `by_item` | **会话脚不放「恢复点单」**（`resumeCheckoutBlockReason` → `individual_session`）。份额区票级按钮文案仍是「恢复点单」，走解锁票 API | 未付票可退回可编辑 | 已付票不可解锁；锁定已付份额 |

- 整桌已付清 → 禁止会话恢复（`whole_table_paid`）
- 客人手机**无**「恢复点单」；加菜须员工解锁本机票（或付清后开新票）

### 关台（付清 vs 强制）

| 路径 | 条件 | 结果 |
|------|------|------|
| 正常付清 | RPC `should_close_session` | `paid` + session `closed` |
| 强制关台 | `confirm_close: true` | 未付 split→`cancelled`；订单**保留**；session `closed`（强制 `closed_reason`） |

### 相关代码

`lib/checkout-request-server.ts`、`lib/checkout-confirm-payment.ts`、`lib/checkout-split-continuation.ts`、`supabase/migrations/*checkout*rpc*.sql`、`docs/table-session-close.zh.md`

---

## 7. 打印规则

### 账单三类（产品）与四种 variant（实现）

| 产品说法 | `receipt_variant` | 自动/手动 |
|----------|-------------------|-----------|
| 预结算 | `pre_bill` | **自动**（呼叫结账成功后入队）或 **前台手动**（桌台详情「打印预结单」；`staff_manual`，不受开关限制） |
| 分单 | `split_payment` | **手动**（确认收款后询问；选「是」才打这一人。整桌最后一人也不另打全桌付清） |
| 总账单（收款前） | `checkout_bill` | **手动**（打印账单 / 历史重打）；呼叫结账时按「打印账单」开关自动打 pre_bill |
| 总账单（收讫后） | `final` | **手动**（仅整桌结账确认收款后，询问打印时打一张） |

「总账单」在实现上拆成 `checkout_bill`（未付、无收款行）与 `final`（已付、含收款确认）。纸面细节与入队路径见 [`docs/technical/04-printing.md`](../technical/04-printing.md) §3.1。收款三选、税汇总、预结/账单免责句、人头费 IVA 见 [`collect-payment-receipt-iva.zh.md`](./collect-payment-receipt-iva.zh.md)。

### 任务类型

| `print_jobs.type` | 触发 |
|-------------------|------|
| `station_ticket` | 加菜自动 |
| `pre_bill` | 自动账单 variant `pre_bill`；前台手动会话预结 |
| `order_receipt` | `split_payment`、`final`、`checkout_bill` 等 |

### 任务状态

`pending` → `processing` → `done` | `failed`（可 retry）

### 自动 vs 手动

| variant | `bill_receipt_print` 门控 |
|---------|---------------------------|
| `pre_bill` | 受开关限制（`printSource=automatic`） |
| 确认收款后的 `split_payment`、整桌 `final` | **不受**限制（员工询问后 `staff_manual`） |
| `pre_bill`（前台详情手动） | **不受**限制（`printSource=staff_manual`） |
| `checkout_bill`（手动打印账单） | **不受**限制 |
| 手动 `split_payment`（已收款项补打收据） | **不受**限制 |
| `station_ticket` | **不受**限制 |

### 硬规则

1. 打印成功/失败 **不**改变订单/会话/分单状态
2. 纸面语言：`restaurants.print_locale`（默认 `pt`）。出品联 / 小票 / 预结单的固定文案与**菜名、分类标题**均按该字段从三语菜单字段选取（缺省时按 zh→en→pt 等 fallback）；代理配对试打可选 zh/en/pt，与托盘 `ui_locale` 无关。
3. **屏上菜名**跟界面语言：已点列表、账单、楼面、厨房看板、结账明细从订单行快照 `name_zh`/`name_en`/`name_pt` 选取（`resolveMenuItemLocalizedName`）；禁止再写 `item.name || item.name_pt` 作为屏上显示。
4. 租户隔离：代理 JWT 仅访问本店 `print_jobs`
5. 幂等：checkout 类 receipt 有 idempotency key（bill_split + person_index）
6. 无代理时允许 HTML 打印兜底，不替代主路径设计

### 相关代码

`lib/order-receipt-enqueue.ts`、`lib/checkout-request-server.ts`、`lib/station-ticket-enqueue.ts`、`lib/restaurant-features.ts`、`docs/print-agent-flow.zh.md`

---

## 8. 分单规则

### 模式

| `split_mode` | 规则 |
|--------------|------|
| `whole_table` | 单行整桌应付；默认芯片；未收款时可改按菜/均摊 |
| `even` | 无续结时默认 **1** 人（`splitDraftPersonCount()` 下限/默认 1、上限 20）；N 人均分；**分币+余分**在此阶段完成（`allocateEvenAmounts`）；`sum(result)=total` 精确到分；每人稳定 `party_id`（改名不换 id）；有收款后写回按 id 合并，禁止按名字追加新人 |
| `by_item` | 与账单明细/小票共用 **有金额的合并行**（闸：`isBillableSessionRowOnPaper` / `billableLineAmount > 0`；catalog 仍来自 `buildBillableSessionItems`；€0 免费行不上屏、不进按菜池、不打纸）；客人一机一人一票；职员串行人轨；部分收款后 **qty 下限锁定**，可增不可减 |
| ~~`custom`~~ | **已删除**（手填金额）；`parseSplitMode` 拒收 `custom` |

### 折扣（`checkout-split-math`）

- 折后各行：`round(折前[i] × (1−率))`，**不再二次分摊余分**
- 汇总栏应付：`round(total × (1−率))`；可能与 `sum(折后[i])` 差几分，**关台以各 index 台账为准**
- 已有收款台账时折扣锁定
- **并台**：两桌任一桌已收过款就不能并台（409 `merge_after_payment`，RPC `merge_table_sessions` 内判断），请分别结账

### 收款台账

- **认人**：台账以 `session_collected_payments.party_id` 为人的唯一标记（与分单座位 / 按菜票同一套 id）。无 `party_id` 的旧行仍用 `person_index` 兼容。`person_name` 仅展示。sole 读法：TS `paymentsForResultSeat` / SQL `session_seat_payments`。方案见 [`checkout-ledger-party-id.zh.md`](./checkout-ledger-party-id.zh.md)。
- 确认收款：调用方传 `party_id`；RPC `confirm_bill_split_payment` 用 id 定位座位；新行必写 `party_id`，不强制写 `person_index`。
- 台账每笔另存 `gross_amount`（这次付掉的菜单原价，只由数据库写入）
- 待收：整桌折后总额减去已收，剩下的钱**只按还没付掉的菜**分；没人认领的菜单独占一份；已付清且没再加菜的座位待收恒为 0。RPC 要求收款额与待收**完全相等**，多收少收都拒绝
- 续结时 **保留已有 result 行顺序**；均摊 / 按菜有收款后按 `party_id` 合并（见均摊 / 按菜专节），禁止靠改名追加新人

### 校验（`validateBillSplit`）

| 错误码 | 条件 |
|--------|------|
| `unassigned_items` | by_item 有行未分配 |
| `incomplete_qty` | 份额不足 |
| `amount_mismatch` | 各人合计 ≠ 消费总额（**精确到分**） |

### 续结与锁定（`checkout-split-continuation`）

- **零收款**：可切换模式、可改 by_item 分配
- **有收款**：模式锁定；by_item 已付/已台账的 `(人, lineKey)` **qty 不得低于已付份额**（姓名只读、不可删行）；未付份额与同菜新增 qty 仍可分配（含分给已付的人，算续收）
- 恢复点单后新菜可分配，不得减少已锁定份额

### 硬规则

- 单会话同时仅一条活跃 split：`pending|confirmed|requested`
- `merge_split_result_paid` 保留已付 result 行
- 顾客可选葡语 NIF（`customer_nif`），校验 `parsePortugueseNif`；顾客手机不收集（顾客页只有按菜认领）；柜台收款 / 开票时由员工填

### 相关代码

`lib/bill-split-by-item.ts`、`lib/bill-split-validate.ts`、`lib/checkout-split-continuation.ts`

---

## 9. 经营分析数据口径

### 统计单元

- **驱动表**：`table_sessions` 且 `status='closed'`
- **时间窗**：页面选 7d/30d；按 **Lisbon** 自然日解析 `opened_at`（开桌日）
- **最大范围**：近 30 天 closed session（控制 DB 压力）

### 会话准入（`isQualifyingSession`）

满足其一即纳入：

1. 存在 `bill_splits.status='paid'`
2. 或 `orders.total_amount` 合计 > 0

### 营业额（`sessionRevenue`）

**首页「今日营业额」卡 = 已收 + 未收**：已收与增值分析同口径（Lisbon 自然日 + `table_sessions.opened_at` 开桌日；唯一分桶 `sessionRevenueDateKey`；`sessionRevenue` 汇总 qualifying 已关台 session，排除 `UNPAID_TABLE_CLOSED`）。未收唯一字段 `diningUncollectedAmount`，逐会话唯一算法 `liveSessionUncollectedAmount`（有 `bill_splits.status='requested'` 时与结账台 `buildCheckoutSettlementSummary.pending` 同口径；否则 billable − `session_collected_payments`）。**区间营业额为额外统计**（同一口径，Lisbon 起止日含首尾最多 31 天），不替代今日营业额。**今日桌数**与营业额**同集合**：同一 Lisbon 开桌日 qualifying 已关台且营业额 > 0 的会话个数（`revenueSessionCount` / KPI `todayTableCount`）；不再用 `orders.created_at` 条数。**今日用餐人数**与今日桌数**同集合**：对上述会话各自 `sessionGuestCounts`（active `buffet_base`）后再相加；DTO 唯一为 `todayGuests: { adults, children }`（与楼面 `diningGuests` 同形，语义为今日开桌已关台 vs 当前 open|billing）。**当前用餐桌数 / 人数**：`table_sessions.status ∈ {open,billing}` 会话数；人数按**每个活跃会话**各自 `aggregateBuffetHeadcountForOrders` 后再相加（与楼面桌卡同规则，禁止全场按 `buffet_id` 去重）；DTO 唯一为 `{ adults, children }`。

**统计口径（2026-07-21 更新）**：
1. **已付清收款**：`paid` 的 split 中 `result[].paid=true` 的 amount 之和，**应用 `discount_rate` 折扣**
2. **已付清回退**：`paid` split 的 `total_amount`，应用平均折扣率
3. **已关台（非强制）**：会话 `status='closed'` 且 `closed_reason` **不属于**强制集合（`waiter_closed` / `owner_forced` / `frontdesk_forced` / `cashier_forced` / `auto_nightly`），且**不在** `abnormal_operations.type='UNPAID_TABLE_CLOSED'` 中
   - 有 `paid` split：按分账收款合计（见上）
   - 否则优先 `table_sessions.settled_payable_amount`（历史关台结账快照）；无快照的旧数据回退 `orders.total_amount` 合计
   - 有未 cancelled/paid 的 split：可应用其折扣到上述应付
4. **未关台 / 强制关台**：不计入营业额统计
5. 金额经 `auditMoney` 四舍五入

**关台路径与统计：**
- ✅ `frontdesk_closed` / `cashier_closed` / `owner_closed`（关台结账 settled）→ 计入营业额（`settled_payable_amount` / 账单投影）- ✅ 正常收款 `confirm_bill_split_payment` → 计入营业额
- ❌ `waiter_closed` / `owner_forced` / `frontdesk_forced` / `cashier_forced` / `auto_nightly` → **不计入**
- ❌ `UNPAID_TABLE_CLOSED` 异常记录 → **不计入**

### 客数

- 来自会话订单中 active `buffet_base` 的成人/儿童数（`sessionGuestCounts` / `aggregateBuffetHeadcountForOrders`）
- 无 buffet 行 → 0
- 首页「今日用餐人数」仅统计与「今日桌数」同集合的会话；「当前用餐人数」仅统计 open|billing

### 菜品聚合

- 排除 `voided` 行
- 排除/特殊处理 `buffet_base`（`isBuffetBaseItem`）
- **备货参考**：永远最近 7 天销量，与页面 range 解耦

### 硬规则

- API **仅 owner**；客户端不可传 `restaurant_id`
- 只读，不写快照表
- 与营业主流程解耦（不改变订单/结账）
- **折扣必须反映在营业额**：所有已付/已关台会话均应用 `discount_rate`
- **强制关台排除**：查询 `abnormal_operations` 识别并过滤

### 相关代码

`lib/analytics/analytics.service.ts`、`lib/analytics/qualifying.ts`、`docs/value-analytics-design.zh.md`

---

## 10. 异常数据处理规则

### 类型（`abnormal_operations.type`）

| 类型 | 触发 |
|------|------|
| `DISCOUNT_APPLIED` | 结账折扣超阈值 |
| `ITEM_DELETED` | 退菜/void |
| `UNPAID_TABLE_CLOSED` | 强制关台且存在未付分账 |

### 风险等级

| 来源 | 规则 |
|------|------|
| 退菜 | 见 §5 按原 item_status |
| 折扣 | rate≥10% MEDIUM，≥30% HIGH |

### 状态机

| `status` | 可转向 |
|----------|--------|
| `PENDING` | `CONFIRMED`、`IGNORED` |
| `CONFIRMED` | `IGNORED` |
| `IGNORED` | `CONFIRMED` |

### 处理规则

1. 需 `dashboard.abnormal_ops.view` 可 PATCH 确认/忽略（默认：餐厅 `owner_id` 与店主员工预设）
2. 确认须写 `confirmed_by`、`confirmed_at`、`owner_note`（可选）
3. 异常记录 **不自动阻断** 现场操作；用于事后对账
4. 须关联 `operation_logs`（`source_action_id` 可选）

### 硬规则

- 不可非法状态跳转（`canTransitionAbnormalStatus`）
- 列表按日期范围筛选，Lisbon 日历对齐异常模块

### 相关代码

`lib/abnormal-operations/owner-query.ts`、`lib/abnormal-operations/types.ts`、`components/dashboard/AbnormalOperationsManager.tsx`

---

## 状态对照总表

| 实体 | 状态值 | 文档章节 |
|------|--------|----------|
| `table_sessions` | open / billing / closed | §1、§6 |
| `bill_splits` | pending / confirmed / requested / paid / cancelled | §6、§8 |
| `orders` | pending / cooking / done | §2 |
| `orders.items` | pending / cooking / done / voided | §3、§5 |
| `menu_items` | available boolean | §4 |
| `print_jobs` | pending / processing / done / failed | §7 |
| `abnormal_operations` | PENDING / CONFIRMED / IGNORED | §10 |

---

## 相关文档

- 用户流程：[`03-user-flows.md`](./03-user-flows.md)
- Schema：[`../ai-schema.md`](../ai-schema.md)
- 桌位身份：[`../restaurant-tables-design.zh.md`](../restaurant-tables-design.zh.md)
