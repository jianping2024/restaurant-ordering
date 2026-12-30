# 客户计划 · 领域模型与库边界（终极版底座）

> **状态：设计底座（2026-12-30 评审修订定稿）**  
> **产品权威**：[`../product/customer-registration-coupons.zh.md`](../product/customer-registration-coupons.zh.md)  
> **表字段**：[`./customer-coupons-db-design.zh.md`](./customer-coupons-db-design.zh.md)（须按本文边界落表，禁止跨域堆列）  
> **开发顺序**：[`./customer-program-build-order.zh.md`](./customer-program-build-order.zh.md)  
> **Realtime / 身份**：技术参考 [`./customer-coupons-tech-plan.zh.md`](./customer-coupons-tech-plan.zh.md) §1.1

---

## 0. 目标

保证库表是**分域底座**，不是功能清单堆表：

1. **边界清晰**：每个上下文只拥有自己的概念；跨域只通过明确的关联 id，不互相塞业务列。  
2. **设计合理**：聚合根少而稳；不变量能在库或单一写路径上守住。  
3. **底座扎实**：先身份、再券资产与积分账本、再挂到现有结账与外卖；结账主数据（分单、台账、税务小票 `checkout_invoice_tickets`）仍属原结账域，本模块不另起一套结账。

---

## 1. 六个限界上下文（唯一拆法）

```text
┌─────────────────────┐     ┌──────────────────────────────────┐
│ A. 能力开关与风控参数 │     │ B. 顾客身份与钱包卡                │
│ 总闸 · 邮件开关/限额  │     │ guest/member · Wallet · 6位码/链接 │
└─────────┬───────────┘     └───────────────┬──────────────────┘
          │                                 │
          │              ┌──────────────────┼──────────────────┐
          │              ▼                  ▼                  ▼
          │   ┌──────────────────┐ ┌────────────────┐ ┌──────────────────┐
          │   │ C. 发券运营       │ │ F. 积分账本     │ │ D. 券资产         │
          │   │ 后台主动+可选开关 │ │ 整数流水+自助换 │ │ cash/单品/人头费  │
          │   └────────┬─────────┘ └───────┬────────┘ └────────┬─────────┘
          │            └───────────────────┴───────────────────┘
          │                                 │ 选券 / 足额核销(<100%) / 实收攒分
          │              ┌──────────────────▼──────────────────┐
          └─────────────►│ E. 三线业务衔接（防腐）               │
                         │ 预订 · 外卖 · 堂食收款 只挂 ID       │
                         │ 不拥有预订/外卖/分单/收款/发票主流程 │
                         └─────────────────────────────────────┘

旁路（已有，不属本模块）：游客点餐 / Realtime = guest_client_id + createGuestClient
中央中继（已有 + 扩展）：on-prem 店机不存 Resend / Apple / Google 私钥，统一经 Ops 中继
```

| 上下文 | 一句话 | **拥有** | **禁止** |
|---|---|---|---|
| **A. 能力开关与风控参数** | 本店开不开、发不发通知邮件、员工手发上限 | `restaurants.customer_program_enabled`；`customer_program_settings` | 塞进 `feature_flags`；在开关表里堆活动细则 |
| **B. 顾客身份与钱包卡** | 本店谁是客档/会员、钱包卡与邮箱 6 位码/链接登录 | `customers`（`enrollment_status` / `member_code` / `email_hmac`）、`customer_wallet_passes`、`customer_sessions`、`customer_auth_tokens`、`customer_auth_attempts` | 未验证邮箱先落 `customers` 占坑；向顾客端暴露 `tags`/`preference_note`/订座历史；把 `pass_token` 用于顾客网页免登；进 Supabase Auth；把平台证书私钥放 on-prem 店机 |
| **C. 发券运营** | 店方主动发券 + 默认关闭的活动规则 | `coupon_campaign_themes`、`coupon_campaigns`、`customer_referrals` | 改已发出券的权益快照；直接改台账 |
| **D. 券资产** | 发出或积分兑出后的一张张券 | `coupons`（主人=`customer_id`，`reward_type`: `cash` / `menu_item` / `buffet_headcount`，核销落点二选一：堂食收款或外卖单） | 知道「哪一桌」；抵销 ≥ 100% 消费额（实付必须 `> €0`）；不足整份半份凑合核销 |
| **E. 三线业务衔接** | 哪笔预订/外卖/堂食属于谁、用了哪张券 | `checkout_coupon_selections`；`reservations.customer_id`；`online_takeaway_orders.customer_id/coupon_id/coupon_amount`；`session_collected_payments.customer_id/coupon_id/coupon_amount` | 复制一套预订/外卖/分单/收款；仅凭口头报手机号核销券；取消呼叫/并台/拒单后锁死未核销券；用 Realtime 在线态认人 |
| **F. 积分账本** | 实收攒整数分、客人主动选档位换券 | `loyalty_rules`、`loyalty_reward_tiers`、`customer_loyalty_ledger` | 无流水直接改余额；**积分达标自动乱扣分发券**；退单把积分扣成负数；印纸质小票积分认领二维码（已作废） |

**已有业务域（本模块外）**：`reservations`、`online_takeaway_orders`、`bill_splits`、`bill_split_ticket_calls`、`session_collected_payments`（金额主语义，已有 `gross_amount`）、`checkout_invoice_tickets`（税务小票，强制 `gross_total > 0` 且行内 `before - discount = paid >= 0`）、报表统计（`qualifying.ts` / `independent-takeaway-revenue.ts` / `chain_synced_table_sessions`，均按扣券后实收统计营业额）。

---

## 2. 聚合与不变量

### B. 顾客身份

| 聚合根 | 附属 | 关键不变量 |
|---|---|---|
| **Customer**（`customers`） | WalletPass、Session、AuthToken；Attempts 按 key 计数 | 作用域=一家店；活跃行 `(restaurant_id, email)`、`(restaurant_id, phone)`、`(restaurant_id, member_code)` 唯一；**`member` 必有已验证 `email`（未验证前只活在 `customer_auth_tokens` 待激活草稿中，不占坑）**；`guest` 必有 E.164 `phone`；**不做 90 天自动删除**，支持后台一键 RGPD 匿名化（置 `status = 'anonymized'`，清空明文资料并吊销全部 Session 与 WalletPass，保留不可逆 `email_hmac` 防重刷新人礼）；正面 `pass_token` 只存哈希且仅限员工收银接口扫码识别 |

- 判断「已登录」= 有效 Session（cookie `mesa_customer_session` → `token_hash`），与 `guest_client_id`、桌台 Realtime **无关**。

### C. 发券运营

| 聚合根 | 附属 | 关键不变量 |
|---|---|---|
| **Campaign**（`coupon_campaigns`） | 可选 Theme 模板；Referral 关系行 | `signup` / `birthday` / `referral` 每店每种至多一条，且**所有自动发券开关默认均为 `false`**；`theme` 可多条（主路径为店方手动点发放）；改活动配置**不改**已发出的 `coupons` 快照；邀请人返利券须等被邀请人完成首笔已关联实付消费后才发放 |

### D. 券资产

| 聚合根 | 关键不变量 |
|---|---|---|
| **Coupon**（`coupons`） | 必属一个 Customer；`issued → redeemed \| voided`；过期由 `valid_until < 门店今日日期` 实时推导，**不另存 `expired` 状态**；**禁止抵销或超出本笔消费额 100%（核销后实收必须 `> €0.00`）**，且**必须足额抵扣**（单品/人头券须有完整整数份且单价 `> €0`）；员工手动发现金券受 `coupons.issue` 权限及非店主单张上限约束 |

### E. 三线选券与核销衔接

| 概念 | 关键不变量 |
|---|---|
| **堂食选券**（`checkout_coupon_selections`） | 一笔=`(bill_split_id, party_id)` 最多一行；一张券同一时刻在堂食与进行中外卖单之间**全局最多挂一处**；收银台代选券必须扫钱包卡或输 6 位 `member_code`（仅报手机号只能攒分不能选券）；按菜 `unlock` / 恢复点单取消分单 / 转台 / 并台时自动删除失效选券行 |
| **核销与 IVA 落点** | 堂食收款或外卖收款确认同一事务：写券抵扣额 + 券改 `redeemed`；`checkout_invoice_tickets` 内**单品券/人头券定向扣减对应菜品/人头行的 `discount_amount`**（IVA 跟随该行），现金券按行金额比例分摊；整桌券与员工 `discount_rate` 一律互斥 |

### F. 积分账本

| 聚合根 | 关键不变量 |
|---|---|---|
| **LoyaltyLedger**（`customer_loyalty_ledger`） | 全程**整数分**，按扣券后实收金额（外卖不含配送费）入账；退单冲回最多扣至当前余额为 `0`（不出现负余额）；**不做积分达标自动扣分发券**，统一由客人在手机端（或收银员验卡后）按 `loyalty_reward_tiers` 主动点「兑换」扣分生券 |

---

## 3. 表 → 上下文映射（禁止跨域堆列）

| 表 / 列 | 上下文 | 说明 |
|---|---|---|
| `restaurants.customer_program_enabled` | A | Ops 总闸 |
| `customer_program_settings` | A | 发券邮件通知开关（默认关）、非店主手动现金券单张上限（默认 €100） |
| `customers` | B | 身份聚合根（`guest`/`member`、`member_code`、`email_hmac`、员工可见 `tags`/`preference_note`） |
| `customer_wallet_passes` | B | Apple/Google Wallet 卡元数据、随机 `pass_token_hash`、推送设备标识 |
| `customer_sessions` | B | 浏览器长会话（`mesa_customer_session`） |
| `customer_auth_tokens` | B | 6 位数字验证码哈希 + 一键链接令牌哈希 + 待验证入会草稿 |
| `customer_auth_attempts` | B | 限流计数，不硬锁账号 |
| `coupon_campaign_themes` | C | 平台内置节日主题模板 |
| `coupon_campaigns` | C | 店内活动（自动开关默认全关；支持 `reward_type` + `reward_payload`） |
| `customer_referrals` | C | 邀请关系 + 首笔实付完成后发券回填指针 |
| `coupons` | D | 券实例（`cash` / `menu_item` / `buffet_headcount`；支持 `loyalty_redeem` 与堂食/外卖双核销外键） |
| `checkout_coupon_selections` | E | 堂食待收款选券衔接 |
| `reservations.customer_id` | E 扩展 | 可空外键，关联预订客档/会员 |
| `online_takeaway_orders.customer_id / coupon_id / coupon_amount` | E 扩展 | 外卖认人、占用与核销券（`total_eur > 0` 为扣券后实收） |
| `session_collected_payments.customer_id / coupon_id / coupon_amount` | E 扩展 | 堂食认人、攒分与核销券（复用现网 `gross_amount`） |
| `loyalty_rules` | F | 每店 1 行：`per_visit` / `per_amount` 整数积分规则 |
| `loyalty_reward_tiers` | F | 顾客自助积分兑换菜单（多少整数分换哪款券） |
| `customer_loyalty_ledger` | F | 只追加整数积分流水（堂食/外卖/退单冲回/主动兑换扣分/员工手动调整） |

**明确不建的表与列：**

- **不建 `loyalty_claim_codes`**（纸质小票底部积分认领二维码方案已作废）。  
- **不在 `loyalty_reward_tiers` 建 `deduct_points` 开关**（统一为客人主动扣分换券，不做自动发券与不扣分里程碑）。  
- 不为「均摊/按菜/整桌」各建一套选券表。  
- 不在 `customers` 上冗余「当前桌 / 当前 party」。  
- 不在 `coupons` 上存 `table_id` / `session_id`。  
- 不用 Realtime presence / 在线表认会员。

---

## 4. 与开发顺序的关系

以 [`./customer-program-build-order.zh.md`](./customer-program-build-order.zh.md)（6 期）为唯一开发顺序：

| 期 | 主要加固的上下文 |
|---|---|
| 1 底座迁移 + 三线认人 + 客户 360 | A+B+C+D+F 表壳 + E 的三线可空外键；同步更新订座隐私文案（去掉 90 天自动删承诺）与交付清库 RPC |
| 2 邮箱 6 位码/链接免密 + 网页二维码会员卡 | **B**（走中央 Ops + `oulin.eu` 发信；未验证不占坑；收银台扫码/6位短码/手机号分级认人；验 Realtime 仍走游客通道） |
| 3 券引擎 + 店方发券 + 全渠道足额核销 | **C → D → E**（三类券；`< 100%` 实付门槛 + 足额定向/比例扣减 IVA；报表与连锁同步按实收对齐） |
| 4 积分账本 + 顾客自助积分换券 | **F**（实收整数积分 + 退单冲回不负分 + 客人主动点兑换出券） |
| 5 真 Apple / Google Wallet 钱包卡 | **B**（经中央 Ops 中继签发 `.pkpass` / Google Wallet Object、免费卡面刷新推送与地理围栏） |
| 6 UI 收口与可选拉新活动开关 | 全上下文（默认关闭的注册/生日/邀请/定时开关、冬夏令时夜间任务补齐、三语收口） |

---

## 5. 评审自检（改表前必过）

1. 新列属于 A–F 哪一个？若答不出 → 不准加。  
2. 是否把结账或发票主数据又抄了一份？→ 禁止。  
3. 是否让 Realtime/游客通道承担会员身份，或把平台私钥下发到 on-prem 店机？→ 禁止。  
4. 不变量（`< 100%` 实付 `> €0`、足额整份抵扣、未验证不占坑、跨渠道不重用券）能否用唯一索引/CHECK 或单一 RPC 守住？→ 必须指出落点。  
5. 总闸关闭时，是否仍可不读这些表而旧结账与报表不变？→ 必须是。

---

## 6. 决策记录

| 日 | 决策 |
|---|---|
| 2026-11-03 | 客户计划库设计以业务限界上下文 + 结账防腐衔接为唯一边界；禁止功能堆表 |
| 2026-12-30 | 终极版评审定稿：禁止抵销 ≥100% 消费且必须足额抵；单品/人头券定向扣对应行 IVA；营业额按实收；取消 90 天自动删改为如实告知+手动匿名化（留 `email_hmac`）；作废小票积分认领码 `loyalty_claim_codes`；积分改为全整数+客人主动点兑换；自动活动与发券邮件默认全关；统一中央 Ops 中继 + `oulin.eu` |
