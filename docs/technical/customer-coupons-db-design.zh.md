# 客户计划 · 数据库设计（终极版 · 草案）

> **状态：草案（2026-12-30 终极版升级）· 待迁移落库**  
> **产品口径**：[`../product/customer-registration-coupons.zh.md`](../product/customer-registration-coupons.zh.md)（冲突以产品文档为准）  
> **领域边界**：[`./customer-program-domain-model.zh.md`](./customer-program-domain-model.zh.md)  
> **落库后**：同步 [`../ai-schema.md`](../ai-schema.md)；迁移只新增，不改历史。

---

## 0. 一句话

**顾客不进 Supabase Auth**，用本模块自己的 `customers` 表 + 会话表登录；券是 `coupons` 表里的一行；**呼叫结账时**把选的券记在「这一笔收款」上（`checkout_coupon_selections`）；收款成功时在台账那一行记下用了哪张券、抵了多少，同时把券标成已用。

为什么不用 Supabase Auth：

1. 产品要求顾客与员工 **彻底隔离**——不同表、不同 cookie，员工会话天然拿不到顾客身份，反之亦然。
2. 顾客 **按店** 注册（同一手机号在 A、B 店是两个账号），Supabase Auth 的用户是全局唯一的，套不上。
3. on-prem 同一套逻辑，不依赖 Auth 配置差异。

---

## 1. 总览

```text
restaurants ──(新列) customer_program_enabled  ← Ops 总闸
     │
     ├── customer_program_settings   店内子配置（1 店 1 行）
     ├── coupon_campaigns            店内活动（注册/生日/邀请/主题）← coupon_campaign_themes 平台模板
     ├── customers                   顾客档案（guest / member · 渐进建档）
     │      ├── customer_wallet_passes  Apple / Google Wallet 会员卡（pass_token 哈希）
     │      ├── customer_sessions    长会话登录态
     │      ├── customer_auth_tokens 邮箱免密链接（Magic Link）/ 邮箱验证
     │      ├── customer_referrals   邀请关系
     │      ├── customer_loyalty_ledger 只追加积分流水
     │      └── coupons              券实例（cash / menu_item / buffet_headcount）
     ├── loyalty_rules               每店积分规则（per_visit / per_amount）
     ├── loyalty_reward_tiers        满积分自动发券规则（含 deduct_points 开关）
     ├── loyalty_claim_codes         小票一次性积分认领码
     ├── reservations                (新列) customer_id
     ├── online_takeaway_orders      (新列) customer_id / coupon_id / coupon_amount
     ├── checkout_coupon_selections  呼叫结账或前台关联时选的券（未核销）
     └── session_collected_payments  (新列) customer_id / gross_amount / coupon_id / coupon_amount
```

所有新表：`RLS on，无 policy`——只走服务端 API（service_role），与 `bill_split_ticket_calls` 同一做法。浏览器端（anon / staff cookie）**直接查不到**任何顾客数据。

---

## 2. 表设计

### 2.1 `restaurants` 加一列（Ops 总闸）

| 列 | 类型 | 说明 |
|---|---|---|
| `customer_program_enabled` | boolean not null default false | 只有 Ops 能改；**不**放 `feature_flags` |

需要确认：Ops 写餐厅的现有路径，保证店主 PATCH 改不到这一列。

### 2.2 `customer_program_settings`（店内子配置）

1 店 1 行。活动配置见 `coupon_campaigns`，积分配置见 `loyalty_rules`。**不建 `coupon_discount_mode` 列**——已定券与员工折扣**一律互斥**（有券则整桌 `discount_rate` 视为 0）。

| 列 | 类型 | 说明 |
|---|---|---|
| `restaurant_id` | uuid PK FK → restaurants | |
| `updated_at` / `updated_by_user_id` | | |

### 2.2a `coupon_campaign_themes`（平台主题模板 · Ops 维护）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | uuid PK | |
| `key` | text unique | 如 `christmas`、`valentines`、`easter` |
| `name` | jsonb | `{pt,en,zh}` |
| `default_start_md` / `default_end_md` | text `MM-DD` null | 固定日期节日；复活节、母亲节这类每年变的为 null，激活时由店员填 |
| `suggested_amount` / `suggested_valid_days` | numeric / int | 建议值 |
| `is_active` | boolean | Ops 下架模板不影响店里已激活的活动 |

平台级数据，无 `restaurant_id`；店里只读。

### 2.2b `coupon_campaigns`（店内活动 · 四种一张表）

注册礼、生日礼、邀请礼、主题活动 **共用一张表**，不再一种活动一组列。

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | uuid PK | |
| `restaurant_id` | uuid FK | |
| `kind` | text | `signup` / `birthday` / `referral` / `theme` |
| `theme_id` | uuid null FK → coupon_campaign_themes | 从模板激活才有；自建主题为 null |
| `name` | jsonb null | 主题活动名称（从模板带入后可改） |
| `enabled` | boolean | 开关 |
| `starts_on` / `ends_on` | date null | 活动窗（Lisbon 日期）；null = 不限 |
| `amount` / `valid_days` | numeric(10,2) / int | 券面额 / 有效天数（邀请活动指 **被邀请人**） |
| `inviter_amount` / `inviter_valid_days` | numeric / int null | 仅 `referral`：邀请人的券 |
| `inviter_reward_limit` | int null | 仅 `referral`：每位邀请人最多奖励次数 |
| `auto_issue_on_start` | boolean default false | 仅 `theme`：开始日由 nightly 给全体自动发 |
| `created_at` / `updated_at` / `updated_by_user_id` | | |

唯一：`(restaurant_id, kind) where kind in ('signup','birthday','referral')` —— 这三种每店一条；`theme` 可多条。  
CHECK：`enabled` 时 `amount > 0 and valid_days > 0`；`referral` 时邀请人两列必填。  
编辑活动 **不影响已发的券**（券上有面额快照）。

### 2.3 `customers`（顾客档案 · `guest` / `member` 合一）

关键字段说明：
- 新增 `enrollment_status text not null default 'guest'`：`guest`（订座/外卖留资自动建档）| `member`（主动同意入会）。
- 新增 `member_code text null`：6 位短会员码（无扫码枪时收银台兜底输入），唯一 `(restaurant_id, member_code) where member_code is not null`。
- `birthday` / `password_hash` **改为可空**（支持渐进式建档与邮箱免密/钱包卡主路径）。
- 新增 `tags text[] not null default '{}'` / `preference_note text null`：供前厅预订列表查看忌口、过敏、VIP 偏好。
- 新增 `marketing_email_opt_in_at timestamptz null`（可复用原 `coupon_email_opt_in_at`）：营销同意与交易识别严格分开。

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | uuid PK | |
| `restaurant_id` | uuid FK | |
| `name` | text not null | |
| `phone` | text null | **统一存 E.164**（如 `+351912345678`，默认国家码 +351），登录标识；仅匿名化后为 null |
| `birthday` | date not null | |
| `nif` | text null | |
| `address` | text null | |
| `email` | text null | 存小写 |
| `email_verified_at` | timestamptz null | 找回时绑定的邮箱必须已验证 |
| `password_hash` | text not null | argon2id / bcrypt，**绝不**存明文 |
| `password_changed_at` | timestamptz | 改密后让旧会话失效 |
| `status` | text default `active` | `active` / `disabled`（停用）/ `anonymized`（RGPD 删除：清空个人字段，保留券与台账数字） |
| `invite_code` | text | 邀请链接里的短码；唯一 `(restaurant_id, invite_code)`，不用顾客 id 以免暴露 |
| `coupon_email_opt_in_at` | timestamptz null | 同意接收优惠邮件的时间；null = 不发；退订置 null |
| `preferred_locale` | text | `pt`/`en`/`zh`，邮件语言 |
| `privacy_accepted_at` / `privacy_version` | timestamptz / text | 注册时隐私条款同意记录 |
| `created_at` / `updated_at` | | |

唯一：`(restaurant_id, phone) where phone is not null`；`(restaurant_id, email) where email is not null`；`(restaurant_id, member_code) where member_code is not null`。  
`birthday`、`password_hash`、`phone`、`email` 均可空，由场景约束守住：CHECK：`status='anonymized' OR (enrollment_status='member' AND email is not null) OR (enrollment_status='guest' AND phone is not null)`（堂食正式会员 `Email` 必填；预订/外卖 `guest` 档 `phone` 必填；匿名化后全空）。  
**防撞号**：任何入参命中已有 `member` 的 `email` 或 `phone` 时，服务端只返回「已有会员卡」提示，绝不返回对方档案/积分/券。  
**90 天清理**：未入会的 `guest` 档自最后一次订座/下单起满 90 天置 `anonymized` 并清空个人字段；关联 `reservations` 与 `online_takeaway_orders` 的个人隐私字段一并清理（金额与 `checkout_invoice_tickets` 保留）。
索引：`(restaurant_id, extract(month from birthday), extract(day from birthday))` 供夜间生日扫描（`to_char` 不是 IMMUTABLE，不能建索引）。  
登录防爆破 **不在本表计数、不硬锁账号**（硬锁可被他人故意输错把真顾客锁死）：按「IP + 手机号」逐级延迟，计数放限流存储。

### 2.4 `customer_sessions`（登录态）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | uuid PK | |
| `customer_id` / `restaurant_id` | uuid FK | |
| `token_hash` | text unique | cookie 里放随机令牌，库里只存哈希 |
| `expires_at` | timestamptz | 建议 30 天滑动 |
| `revoked_at` | timestamptz null | 登出 / 改密 / 停用 |
| `created_at` / `last_seen_at` / `user_agent` | | |

cookie 名与员工 Supabase cookie **不同**，middleware 里两边互不识别。

### 2.5 `customer_auth_tokens`（邮箱免密链接 / 邮箱验证 / 可选改密）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | uuid PK | |
| `customer_id` / `restaurant_id` | uuid FK | |
| `purpose` | text | `magic_login` / `email_verify` / `password_reset`（后置可选） |
| `email` | text | 发往哪个邮箱（验证时就是要绑定的那个） |
| `token_hash` | text unique | |
| `expires_at` | timestamptz | 15–60 分钟 |
| `used_at` | timestamptz null | 一次性 |
| `request_ip` | text | 限流用 |
| `created_at` | | |

限流：按 `(customer_id, created_at)`、`(request_ip, created_at)` 计数即可（或复用现有限流组件）。

### 2.5a `customer_referrals`（邀请关系）

| 列 | 类型 | 说明 |
|---|---|---|
| `invitee_customer_id` | uuid PK FK → customers | 一人只能被邀请一次 |
| `inviter_customer_id` | uuid FK → customers | CHECK 不等于 invitee |
| `restaurant_id` | uuid FK | |
| `campaign_id` | uuid null FK → coupon_campaigns | 注册时生效的邀请活动；活动关时为 null（只记关系不发券） |
| `invitee_coupon_id` | uuid null FK → coupons | 被邀请人注册即得 |
| `inviter_coupon_id` | uuid null FK → coupons | 被邀请人 **首次成功结账** 后发（已定） |
| `created_at` / `inviter_rewarded_at` | | |

邀请人的券在收款 RPC 同一事务里发：本次收款券主人是被邀请人、且 `inviter_coupon_id` 为空 → 发券并回填。  
⚠ 未登录的被邀请人结账时系统认不出是他，所以邀请人券要等被邀请人 **登录状态下** 的首次结账。

### 2.6 `coupons`（券实例）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | uuid PK | |
| `restaurant_id` / `customer_id` | uuid FK | |
| `source` | text | `signup` / `birthday` / `referral_invitee` / `referral_inviter` / `theme` / `manual` |
| `campaign_id` | uuid null FK → coupon_campaigns | 活动发的才有；手动发为 null |
| `notified_at` | timestamptz null | 通知邮件已发；防重发 |
| `amount` | numeric(10,2) > 0 | **面额快照**，之后改活动配置不影响 |
| `valid_until` | date | 最后可用日（含当天），按 **Lisbon 日期** 比较 |
| `status` | text default `issued` | `issued` / `redeemed` / `voided`（**不存 expired**） |
| `birthday_year` | int null | 仅生日券；防同年重复 |
| `issued_by_user_id` | uuid null | 手动发券的员工；自动发为 null |
| `redeemed_at` / `redeemed_payment_id` | | 核销时间 + 对应台账行 |
| `voided_at` / `voided_by_user_id` / `void_reason` | | |
| `created_at` | | |

唯一（用数据库兜底"每人一次"）：

- `unique(customer_id) where source='signup'` —— 注册礼一人一张
- `unique(customer_id, birthday_year) where source='birthday'` —— 生日礼一年一张
- `unique(customer_id, campaign_id) where source='theme'` —— 同一主题活动一人一张（重复点发放 / 夜间重跑都不重复）
- `unique(redeemed_payment_id) where not null` —— 一张券只核销到一行台账

CHECK：`status='redeemed'` ⇔ `redeemed_payment_id` 非空；`status='voided'` ⇔ `voided_at` 非空。  
"过期" 只有一个真相：`status='issued' and valid_until < Lisbon 今天`。不另存过期状态，避免夜间没跑时状态与日期打架；列表分区「已过期」由查询算出。

### 2.7 `checkout_coupon_selections`（呼叫结账时选的券）

规则：**每一笔收款最多一张券**，以这一笔的呼叫结账人账户为准。"一笔"就是分单里的一个 `party_id`（整桌 1 个；均摊每份 1 个；按菜每票 1 个），与台账 `session_collected_payments.party_id` 同一个 id，三种模式一张表通吃，不按模式分散存。

| 列 | 类型 | 说明 |
|---|---|---|
| `bill_split_id` | uuid FK → bill_splits | 本桌结账计划 |
| `party_id` | uuid | 哪一笔 |
| `restaurant_id` / `session_id` | uuid FK | |
| `customer_id` | uuid FK → customers | 这一笔的呼叫结账人账户（券只能从这里出） |
| `coupon_id` | uuid FK → coupons | 选的券 |
| `selected_by` | text | `customer`（呼叫时）/ `staff`（结账页调整） |
| `updated_at` | timestamptz | |

主键：`(bill_split_id, party_id)` —— **一笔一张**。  
唯一：`(coupon_id)` —— 一张券同一时间只挂一处（两部手机 / 换桌都不会一券两用）。  
没选券的笔不建行。

谁能改：

| 时机 | 谁 | 能做什么 |
|---|---|---|
| 呼叫结账 | 已登录顾客 | 给 **自己呼叫的这一笔** 从自己账户选 0 或 1 张 |
| 呼叫之后 | 员工（结账页） | 换券 / 去掉券，**只能从该笔 `customer_id` 账户里选**；记 `operation_logs` |
| 前台直接买单（未呼叫/未登录） | 员工（结账页） | 通过「关联会员」（扫钱包卡 / 6 位短码 / 手机号）绑定 `customer_id` 并代选 0 或 1 张券；记 `operation_logs` |

各模式"这一笔的呼叫人"是谁：

| 模式 | 呼叫人 |
|---|---|
| 整桌 | 呼叫结账的那个人 → 整桌那一笔 |
| 按菜 | 每票的呼叫人（与 `bill_split_ticket_calls` 同一人）→ 他那一票 |
| 均摊 | 只有一个呼叫人 → v1 只能给 **他自己那一份** 选券（由他或员工指定是哪一份）；其他份没有已登录呼叫人，不能用券 |

**收款时是唯一裁判**：确认收款 RPC 重新校验（券 `issued`、未过期、属于该行 `customer_id`、本次收款就是该行 `party_id`、总闸开）；不合格就当没券、不核销。取消呼叫 / 票被 unlock 删除 / 关闭总闸时删行只是保持整洁，漏删也不会算错钱。

### 2.8 `session_collected_payments` 加列（核销落点）

现有 `amount` 保持 = **实收**，老报表不受影响。新增：

| 列 | 类型 | 说明 |
|---|---|---|
| `gross_amount` | numeric null | 折前应付 |
| `coupon_id` | uuid null FK → coupons | 抵扣的券主人见 `coupons.customer_id` |
| `coupon_amount` | numeric default 0 | 券抵扣额 = min(面额, 折前应付) |
| `discount_amount` | numeric default 0 | 员工折扣金额（在券后余额上算） |

唯一：`(session_id, party_id) where coupon_id is not null` —— **每一笔只核销一张券**（数据库兜底）。  
等式（CHECK）：`gross_amount - coupon_amount - discount_amount = amount`（gross 非空时）。  
**收款 + 券改 `redeemed`** 必须在 **同一个事务/RPC** 里完成；`client_request_id` 重试幂等照旧。

---

## 3. 关键流程 → 写哪些表

| 动作 | 写入 |
|---|---|
| 注册 | `customers` +1；送礼开且在期 → `coupons`(signup) +1；`customer_sessions` +1 |
| 登录 / 登出 | `customer_sessions` 新增 / 置 `revoked_at` |
| 邮箱免密登录 / 找回卡 | `customer_auth_tokens`（`magic_login`）+1；点击后写 `customer_sessions` +1 |
| 主题活动发放 | 全体或选定会员：批量插 `coupons`(theme)，冲突跳过 |
| 邀请注册 | `customers` +1 → `customer_referrals` +1 → 活动开则被邀请人 `coupons` +1 |
| 夜间任务 | 主题活动 `auto_issue_on_start` 且今天是开始日 → 全体发；生日：`coupons`(birthday) 插入，冲突即跳过（靠唯一索引幂等）。过期无需写库 |
| 呼叫结账（选券） | 现有呼叫写入时同一事务 upsert `checkout_coupon_selections`（这一笔） |
| 员工调整券 | 改 / 删 `checkout_coupon_selections` 该行 + `operation_logs` |
| 员工确认收款 | 一个事务：`session_collected_payments` +1（含券列）→ `coupons` 改 `redeemed` → 删该笔选券行 →（这一笔的呼叫人是待奖励的被邀请人时）给邀请人发券 |
| 作废 | `coupons` 改 `voided`（仅 `issued`）+ 删挂着它的选券行 + `operation_logs` |
| 店员改资料/代重置 | `customers` 更新 + `operation_logs` |
| 顾客申请删除 | `customers` 清空姓名/手机/邮箱/生日/NIF/地址，`status=anonymized`，吊销全部会话；券与台账保留 |

---

## 3.5 一桌多个注册顾客（已定：每笔一张）

1. **每一笔收款最多一张券**：整桌 = 一桌一张；按菜 = 每票一张；均摊 = 每份一张（v1 实际只有呼叫人那一份能用，见 §2.7）。
2. 每一笔的券 **以这一笔的呼叫结账人账户为准**；不能替同桌别人选，也不能把自己的券用到别人那一笔。
3. 员工结账页可调整，但只能在该笔呼叫人的账户里换。
4. **结账页 · 分单详情**：每一行（座位 / 票）标出是否用券，用券行显示「优惠券 −€X」（员工端加券主人名字，顾客端不显示是谁的券）。数据读 `checkout_coupon_selections`（未收款）/ 台账券列（已收款），按 `party_id` 对上该行。

---

## 4. 安全与租户隔离

1. 新表全部 `RLS on，无 policy`，只有服务端能读写；所有查询必须带 `restaurant_id`。
2. 每个 API 先查 `restaurants.customer_program_enabled`，关 → `customer_coupons_disabled`，不写库。
3. 顾客 API 只认顾客 cookie → `customer_sessions`；员工 API 只认 Supabase 员工会话 + `can(...)`。新增能力建议：`customers.view`、`customers.manage`、`coupons.issue`、`coupons.void`。
4. `pass_token`、会话令牌、邮箱令牌（及可选密码）只存哈希；返回给前端的邮箱默认打码。

---

## 5. 评审：需求文档遗漏 / 需要拍板的点

**会直接影响库或账的（建议先定）**

1. **台账"已付清"判定会坏**：现有 `reconcile_split_result_paid_from_ledger` 按"台账实收 ≥ 折后应付"判断票已付。用了券后实收变少，这票会永远"未付"。需要定：判定改用 `gross_amount` 或 `amount + coupon_amount`。（§2.8 已预留列）
2. **收款撤销/退款后券怎么办**：已核销后若收款被撤销，券回到可用还是作废？文档没写。
3. **选券后金额变了**：呼叫后恢复点餐又加菜/改分单，抵扣额按收款那一刻重算——建议写明。
4. **顾客认证方案**：文档只说"隔离"，没定是否用 Supabase Auth。本设计定为 **自建**（理由见 §0），需确认。
5. **有效期写法**：建议定"N 天"一种（§2.2）。

**合规（欧盟 / 葡萄牙必须补）**

6. **RGPD 同意**：注册页需隐私政策勾选（已在 §2.3 加列）。
7. **删除权**：用"匿名化"满足（§2.3 `anonymized`、§3）；需写进产品文档。
8. **营销同意**：若以后要发生日祝福/营销邮件，需单独勾选；v1 不发营销可注明。

**细节缺口**

9. **手机号格式**：需统一 E.164 + 国家码默认 `+351`，否则同一人可注册两次。
10. **2 月 29 日生日**：非闰年哪天发（建议 2 月 28 日）。
11. **夜间任务漏跑**：某晚没跑，第二天要不要补发昨天的寿星（建议回看 N 天，唯一索引保证不重复）。
12. **"生日年"口径**：文档留了"自然年或营业年"，建议直接定 Lisbon 自然年。
13. **Resend 免费额度是全平台共享**（100 封/天所有店加起来），店多了会不够；需要监控或预算。
14. **登录防爆破**：登录本身也要限流（逐级延迟，不硬锁，见 §2.3）。
15. **顾客自助改资料/改密码/改手机号**：文档只说"本店资料"，没写能改哪些；改手机号是否需验证。
16. **总闸关时已选的券**：收款时一律视为无效（§2.7）。
17. **报表口径**：营业额、日统计（analytics）里券抵扣算不算收入、是否单列"券抵扣总额"。
18. **手动发券上限**：员工单张最大面额/每日数量要不要限，防内部滥发。
19. ~~整桌/均摊的「这一笔」标识~~：已定用 `party_id`（§2.7）。
20. ~~一桌多注册顾客~~：已定每笔一张（§3.5）。
22. ~~邀请人奖励时机~~：已定首次登录结账后发。
23. **邀请链接防滥用**：同一设备/IP 短时间大量注册要限流。
24. **发券邮件**：已定走邮件（产品 §6.5）。需 Resend 付费档；群发要分批、失败可重试；不建发送记录表也行，但建议 `coupons.notified_at` 防重复发。
21. **均摊多人用券**：v1 只有呼叫人那一份能用券；若要每人都能用，需要顾客先认领自己那一份（后续）。

---

## 6. 终极版新增表与列（2026-12-30）

> 以下表均遵循 `RLS on，无 policy`，只走服务端 service_role；所有查询必须带 `restaurant_id`。

### 6.1 `customer_wallet_passes`（Apple / Google Wallet 数字会员卡）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | uuid PK | |
| `restaurant_id` / `customer_id` | uuid FK | 所属门店与正式会员 |
| `platform` | text | `apple` / `google` / `web_preview`（证书未就绪前的网页同款二维码卡） |
| `pass_token_hash` | text unique | 二维码与卡片背面链接只放随机明文 token，库里只存 SHA-256 哈希；可吊销/轮换 |
| `apple_serial_number` | text nullable unique | Apple `.pkpass` 序列号 |
| `apple_auth_token_hash` | text nullable | Apple PassKit Web Service 更新鉴权哈希 |
| `apple_push_tokens` | jsonb not null default `'[]'` | 已登记的设备 APNs 推送令牌列表 |
| `google_object_id` | text nullable unique | Google Wallet Loyalty Object ID |
| `last_synced_at` | timestamptz nullable | 最近一次推送卡面更新的时间 |
| `revoked_at` | timestamptz nullable | 挂失/换卡时置空停用 |
| `created_at` / `updated_at` | timestamptz | |

### 6.2 `coupons` 权益扩展（支持单品券与人头费券）

在原有 `coupons` 表上新增（`amount` 对 `cash` 券为面额；对非现金券可空或作估值展示）：

| 列 | 类型 | 说明 |
|---|---|---|
| `reward_type` | text not null default `'cash'` | `cash`（现金券）/ `menu_item`（单品券）/ `buffet_headcount`（人头费券） |
| `reward_payload` | jsonb not null default `'{}'` | `cash`: `{min_spend_eur?}`；`menu_item`: `{menu_item_id, qty}`；`buffet_headcount`: `{side: 'adult'\|'child', count}` |

`coupon_campaigns` 同步增加同名 `reward_type` / `reward_payload`，发券时快照写入 `coupons`。

### 6.3 `loyalty_rules`（每店 1 行 · 积分算法）

| 列 | 类型 | 说明 |
|---|---|---|
| `restaurant_id` | uuid PK FK → restaurants | |
| `enabled` | boolean not null default false | 积分开关（受 Ops 总闸约束） |
| `earn_mode` | text not null default `'per_amount'` | `per_visit`（按消费次数）/ `per_amount`（按消费金额） |
| `points_per_unit` | numeric(10,2) not null default 1 | `per_visit`: 每次得分；`per_amount`: 每满 `amount_unit_eur` 得分 |
| `amount_unit_eur` | numeric(10,2) not null default 1 | 仅 `per_amount` 生效（如 `1` = 每 €1，`10` = 每 €10） |
| `min_spend_eur` | numeric(10,2) not null default 0 | 单笔最低消费门槛（防刷） |
| `updated_at` / `updated_by_user_id` | | |

### 6.4 `loyalty_reward_tiers`（满 X 积分自动发券规则）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | uuid PK | |
| `restaurant_id` | uuid FK → restaurants | |
| `name` | jsonb not null default `'{}'` | `{pt,en,zh}` 规则标题 |
| `threshold_points` | int not null CHECK (> 0) | 触发所需积分 |
| `deduct_points` | boolean not null default true | `true` = 扣分兑换（默认）；`false` = 累计达标不扣分 |
| `reward_type` | text not null | `cash` / `menu_item` / `buffet_headcount` |
| `reward_amount` | numeric(10,2) nullable | 仅 `cash` |
| `reward_payload` | jsonb not null default `'{}'` | 券明细快照规则 |
| `valid_days` | int not null CHECK (> 0) | 发放后有效天数 |
| `enabled` | boolean not null default true | |
| `sort_order` | int not null default 0 | |
| `created_at` / `updated_at` | timestamptz | |

### 6.5 `customer_loyalty_ledger`（只追加积分流水）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | uuid PK | |
| `restaurant_id` / `customer_id` | uuid FK | |
| `delta` | int not null CHECK (`delta <> 0`) | 正数入账，负数扣减/冲回 |
| `reason` | text not null | `earn_dine_in` / `earn_takeaway` / `refund_reversal` / `tier_redeem` / `manual_adjust` |
| `source_type` | text nullable | `session_payment` / `takeaway_order` / `loyalty_tier` / `manual` |
| `source_id` | uuid nullable | 来源业务记录 ID（幂等用：`UNIQUE(restaurant_id, reason, source_id) where source_id is not null`） |
| `note` | text nullable | 手动调整备注 |
| `created_by_user_id` | uuid nullable | 自动为 null，手动为员工 |
| `created_at` | timestamptz not null default now() | |

### 6.6 三线业务表外键衔接（只加可空列，不改主流程）

| 表 | 新增列 | 说明 |
|---|---|---|
| `reservations` | `customer_id uuid null FK → customers(id) ON DELETE SET NULL` | 提交预订按 E.164 手机号自动匹配/建 `guest` 档 |
| `online_takeaway_orders` | `customer_id uuid null FK → customers(id) ON DELETE SET NULL`、`coupon_id uuid null FK → coupons(id)`、`coupon_amount numeric(10,2) not null default 0` | 下单认人、支付完成核销券、完单记积分、退款冲回 |
| `session_collected_payments` | `customer_id uuid null FK → customers(id) ON DELETE SET NULL` | 堂食收款直接记录关联会员（含收银台扫码/输码认人、未用券但需攒分场景） |

### 6.7 `loyalty_claim_codes`（小票一次性积分认领码）

仅在消费完成且未绑定会员时生成，印在纸质小票底部供客人普通相机扫码认领（防重、默认 7 天过期）。

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | uuid PK | |
| `restaurant_id` | uuid FK → restaurants | |
| `code_hash` | text not null unique | 二维码只放随机明文短码，库里存 SHA-256 哈希 |
| `source_type` | text not null | `session_payment` / `takeaway_order` |
| `source_id` | uuid not null | 来源消费记录 ID；`UNIQUE(restaurant_id, source_type, source_id)` 保证一笔消费只出一个码 |
| `points_amount` | int not null CHECK (> 0) | 可认领积分数（生成时按门店规则快照） |
| `expires_at` | timestamptz not null | 默认 `created_at + interval '7 days'` |
| `claimed_by_customer_id` | uuid nullable FK → customers(id) | 认领人；非空即已使用，不可再领 |
| `claimed_at` | timestamptz nullable | |
| `created_at` | timestamptz not null default now() | |
