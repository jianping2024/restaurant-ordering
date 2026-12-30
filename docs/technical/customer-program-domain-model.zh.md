# 客户计划 · 领域模型与库边界（终极版底座）

> **状态：设计底座（2026-12-30 终极版升级）**  
> **产品权威**：[`../product/customer-registration-coupons.zh.md`](../product/customer-registration-coupons.zh.md)  
> **表字段**：[`./customer-coupons-db-design.zh.md`](./customer-coupons-db-design.zh.md)（须按本文边界落表，禁止跨域堆列）  
> **开发顺序**：[`./customer-program-build-order.zh.md`](./customer-program-build-order.zh.md)  
> **Realtime / 身份**：技术方案 [`./customer-coupons-tech-plan.zh.md`](./customer-coupons-tech-plan.zh.md) §1.1

---

## 0. 目标

保证库表是**分域底座**，不是功能清单堆表：

1. **边界清晰**：每个上下文只拥有自己的概念；跨域只通过明确的关联 id，不互相塞业务列。  
2. **设计合理**：聚合根少而稳；不变量能在库或单一写路径上守住。  
3. **底座扎实**：先身份、再券资产、再挂到现有结账；结账主数据（分单、台账）仍属原结账域，本模块不另起一套结账。

---

## 1. 六个限界上下文（唯一拆法）

```text
┌─────────────────────┐     ┌───────────────────────────────┐
│ A. 能力开关          │     │ B. 顾客身份与钱包卡             │
│ 本店开不开会员计划    │     │ guest/member · Wallet · 免密   │
└─────────┬───────────┘     └──────────────┬────────────────┘
          │                                │
          │              ┌─────────────────┼─────────────────┐
          │              ▼                 ▼                 ▼
          │   ┌──────────────────┐ ┌──────────────┐ ┌──────────────────┐
          │   │ C. 发券运营       │ │ F. 积分账本   │ │ D. 券资产         │
          │   │ 活动规则→发券     │ │ 规则+只增流水 │ │ cash/单品/人头费  │
          │   └────────┬─────────┘ └──────┬───────┘ └────────┬─────────┘
          │            └──────────────────┴──────────────────┘
          │                                │ 选券 / 核销 / 积发
          │              ┌─────────────────▼─────────────────┐
          └─────────────►│ E. 三线业务衔接（防腐）             │
                         │ 预订 · 外卖 · 堂食收款 只挂 ID     │
                         │ 不拥有预订/外卖/分单/收款主流程     │
                         └───────────────────────────────────┘

旁路（已有，不属本模块）：游客点餐 / Realtime = guest_client_id + createGuestClient
```

| 上下文 | 一句话 | **拥有** | **禁止** |
|---|---|---|---|
| **A. 能力开关** | 本店开不开 | `customer_program_enabled`；精简 `customer_program_settings` | 塞进 `feature_flags`；在开关表里堆活动细则 |
| **B. 顾客身份与钱包卡** | 本店谁是客档/会员、钱包卡与免密登录 | `customers`（含 `enrollment_status` / `member_code`）、`customer_wallet_passes`、`customer_sessions`、`customer_auth_tokens`、`customer_auth_attempts` | 存券余额、存 `bill_split` / `party_id`、进 Supabase Auth、把明文手机号放二维码 |
| **C. 发券运营** | 按什么规则发 | `coupon_campaign_themes`、`coupon_campaigns`、`customer_referrals` | 改已发出券的权益快照；直接改台账 |
| **D. 券资产** | 发出后的一张张券 | `coupons`（主人=`customer_id`，`reward_type`: `cash` / `menu_item` / `buffet_headcount`） | 知道「哪一桌」；在券行上堆结账折扣公式 |
| **E. 三线业务衔接** | 哪笔预订/外卖/堂食属于谁、用了哪张券 | `checkout_coupon_selections`；`reservations.customer_id`；`online_takeaway_orders.customer_id/coupon_id/coupon_amount`；`session_collected_payments.customer_id/gross_amount/coupon_id/coupon_amount` | 复制一套预订/外卖/分单/收款；用 Realtime 在线态认人 |
| **F. 积分账本** | 怎么攒分、满多少自动发券 | `loyalty_rules`、`loyalty_reward_tiers`、`customer_loyalty_ledger` | 无流水直接改余额数字；把预订未到店算成积分 |

**已有业务域（本模块外）**：`reservations`、`online_takeaway_orders`、`bill_splits`、`bill_split_ticket_calls`、`session_collected_payments`（金额主语义）、`checkout_invoice_tickets`（税务发票）、楼面会话等。E 只**引用**它们的主键，不重新定义业务主流程。

---

## 2. 聚合与不变量

### B. 顾客身份

| 聚合根 | 附属 | 关键不变量 |
|---|---|---|
| **Customer**（`customers`） | WalletPass、Session、AuthToken；Attempts 按 key 计数 | 作用域=一家店；`(restaurant_id, email)` 与 `(restaurant_id, phone)` 活跃唯一；区分 `guest`（预订/外卖 `phone` 必填，90 天自动匿名化）与 `member`（堂食入会 `email` 必填，防撞号）；`pass_token` / 会话令牌只存哈希（密码字段可空后置）；停用/匿名化吊销全部 Session 与 WalletPass；**不是**员工用户 |

- 判断「已登录」= 有效 Session（cookie → `token_hash`），与 `guest_client_id`、桌台 Realtime **无关**。

### C. 发券运营

| 聚合根 | 附属 | 关键不变量 |
|---|---|---|
| **Campaign**（`coupon_campaigns`） | 可选 Theme 模板；Referral 关系行 | signup/birthday/referral 每店每种至多一条；theme 可多条；改活动配置**不改**已发出的 `coupons.amount` |

### D. 券资产

| 聚合根 | 关键不变量 |
|---|---|
| **Coupon**（`coupons`） | 必属一个 Customer；`issued → redeemed \| voided`；过期由 `valid_until`+Lisbon 今天推导，**不另存 expired 状态**；注册礼/生日/主题发放用唯一索引防重复 |

### E. 结账用券衔接

| 概念 | 关键不变量 |
|---|---|
| **Selection**（`checkout_coupon_selections`） | 一笔=`(bill_split_id, party_id)` 最多一行；一张券同时最多挂一笔；`customer_id` 必须是该券主人 |
| **核销落点**（台账券列） | 收款成功同一事务：台账记下券 + 券改 `redeemed` + 删 Selection；裁判在收款写路径，不在前端 |

券与员工整单折扣：**互斥**（技术方案已定）——有券则该桌 `discount_rate` 视为 0；不在 settings 再留「同用」开关列。

---

## 3. 表 → 上下文映射（禁止跨域堆列）

| 表 / 列 | 上下文 | 说明 |
|---|---|---|
| `restaurants.customer_program_enabled` | A | Ops 总闸 |
| `customer_program_settings` | A | 仅非活动类店内设置 |
| `customers` | B | 身份聚合根（含 `enrollment_status`: `guest`/`member`、`member_code`、`password_hash` 可空） |
| `customer_wallet_passes` | B | Apple/Google Wallet 卡元数据、随机 `pass_token_hash`、推送设备标识 |
| `customer_sessions` | B | 浏览器长会话 |
| `customer_auth_tokens` | B | 邮箱免密链接（Magic Link）/ 邮箱验证 / 可选改密 |
| `customer_auth_attempts` | B | 限流，不锁死账号 |
| `coupon_campaign_themes` | C | 平台模板 |
| `coupon_campaigns` | C | 支持 `reward_type` + `reward_payload` |
| `customer_referrals` | C | 邀请关系 + 发券回填指针 |
| `coupons` | D | 支持 `cash` / `menu_item` / `buffet_headcount` |
| `checkout_coupon_selections` | E | 堂食结账选券衔接 |
| `reservations.customer_id` | E 扩展 | 可空外键，关联预订客档/会员 |
| `online_takeaway_orders.customer_id / coupon_id / coupon_amount` | E 扩展 | 外卖认人与核销 |
| `session_collected_payments.customer_id / gross_amount / coupon_id / coupon_amount` | E 扩展 | 堂食认人与核销 |
| `loyalty_rules` | F | 每店 1 行：`per_visit` / `per_amount` 积分规则 |
| `loyalty_reward_tiers` | F | 满 X 积分自动发券规则（含 `deduct_points` 开关） |
| `customer_loyalty_ledger` | F | 只追加积分流水（堂食/外卖/退款冲回/兑换扣分/手动调整） |
| `loyalty_claim_codes` | F | 小票一次性积分认领码（未绑会员时生成，默认 7 天过期，防重领） |

**明确不建的堆叠：**

- 不为「均摊/按菜/整桌」各建一套选券表。  
- 不在 `customers` 上冗余「当前桌 / 当前 party」。  
- 不在 `coupons` 上存 `table_id` / `session_id`（核销关联走台账与 Selection）。  
- 不用 presence / 在线表认会员。

---

## 4. 与开发顺序的关系

以 [`./customer-program-build-order.zh.md`](./customer-program-build-order.zh.md)（6 期）为唯一开发顺序：

| 期 | 主要加固的上下文 |
|---|---|
| 1 底座迁移 + 三线认人 + 客户 360 | A+B+C+D+F 表壳 + E 的三线可空外键 |
| 2 邮箱免密 + 网页同款二维码卡 | **B**（+ 验 Realtime 仍走游客通道） |
| 3 券引擎 + 全渠道发券与核销 | **C → D → E**（`cash` / `menu_item` / `buffet_headcount`） |
| 4 积分流水 + 达标自动发券 | **F**（含小票一次性认领码 `loyalty_claim_codes`） |
| 5 真 Apple / Google Wallet 钱包卡 | **B**（`.pkpass` + Google Wallet API + 推送与地理围栏） |
| 6 UI 收口与增长飞轮 | 全上下文 |

---

## 5. 评审自检（改表前必过）

1. 新列属于 A–E 哪一个？若答不出 → 不准加。  
2. 是否把结账主数据又抄了一份？→ 禁止。  
3. 是否让 Realtime/游客通道承担会员身份？→ 禁止。  
4. 不变量能否用唯一索引/CHECK 或单一 RPC 守住？→ 必须能指出落点。  
5. 总闸关闭时，是否仍可不读这些表而旧结账不变？→ 必须是。

---

## 6. 决策记录

| 日 | 决策 |
|---|---|
| 2026-11-03 | 客户计划库设计以本文四个业务上下文 + 结账衔接为唯一边界；禁止功能堆表 |
| 2026-11-03 | 券资产与结账用券分开；结账域不另起 |
| 2026-12-30 | 终极版升级：新增 `guest`/`member` 分级、钱包卡 `customer_wallet_passes`、三线外键衔接（预订/外卖/堂食）、`cash`/`menu_item`/`buffet_headcount` 券种、独立上下文 F 积分账本 |
