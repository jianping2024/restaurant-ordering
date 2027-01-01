# 客户计划 · 数据库设计（终极版 · 定稿）

> **状态：评审修订定稿（2027-01-01 瘦身统一版 · 唯一技术与库表权威）· 待迁移落库**  
> **产品与排期（唯一产品权威）**：[`../product/customer-registration-coupons.zh.md`](../product/customer-registration-coupons.zh.md)（含三大轨道与 6 期顺序 §16）  
> **预订升级联动**：[`../product/reservation-checkin-and-events.zh.md`](../product/reservation-checkin-and-events.zh.md)  
> **落库后**：同步 [`../ai-schema.md`](../ai-schema.md)；迁移只新增，不改历史。

---

## 0. 一句话

**顾客不进 Supabase Auth**，使用本模块独立的 `customers` + `customer_sessions` 登录；验证邮件同时给 **6 位数字验证码 + 一键链接**（未验证通过前不落 `customers` 占坑）；发券以**客人用积分主动换券**和**店方后台主动发券**为主（自动发券活动全部做成默认关闭的开关）；核销**必须足额抵扣且抵后实收必须 `> €0.00`**（禁止 100% 免单），堂食与线上外卖共用同一套 `coupons` 资产表。

为什么不用 Supabase Auth：

1. 产品要求顾客与员工 **彻底隔离**——不同表、不同 cookie，员工会话天然拿不到顾客身份，反之亦然。
2. 顾客 **按店** 建档（同一邮箱或手机号在 A、B 店是两个独立档案），Supabase Auth 用户全局唯一，套不上。
3. 云端与 on-prem 同一套表与逻辑，发信与钱包卡私钥统一留在中央 Ops 中继（`noreply@mail.oulin.eu`）。

---

## 1. 总览

```text
restaurants ──(新列) customer_program_enabled  ← Ops 总闸
     │
     ├── customer_program_settings   店内风控与通知设置（1 店 1 行：发券邮件开关默认关、手动发券上限）
     ├── coupon_campaigns            店内活动（注册/生日/邀请/主题，自动开关默认全关）← coupon_campaign_themes
     ├── customers                   顾客档案（guest / member · 未验证不占坑 · 不做 90 天自动删）
     │      ├── customer_wallet_passes  数字会员卡（先做 Apple Wallet `.pkpass`，Google 后置；pass_token 哈希仅收银可扫）
     │      ├── customer_sessions       浏览器长会话（mesa_customer_session）
     │      ├── customer_auth_tokens    6 位数字验证码哈希 + 一键链接哈希 + 待验证入会草稿
     │      ├── customer_referrals      邀请关系（首笔实付完成后发邀请人券）
     │      ├── customer_loyalty_ledger 只追加整数积分流水（退单冲回最低至 0）
     │      └── coupons                 券实例（cash / menu_item / buffet_headcount）
     ├── customer_auth_attempts      按 IP / 标识限流计数
     ├── loyalty_rules               每店整数积分规则（per_visit / per_amount，按扣券后实收算）
     ├── loyalty_reward_tiers        顾客自助积分兑换菜单（无自动扣分发券）
     ├── reservations                (新列) customer_id
     ├── online_takeaway_orders      (新列) customer_id / coupon_id / coupon_amount
     ├── checkout_coupon_selections  堂食待收款选券（取消呼叫/并台/转台自动释放）
     └── session_collected_payments  (新列) customer_id / coupon_id / coupon_amount（复用已有 gross_amount）
```

> **已作废不建**：`loyalty_claim_codes`（纸质小票底部积分认领二维码已取消）。

所有新表：`RLS on，无 policy`，撤销 `anon` / `authenticated` 直接读写权限——只走服务端 API / `SECURITY DEFINER` RPC（`service_role`）。

### 1.1 六个限界上下文（唯一拆法）与聚合不变量

| 上下文 | 拥有 | 禁止 / 核心不变量 |
|---|---|---|
| **A. 能力开关与风控参数** | `restaurants.customer_program_enabled`、`customer_program_settings` | 禁止塞进 `feature_flags` 或在开关表堆活动细则 |
| **B. 顾客身份与钱包卡** | `customers`（`guest`/`member`、`member_code`、`email_hmac`、`acquisition_source`）、`customer_wallet_passes`（先做 `web_preview` + Apple `.pkpass`，Google 枚举占位后置）、`customer_sessions`、`customer_auth_tokens`、`customer_auth_attempts` | 未验证邮箱前不落 `customers` 占坑；禁止向顾客端暴露 `tags`/`preference_note`/历史订座；`pass_token` 仅限收银扫码不可网页免登；不进 Supabase Auth；不把平台私钥放 on-prem 店机；不做 90 天自动删，仅一键匿名化（留 `email_hmac`） |
| **C. 发券运营** | `coupon_campaign_themes`、`coupon_campaigns`、`customer_referrals` | 所有自动发券开关默认 `false`；`signup`/`birthday`/`referral` 每店每种至多 1 条；改活动配置不改已发券快照；邀请人券须等被邀请人首笔实付完成后发放 |
| **D. 券资产** | `coupons` | 必属 1 个 Customer；`issued → redeemed \| voided`（过期由日期实时推导）；禁止抵销 ≥ 100% 消费（抵后实付必 `> €0`）；单品/人头券必须足额整份且单价 `> €0`；员工手发现金券受权限与上限约束 |
| **E. 三线业务衔接（防腐层）** | `checkout_coupon_selections`；`reservations.customer_id`；`online_takeaway_orders.customer_id/coupon_id/coupon_amount`；`session_collected_payments.customer_id/coupon_id/coupon_amount`（复用已有 `gross_amount`） | 不复制预订/外卖/分单/收款/发票主流程；一张券全局同时最多挂一处；仅报手机号只能攒分不能选券；取消呼叫/恢复点单/并台/转台/外卖拒单自动释放未核销券；券与员工 `discount_rate` 互斥；所有营业额按扣券后实收算 |
| **F. 积分账本** | `loyalty_rules`、`loyalty_reward_tiers`、`customer_loyalty_ledger` | 全程整数分，按扣券后实收（外卖不含配送费）；无流水禁止改余额；退单冲回最低至 0 不出负分；不做自动扣分发券，一律由客人主动点兑换 |

**明确不建的表与列**：不建 `loyalty_claim_codes`（小票认领二维码已作废）；不在 `customer_program_settings` 建 `coupon_discount_mode`（固定互斥）；不在 `loyalty_reward_tiers` 建 `deduct_points`（固定主动扣分兑换）；不为整桌/均摊/按菜各建一套选券表；不在 `customers` 冗余当前桌/party；不在 `coupons` 存 `table_id`/`session_id`；不用 Realtime presence 认会员。

**改表评审自检（新增任何列前必过）**：① 新列归属 A–F 哪一个？答不出不准加；② 是否复制了现有结账/发票主数据？禁止；③ 是否让游客 Realtime 承担会员身份或向店机下发私钥？禁止；④ 核心不变量能否用唯一索引 / CHECK / 单一 RPC 守住？须指明落点；⑤ 总闸关时能否完全不读新表且旧结账与报表不变？必须能。

---

## 2. 表结构详细定义（唯一合并版）

### 2.1 `restaurants` 加一列（Ops 总闸）

| 列 | 类型 | 说明 |
|---|---|---|
| `customer_program_enabled` | `boolean not null default false` | 仅 Ops `/api/ops/restaurants/[id]` 白名单可改；**不**放店主 `feature_flags` |

### 2.2 `customer_program_settings`（店内风控与通知设置 · 1 店 1 行）

活动开关在 `coupon_campaigns`，积分开关在 `loyalty_rules`；本表只存店级通用风控与通知配置（**不建 `coupon_discount_mode` 列**，券与员工折扣固定互斥）。

| 列 | 类型 | 说明 |
|---|---|---|
| `restaurant_id` | `uuid PK FK → restaurants(id) ON DELETE CASCADE` | |
| `coupon_email_notification_enabled` | `boolean not null default false` | 发券时是否顺带发促销通知邮件；**默认关闭**（平时发券仅免费推送刷新手机钱包卡面，保护 Resend 发信额度） |
| `manual_coupon_max_amount_eur` | `numeric(10,2) not null default 100 CHECK (> 0)` | 非店主员工手动发放单张现金券的最高面额上限（店主 `owner_id` 本人不受限） |
| `updated_at` | `timestamptz not null default now()` | |
| `updated_by_user_id` | `uuid null FK → auth.users(id) ON DELETE SET NULL` | |

### 2.3 `coupon_campaign_themes`（平台主题模板 · Ops 维护）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | `uuid PK default gen_random_uuid()` | |
| `key` | `text not null unique` | 如 `new_year`、`valentines`、`easter`、`santos_populares`、`christmas` |
| `name` | `jsonb not null` | `{pt,en,zh}` |
| `default_start_md` / `default_end_md` | `text null` | `MM-DD`；复活节/母亲节等浮动节日为 `null`，激活时由店方填 |
| `reward_type` | `text not null default 'cash'` | `cash` / `menu_item` / `buffet_headcount` |
| `suggested_amount` | `numeric(10,2) null` | `cash` 时建议面额（`> 0`）；非现金券为 `null` |
| `suggested_payload` | `jsonb not null default '{}'` | 建议权益规则 |
| `suggested_valid_days` | `int not null CHECK (> 0)` | 建议有效天数 |
| `is_active` | `boolean not null default true` | Ops 下架模板不影响店内已激活的活动 |

### 2.4 `coupon_campaigns`（店内活动 · 四种共用一表 · 自动开关默认全关）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | `uuid PK default gen_random_uuid()` | |
| `restaurant_id` | `uuid not null FK → restaurants(id) ON DELETE CASCADE` | |
| `kind` | `text not null` | `'signup' \| 'birthday' \| 'referral' \| 'theme'` |
| `theme_id` | `uuid null FK → coupon_campaign_themes(id) ON DELETE SET NULL` | 从模板激活才有；自建主题为 `null` |
| `name` | `jsonb null` | `{pt,en,zh}` 主题活动名称 |
| `enabled` | `boolean not null default false` | **所有活动默认关闭（`false`）**；Cloud 门店全关时零后台任务开销 |
| `starts_on` / `ends_on` | `date null` | 活动窗（按门店时区 `restaurants.timezone` 日期比较）；`null` = 不限 |
| `reward_type` | `text not null default 'cash'` | `'cash' \| 'menu_item' \| 'buffet_headcount'`（`referral` 指**被邀请人**券种） |
| `amount` | `numeric(10,2) null` | **仅 `reward_type = 'cash'` 必填且 `> 0`**；单品券/人头费券必须为 `null` |
| `reward_payload` | `jsonb not null default '{}'` | `cash`: `{min_spend_eur?}`；`menu_item`: `{menu_item_id, qty}`；`buffet_headcount`: `{side: 'adult'\|'child', count}` |
| `valid_days` | `int not null CHECK (> 0)` | 发放日起有效天数 |
| `inviter_reward_type` | `text null` | 仅 `referral`：邀请人券种 |
| `inviter_amount` | `numeric(10,2) null` | 仅 `referral` 且 `inviter_reward_type = 'cash'` 时 `> 0` |
| `inviter_reward_payload` | `jsonb null` | 仅 `referral`：邀请人券明细 |
| `inviter_valid_days` | `int null` | 仅 `referral`：`> 0` |
| `inviter_reward_limit` | `int null CHECK (inviter_reward_limit IS NULL OR inviter_reward_limit > 0)` | 仅 `referral`：每位邀请人累计奖励上限 |
| `auto_issue_on_start` | `boolean not null default false` | 仅 `theme`：是否在 `starts_on` 当天由夜间任务自动群发（**默认关闭**，主路径为后台人工点发放） |
| `created_at` / `updated_at` | `timestamptz not null default now()` | |
| `updated_by_user_id` | `uuid null FK → auth.users(id) ON DELETE SET NULL` | |

约束与索引：
- 部分唯一索引：`UNIQUE (restaurant_id, kind) WHERE kind IN ('signup', 'birthday', 'referral')`（这三种每店至多一条，`theme` 可多条）。
- CHECK（券种与金额一致）：`(reward_type = 'cash' AND amount > 0) OR (reward_type IN ('menu_item', 'buffet_headcount') AND amount IS NULL)`。
- CHECK（邀请活动完整性）：`kind <> 'referral' OR (inviter_reward_type IS NOT NULL AND inviter_valid_days > 0 AND ((inviter_reward_type = 'cash' AND inviter_amount > 0) OR (inviter_reward_type IN ('menu_item', 'buffet_headcount') AND inviter_amount IS NULL)))`。

### 2.5 `customers`（顾客档案 · `guest` / `member` 合一 · 未验证不占坑）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | `uuid PK default gen_random_uuid()` | |
| `restaurant_id` | `uuid not null FK → restaurants(id) ON DELETE CASCADE` | |
| `enrollment_status` | `text not null default 'guest'` | `'guest'`（订座/外卖留资自动建档）\| `'member'`（已通过邮箱验证正式领卡） |
| `status` | `text not null default 'active'` | `'active'` \| `'disabled'`（停用）\| `'anonymized'`（RGPD 人工一键匿名化） |
| `member_code` | `text null` | 6 位大写字母+数字短会员码（排除易混淆字符 `0/O/1/I`）；无扫码枪时收银台核销凭证 |
| `name` | `text null` | 活跃行非空；仅 `anonymized` 后置 `null` |
| `phone` | `text null` | **统一存 E.164**（如 `+351912345678`）；堂食 `member` 可空，订座/外卖 `guest` 非空；`anonymized` 后置 `null` |
| `email` | `text null` | 存 `lower(btrim(email))`；`member` 必填且必已验证；`anonymized` 后置 `null` |
| `email_verified_at` | `timestamptz null` | `member` 必非空 |
| `email_hmac` | `text null` | 服务端密钥计算的 `HMAC-SHA256(restaurant_id \|\| ':' \|\| lower(email))`；**RGPD 匿名化清空明文 `email` 后保留本字段**，仅用于拦截同一邮箱反复「注销→重注册」骗取注册礼/邀请礼 |
| `birthday` | `date null` | **可空**（渐进式补填） |
| `nif` | `text null` | 9 位葡萄牙税号（可选，复用 `validatePortugueseNif`） |
| `address` | `text null` | 可选 |
| `tags` | `text[] not null default '{}'` | **仅员工后台可见**：忌口、过敏、VIP 标签；顾客端 API 严禁返回 |
| `preference_note` | `text null` | **仅员工后台可见**：前厅服务偏好备注；顾客端 API 严禁返回 |
| `password_hash` | `text null` | **可空**（主路径为钱包卡 + 邮箱验证码/链接，不强制密码） |
| `password_changed_at` | `timestamptz null` | |
| `invite_code` | `text null` | `member` 专属短邀请码（不暴露 `customer_id`） |
| `acquisition_source` | `text null` | **可空首次获客来源标签**（`CHECK (acquisition_source IS NULL OR acquisition_source ~ '^[a-z0-9_-]{1,32}$')`，与 `reservations.source` 同构；如 `uber` / `glovo` / `dinein` / `whatsapp` / `reservation` / `referral`）；非 PII，RGPD 匿名化后可保留用于统计拉新效果 |
| `marketing_email_opt_in_at` | `timestamptz null` | 单独勾选同意接收优惠通知邮件的时间；`null` = 不发；退订置 `null` |
| `preferred_locale` | `text not null default 'pt'` | `'pt' \| 'en' \| 'zh'` |
| `privacy_accepted_at` / `privacy_version` | `timestamptz null` / `text null` | 入会隐私告知确认记录 |
| `created_at` / `updated_at` | `timestamptz not null default now()` | |

约束与索引：
- 活跃唯一索引（匿名化后释放明文唯一键）：
  - `UNIQUE (restaurant_id, phone) WHERE phone IS NOT NULL AND status <> 'anonymized'`
  - `UNIQUE (restaurant_id, email) WHERE email IS NOT NULL AND status <> 'anonymized'`
  - `UNIQUE (restaurant_id, member_code) WHERE member_code IS NOT NULL AND status <> 'anonymized'`
  - `UNIQUE (restaurant_id, invite_code) WHERE invite_code IS NOT NULL AND status <> 'anonymized'`
- 身份完整性 CHECK（**数据库级防未验证邮箱占坑**）：
  ```sql
  CHECK (
    status = 'anonymized'
    OR (
      name IS NOT NULL
      AND (
        (enrollment_status = 'member' AND email IS NOT NULL AND email_verified_at IS NOT NULL AND member_code IS NOT NULL)
        OR (enrollment_status = 'guest' AND phone IS NOT NULL)
      )
    )
  )
  ```
- 生日扫描索引：`(restaurant_id, extract(month from birthday), extract(day from birthday)) WHERE status = 'active' AND enrollment_status = 'member' AND birthday IS NOT NULL`。
- **不做 90 天自动清理**：不自动改动 `customers`、`reservations`、`online_takeaway_orders`（同步移除现网 `create_reservation` 内的 90 天自动擦除与前端“90 天自动删除”文案，统一由后台「一键匿名化」响应 RGPD 删除请求）。

### 2.6 `customer_wallet_passes`（数字会员卡 · 先做 Apple Wallet，Google 后置）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | `uuid PK default gen_random_uuid()` | |
| `restaurant_id` / `customer_id` | `uuid not null FK` | 所属门店与正式会员 |
| `platform` | `text not null` | `'apple' \| 'google' \| 'web_preview'`（首期实现 `web_preview` 与 `apple`；枚举预留 `google` 避免后续改表） |
| `pass_token_hash` | `text not null unique` | 正面二维码随机明文 `pass_token` 的 SHA-256 哈希；**仅员工端收银接口可识别**，不可用于顾客网页登录；挂失/换手机时可轮换吊销 |
| `apple_serial_number` | `text null unique` | Apple `.pkpass` 序列号 |
| `apple_auth_token_hash` | `text null` | Apple PassKit Web Service 设备回调鉴权哈希 |
| `apple_push_tokens` | `jsonb not null default '[]'` | 已注册设备的 APNs 推送令牌列表（实际推送由中央 Ops 持有证书发出） |
| `google_object_id` | `text null unique` | 占位字段：Google Wallet 后置阶段启用 |
| `last_synced_at` | `timestamptz null` | 最近一次推送卡面更新的时间 |
| `revoked_at` | `timestamptz null` | 挂失/轮换/匿名化时置非空停用 |
| `created_at` / `updated_at` | `timestamptz not null default now()` | |

### 2.7 `customer_sessions`（顾客浏览器长会话）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | `uuid PK default gen_random_uuid()` | |
| `restaurant_id` / `customer_id` | `uuid not null FK` | |
| `token_hash` | `text not null unique` | cookie `mesa_customer_session` 内存随机令牌，库里只存 SHA-256 哈希 |
| `expires_at` | `timestamptz not null` | 30 天滑动续期 |
| `revoked_at` | `timestamptz null` | 登出 / 停用 / 匿名化时吊销 |
| `created_at` / `last_seen_at` | `timestamptz not null default now()` | |
| `user_agent` | `text null` | |

### 2.8 `customer_auth_tokens`（6 位数字验证码 + 一键链接 + 待验证入会草稿）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | `uuid PK default gen_random_uuid()` | |
| `restaurant_id` | `uuid not null FK → restaurants(id) ON DELETE CASCADE` | |
| `customer_id` | `uuid null FK → customers(id) ON DELETE CASCADE` | **可空**：新客首次堂食领卡尚未落 `customers` 时为 `null`；老会员登录或 `guest` 升级时指向对应 `customer_id` |
| `purpose` | `text not null` | `'enroll_verify' \| 'magic_login' \| 'email_change'` |
| `email` | `text not null` | 发往的目标小写邮箱 |
| `otp_code_hash` | `text not null` | 6 位数字验证码的哈希（供客人在当前结账页直接输入，不跳出微信/当前浏览器） |
| `token_hash` | `text not null unique` | 邮件内一键链接的随机长令牌哈希（供电脑端或换手机点击直接登录） |
| `pending_payload` | `jsonb null` | `enroll_verify` 时暂存 `{name, phone?, birthday?, nif?, marketing_opt_in, preferred_locale, inviter_code?, privacy_version}`；验证通过时在同一事务内创建/升级 `customers` |
| `attempt_count` | `int not null default 0` | 6 位验证码输错计数；`>= 5` 该条 token 立即作废（防暴力穷举 6 位码），需重新发码 |
| `expires_at` | `timestamptz not null` | 默认 15 分钟有效 |
| `used_at` | `timestamptz null` | 验证成功后置非空（一次性消费） |
| `request_ip` | `text null` | 限流用 |
| `created_at` | `timestamptz not null default now()` | |

### 2.9 `customer_auth_attempts`（接口防爆破限流）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | `bigint generated always as identity PK` | |
| `restaurant_id` | `uuid not null FK → restaurants(id) ON DELETE CASCADE` | |
| `bucket_key` | `text not null` | 如 `ip:{ip}`、`email:{email}`、`member_code:{ip}` |
| `created_at` | `timestamptz not null default now()` | 夜间任务顺带清理 `> 24h` 的计数行 |

### 2.10 `customer_referrals`（邀请关系）

| 列 | 类型 | 说明 |
|---|---|---|
| `invitee_customer_id` | `uuid PK FK → customers(id) ON DELETE CASCADE` | 一人只能被邀请一次 |
| `inviter_customer_id` | `uuid not null FK → customers(id) ON DELETE CASCADE` | `CHECK (inviter_customer_id <> invitee_customer_id)` |
| `restaurant_id` | `uuid not null FK → restaurants(id) ON DELETE CASCADE` | |
| `invitee_email_hmac` | `text not null` | `UNIQUE (restaurant_id, invitee_email_hmac)` —— 即使未来匿名化后重注册，同一邮箱也绝不二次触发邀请奖励 |
| `campaign_id` | `uuid null FK → coupon_campaigns(id) ON DELETE SET NULL` | 入会时开启的邀请活动；活动关时为 `null` |
| `invitee_coupon_id` | `uuid null FK → coupons(id) ON DELETE SET NULL` | 被邀请人验证邮箱入会时所得券 |
| `inviter_coupon_id` | `uuid null FK → coupons(id) ON DELETE SET NULL` | 被邀请人完成**首笔已关联实付消费（堂食收款完成 / 外卖 `completed`）**后发放并回填 |
| `created_at` | `timestamptz not null default now()` | |
| `inviter_rewarded_at` | `timestamptz null` | |

### 2.11 `coupons`（券实例 · 三类券统一）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | `uuid PK default gen_random_uuid()` | |
| `restaurant_id` / `customer_id` | `uuid not null FK` | |
| `source` | `text not null` | `'loyalty_redeem' \| 'manual' \| 'theme' \| 'signup' \| 'birthday' \| 'referral_invitee' \| 'referral_inviter'` |
| `campaign_id` | `uuid null FK → coupon_campaigns(id) ON DELETE SET NULL` | 活动发放时记录 |
| `loyalty_tier_id` | `uuid null FK → loyalty_reward_tiers(id) ON DELETE SET NULL` | 积分主动兑换时记录 |
| `reward_type` | `text not null default 'cash'` | `'cash' \| 'menu_item' \| 'buffet_headcount'` |
| `amount` | `numeric(10,2) null` | **仅 `reward_type = 'cash'` 非空且 `> 0`**（现金面额快照）；单品券/人头费券为 `null` |
| `reward_payload` | `jsonb not null default '{}'` | 发放时快照：`cash`: `{min_spend_eur?}`；`menu_item`: `{menu_item_id, name_snapshot: {pt,en,zh}, qty}`；`buffet_headcount`: `{side: 'adult'\|'child', count}` |
| `valid_until` | `date not null` | 最后可用日（含当天），按门店时区 `restaurants.timezone` 当前日期比较 |
| `status` | `text not null default 'issued'` | `'issued' \| 'redeemed' \| 'voided'`（**不存 `expired`**） |
| `customer_email_hmac` | `text null` | 发放时顾客的 `email_hmac`（防匿名化后重注册二刷 `signup` 礼） |
| `birthday_year` | `int null` | 仅 `source = 'birthday'`；防同年重发 |
| `notified_at` | `timestamptz null` | 发券邮件通知已发时间（仅邮件开关开启时写，防重发） |
| `issued_by_user_id` | `uuid null FK → auth.users(id) ON DELETE SET NULL` | 员工手动发券操作人 |
| `redeemed_at` | `timestamptz null` | 核销时间 |
| `redeemed_payment_id` | `uuid null FK → session_collected_payments(id) ON DELETE RESTRICT` | 堂食收款核销落点 |
| `redeemed_takeaway_order_id` | `uuid null FK → online_takeaway_orders(id) ON DELETE RESTRICT` | 线上外卖独立收款核销落点 |
| `voided_at` / `voided_by_user_id` / `void_reason` | `timestamptz / uuid / text null` | 生前人工手动生前作废记录 |
| `created_at` | `timestamptz not null default now()` | |

约束与唯一索引（数据库级兜底）：
- `CHECK ((reward_type = 'cash' AND amount > 0) OR (reward_type IN ('menu_item', 'buffet_headcount') AND amount IS NULL))`
- `CHECK ((status = 'redeemed') = (num_nonnulls(redeemed_payment_id, redeemed_takeaway_order_id) = 1 AND redeemed_at IS NOT NULL))` —— 精确绑定且仅绑定一笔堂食收款或一笔外卖订单。
- `CHECK ((status = 'voided') = (voided_at IS NOT NULL))`
- `UNIQUE (customer_id) WHERE source = 'signup'` + `UNIQUE (restaurant_id, customer_email_hmac) WHERE source = 'signup' AND customer_email_hmac IS NOT NULL` —— 注册礼一人一邮箱终身一次。
- `UNIQUE (customer_id, birthday_year) WHERE source = 'birthday'` —— 生日礼一年一次。
- `UNIQUE (customer_id, campaign_id) WHERE source = 'theme'` —— 同一主题活动一人一次。
- `UNIQUE (redeemed_payment_id) WHERE redeemed_payment_id IS NOT NULL` + `UNIQUE (redeemed_takeaway_order_id) WHERE redeemed_takeaway_order_id IS NOT NULL` —— 一笔收款/一单外卖最多核销一张券。

### 2.12 `checkout_coupon_selections`（堂食待收款选券）

| 列 | 类型 | 说明 |
|---|---|---|
| `bill_split_id` | `uuid not null FK → bill_splits(id) ON DELETE CASCADE` | 本桌结账计划 |
| `party_id` | `uuid not null` | 对应分单的 `party_id`（整桌 1 个；均摊每份 1 个；按菜每票 1 个） |
| `restaurant_id` | `uuid not null FK → restaurants(id) ON DELETE CASCADE` | |
| `session_id` | `uuid not null FK → table_sessions(id) ON DELETE CASCADE` | |
| `customer_id` | `uuid not null FK → customers(id) ON DELETE CASCADE` | 绑定的会员（券必须属于该 `customer_id`） |
| `coupon_id` | `uuid not null FK → coupons(id) ON DELETE CASCADE` | 选定的券 |
| `selected_by` | `text not null` | `'customer'`（手机呼叫时）\| `'staff'`（收银台扫钱包卡 / 输 6 位短码代选） |
| `updated_at` | `timestamptz not null default now()` | |

主键与防锁死规则：
- 主键：`PRIMARY KEY (bill_split_id, party_id)` —— 一笔最多选一张。
- 唯一：`UNIQUE (coupon_id)` —— 堂食内不可一券两挂；写入前同时校验该 `coupon_id` 未被任何进行中的 `online_takeaway_orders` 占用。
- **自动清理释放点**（防券被死记录锁住）：
  1. 按菜分单客人或员工解锁票（`individual_checkout_apply(unlock)` 删票）→ 同一事务 `DELETE FROM checkout_coupon_selections WHERE bill_split_id = ... AND party_id = ...`；
  2. 恢复点单导致分单置 `cancelled`（`resume_table_session_ordering`）、关台取消分单（`close_table_session_operational` / `close_table_session_manual`）、并台关闭源会话（`merge_table_sessions`）→ 同一事务删除对应 `session_id` / `bill_split_id` 下未核销的选券行；
  3. 员工在后台作废优惠券（`status -> 'voided'`）或整桌设置员工折扣 `discount_rate > 0`（前端先弹窗确认）→ 同一事务删除对应选券行。

### 2.13 三线业务表扩展（只加可空/默认列，100% 兼容历史数据）

#### A. `session_collected_payments`（堂食收款台账）
> 注：现网已有 `gross_amount numeric NOT NULL CHECK (gross_amount >= amount)`（表示折前菜品金额），**切勿重复添加 `gross_amount`，也切勿添加会破坏历史折扣行的整表 `discount_amount` 等式 CHECK**。

| 新增列 | 类型 | 说明 |
|---|---|---|
| `customer_id` | `uuid null FK → customers(id) ON DELETE SET NULL` | 本笔收款关联的会员（含仅攒分不用券场景） |
| `coupon_id` | `uuid null FK → coupons(id) ON DELETE RESTRICT` | 本笔核销的券 |
| `coupon_amount` | `numeric(10,2) not null default 0` | 券足额抵扣金额 |

约束与索引：
- `UNIQUE (session_id, party_id) WHERE coupon_id IS NOT NULL` —— 每笔收款最多核销一张券。
- 仅针对用券行精确校验（历史折扣行 `coupon_id IS NULL` 完全不受影响；用券行因与员工折扣互斥且禁止 100% 免单，必满足以下等式）：
  ```sql
  CHECK (
    coupon_amount >= 0
    AND (
      (coupon_id IS NULL AND coupon_amount = 0)
      OR (coupon_id IS NOT NULL AND coupon_amount > 0 AND amount > 0 AND gross_amount - coupon_amount = amount)
    )
  )
  ```

#### B. `online_takeaway_orders`（线上外卖订单）

| 新增列 | 类型 | 说明 |
|---|---|---|
| `customer_id` | `uuid null FK → customers(id) ON DELETE SET NULL` | 下单手机号匹配的 `guest` 档或已登录 `member` |
| `coupon_id` | `uuid null FK → coupons(id) ON DELETE RESTRICT` | 选用的现金券或单品券（**禁止 `buffet_headcount`**） |
| `coupon_amount` | `numeric(10,2) not null default 0 CHECK (coupon_amount >= 0)` | 券足额抵扣金额 |

约束与金额口径：
- 订单金额关系：`subtotal_eur + packaging_fee_eur - coupon_amount + delivery_fee_eur = total_eur`，且用券时 `subtotal_eur + packaging_fee_eur > coupon_amount`（即餐品+打包实付 `> €0`，`total_eur > 0`）。现网 `sumIndependentTakeawayRevenue` 直接汇总 `total_eur` 即天然等于扣券后实收！
- 部分唯一索引：`UNIQUE (coupon_id) WHERE coupon_id IS NOT NULL AND status NOT IN ('declined', 'cancelled', 'refunded')` —— 进行中/已完成订单占用该券；一旦订单被拒单（`declined`）或取消（`cancelled`），部分唯一索引自动放行，券保持 `issued` 可立即重选；写入时同时校验该券不在 `checkout_coupon_selections` 中。

#### C. `reservations`（线上预订）

| 新增列 | 类型 | 说明 |
|---|---|---|
| `customer_id` | `uuid null FK → customers(id) ON DELETE SET NULL` | 提交预订时按 E.164 手机号自动匹配或建 `guest` 档 |

### 2.14 积分账本三张表（全整数分 · 顾客主动兑换）

#### A. `loyalty_rules`（每店 1 行 · 攒分算法）

| 列 | 类型 | 说明 |
|---|---|---|
| `restaurant_id` | `uuid PK FK → restaurants(id) ON DELETE CASCADE` | |
| `enabled` | `boolean not null default false` | 积分功能开关 |
| `earn_mode` | `text not null default 'per_amount'` | `'per_visit'`（按有效消费次数）\| `'per_amount'`（按扣券后实收金额） |
| `points_per_unit` | `int not null default 1 CHECK (points_per_unit > 0)` | **整数分**（与流水表 `delta int` 完全一致，禁止小数积分） |
| `amount_unit_eur` | `numeric(10,2) not null default 1 CHECK (amount_unit_eur > 0)` | 仅 `per_amount`：每满多少欧元实收得 `points_per_unit` 分（单笔 `floor` 向下取整） |
| `min_spend_eur` | `numeric(10,2) not null default 0 CHECK (min_spend_eur >= 0)` | 单笔最低实收门槛 |
| `updated_at` / `updated_by_user_id` | `timestamptz / uuid null` | |

#### B. `loyalty_reward_tiers`（顾客自助积分兑换菜单 · 无自动扣分列）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | `uuid PK default gen_random_uuid()` | |
| `restaurant_id` | `uuid not null FK → restaurants(id) ON DELETE CASCADE` | |
| `name` | `jsonb not null default '{}'` | `{pt,en,zh}` 兑换项标题（如「50 分换冰可乐」） |
| `threshold_points` | `int not null CHECK (threshold_points > 0)` | 兑换所需扣除的整数积分 |
| `reward_type` | `text not null` | `'cash' \| 'menu_item' \| 'buffet_headcount'` |
| `reward_amount` | `numeric(10,2) null` | 仅 `cash` 必填 `> 0`；其余为 `null` |
| `reward_payload` | `jsonb not null default '{}'` | 券明细规则 |
| `valid_days` | `int not null CHECK (valid_days > 0)` | 兑出后券的有效天数 |
| `enabled` | `boolean not null default true` | 是否上架供客人兑换 |
| `sort_order` | `int not null default 0` | |
| `created_at` / `updated_at` | `timestamptz not null default now()` | |

#### C. `customer_loyalty_ledger`（只追加整数积分流水）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | `uuid PK default gen_random_uuid()` | |
| `restaurant_id` / `customer_id` | `uuid not null FK` | |
| `delta` | `int not null CHECK (delta <> 0)` | 正数入账，负数兑换扣分或退单冲回 |
| `reason` | `text not null` | `'earn_dine_in' \| 'earn_takeaway' \| 'refund_reversal' \| 'tier_redeem' \| 'manual_adjust'` |
| `source_type` | `text null` | `'session_payment' \| 'takeaway_order' \| 'coupon_redeem_mint' \| 'manual'` |
| `source_id` | `uuid null` | 业务单据 ID：攒分/退单为 `payment_id` 或 `takeaway_order_id`；兑换扣分为新生成的 **`coupons.id`**（这样同一档位可无限次合规兑换，且每次兑换精确对应一张券！） |
| `note` | `text null` | 手动调整备注 |
| `created_by_user_id` | `uuid null FK → auth.users(id) ON DELETE SET NULL` | 员工手动调整或收银台代兑时记录 |
| `created_at` | `timestamptz not null default now()` | |

幂等与防负分规则：
- 唯一幂等索引：`UNIQUE (restaurant_id, reason, source_id) WHERE source_id IS NOT NULL`（因 `tier_redeem` 的 `source_id` 填新生成的 `coupons.id`，不再错误填 `tier_id`，故同一会员可多次用积分兑换同一档位！）。
- 顾客主动兑换 RPC：对 `customers` 行 `FOR UPDATE` 加锁 → `SELECT COALESCE(SUM(delta), 0)` 校验当前余额 `>= tier.threshold_points` → 插 `coupons` + 插负向流水 `delta = -tier.threshold_points`，并发点击绝不超扣成负分。
- 退单冲回：加锁读取当前余额 `v_bal` 与原单入账分 `v_earned`，若 `LEAST(v_bal, v_earned) > 0` 则写入 `delta = -LEAST(v_bal, v_earned)`（**最多扣到余额 0，绝不出现负积分**）。

---

## 3. 核心写路径与新店交付清库

| 动作 | 事务写入 |
|---|---|
| 申请领卡 / 登录发码 | 校验未撞已有 `member` → 写 `customer_auth_tokens`（6 位码哈希 + 链接哈希 + `pending_payload`）→ 经 Ops/Resend (`noreply@mail.oulin.eu`) 发信（**此时不写 `customers`**） |
| 输 6 位码或点链接验证 | 锁 token 行（错 `>= 5` 次作废）→ 创建或升级 `customers`（`member` + `member_code` + `email_hmac`）→ 若 `signup` 活动开且 `email_hmac` 未领过则发 `coupons` → 写 `customer_sessions` |
| 客人主动积分换券 | 锁 `customers` 行 → 核积分余额足够 → 插 `coupons(source='loyalty_redeem')` → 插 `customer_loyalty_ledger(reason='tier_redeem', source_id=coupon.id)` → 推钱包卡刷新 |
| 堂食确认收款（`confirm_bill_split_payment`） | 会话锁下核验选券（`issued`、未过期、满足 `< 100%` 实付 `> €0` 且整份足额、`discount_rate = 0`）→ 按券种定向（单品/人头）或按比例（现金）写 `checkout_invoice_tickets` 行级 `discount_amount` → 插 `session_collected_payments` → 券置 `redeemed` → 删 `checkout_coupon_selections` → 按实收写积分流水 → 若为被邀请人首笔实付完成且邀请活动开则发邀请人券 |
| 外卖收款与完单 | 下单锁券；拒单/取消释放；`collect_payment` 置 `redeemed`；`complete` 按实收（不含配送费）写积分流水与被邀请人首单触发 |
| RGPD 一键匿名化 | 清空 `customers` 明文姓名/手机/邮箱/生日/NIF/地址/备注，`status = 'anonymized'`，保留 `email_hmac`，吊销全部 `customer_sessions` 与 `customer_wallet_passes`，删除未核销 `checkout_coupon_selections` + 写 `operation_logs` |
| **新店交付清库**（`clear_restaurant_business_data`） | 在删除 `session_collected_payments` / `online_takeaway_orders` 之前，按外键顺序同步清理本店 `checkout_coupon_selections`、`customer_loyalty_ledger`、`customer_referrals`、`coupons`、`customer_wallet_passes`、`customer_sessions`、`customer_auth_tokens`、`customer_auth_attempts`、`customers`（保留店内规则配置 `customer_program_settings` / `loyalty_rules` / `loyalty_reward_tiers` / `coupon_campaigns`） |

---

## 4. 权限矩阵与安全硬约束

1. **新增员工权限键**（接入 `ROLE_PERMISSION_PAGE_TREE` 与 `ROLE_TEMPLATES`）：
   - `customers.view`：查看客户列表与 360 详情（预制默认：店主、前台、收银；**后厨无此权限**）。
   - `customers.manage`：改客户标签/偏好、当面核实改绑手机号/邮箱、手动调积分、执行 RGPD 匿名化（预制默认：店主、前台）。
   - `coupons.issue`：手动发券、创建/发放主题活动（预制默认：**仅店主**；非店主即使被勾选，现金券单张不得超过 `manual_coupon_max_amount_eur`）。
   - `coupons.void`：手动生前作废未核销券（预制默认：店主）。
2. **收银台核销硬门禁**：收银台关联会员若带 `coupon_id` 或代客积分兑券，服务端强制要求本次关联凭证为 `wallet_qr`（`pass_token`）或 `member_code`（6 位短码）；凭证为 `phone` 时只允许绑定 `customer_id` 攒积分，传 `coupon_id` 直接 `403 coupon_requires_card_or_code`。
3. **私钥零下发**：on-prem 店机环境变量不含 `RESEND_API_KEY` 或 Apple Pass 证书私钥（及后续 Google Wallet 私钥），一律经中央 Ops 鉴权中继。
4. **认证通道与 Realtime 复用约束**：
   - `middleware-session-policy.ts` 已对 `^/api/restaurants/[^/]+/(customer|staff)` 跳过员工会话，顾客会员 API 直接挂 `/api/restaurants/[id]/customer/...` 下即可，**无需改动 middleware**。
   - 桌台 Realtime 唯一客户端 `createGuestClient()` 永远保持 **anon**（`persistSession: false`），不读员工 cookie 也不读会员 cookie；前端判断登录态只调顾客 `me` 接口，禁止用 Realtime 在线状态判断。
5. **开票 Agent 契约核实（第 3 期上线前置）**：编码第 3 期核销与发票行级 `discount_amount` 前，须核实 `farvoo-fatura` 的 `bill_sync` payload 对折后金额/券抵扣行的支持状态，必要时同步发版 Agent。
