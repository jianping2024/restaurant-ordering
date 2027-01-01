# 客户计划 · 数据库设计（终极版 · 定稿）

> **状态：评审修订定稿（2027-01-01 瘦身统一版 · 唯一技术与库表权威）· 第 1 期（`20270101120000_customers_phase1.sql`）、第 2 期（`20270102120000_customers_phase2.sql`）已实现，其余待迁移落库**  
> **产品与排期（唯一产品权威）**：[`../product/customer-registration-coupons.zh.md`](../product/customer-registration-coupons.zh.md)（含三大轨道与开发顺序 §16）  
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
     ├── coupon_campaigns            店内活动（注册/生日/邀请/主题，自动开关默认全关）
     ├── customers                   顾客档案（guest / member · 未验证不占坑 · 不做自动删除）
     │      ├── customer_wallet_passes  数字会员卡（先做 Apple Wallet `.pkpass`，Google 后置；pass_token 哈希仅收银可扫）
     │      ├── customer_sessions       浏览器长会话（mesa_customer_session）
     │      ├── customer_auth_tokens    6 位数字验证码哈希 + 一键链接哈希 + 待验证入会草稿
     │      ├── customer_referrals      邀请关系（首笔收款成功后发邀请人券）
     │      ├── customer_loyalty_ledger 只追加整数积分流水（扫错更正最低至 0）
     │      └── coupons                 券实例（cash / menu_item / buffet_headcount）
     ├── customer_auth_attempts      按 IP / 标识限流计数
     ├── loyalty_rules               每店整数积分规则（per_visit / per_amount，按扣券后实收算）
     ├── loyalty_reward_tiers        顾客自助积分兑换菜单（无自动扣分发券）
     ├── reservations                (新列) customer_id
     ├── online_takeaway_orders      (新列) customer_id / coupon_id / coupon_amount
     ├── checkout_coupon_selections  堂食整桌待收款选券（分单不可用；每桌各类张数可配置；改分单/并台自动释放；转台仍是同一桌会话，券跟着走）
     └── session_collected_payments  (新列) customer_id / coupon_amount（复用已有 gross_amount）
```

> **已作废不建**：`loyalty_claim_codes`（纸质小票底部积分认领二维码已取消）。

所有新表：`RLS on，无 policy`，撤销 `anon` / `authenticated` 直接读写权限——只走服务端 API / `SECURITY DEFINER` RPC（`service_role`）。

### 1.1 六个限界上下文（唯一拆法）与聚合不变量

| 上下文 | 拥有 | 禁止 / 核心不变量 |
|---|---|---|
| **A. 能力开关与风控参数** | `restaurants.customer_program_enabled`、`customer_program_settings` | 禁止塞进 `feature_flags` 或在开关表堆活动细则 |
| **B. 顾客身份与钱包卡** | `customers`（`guest`/`member`、`member_code`、`email_hmac`、`acquisition_source`）、`customer_wallet_passes`（先做 `web_preview` + Apple `.pkpass`，Google 枚举占位后置）、`customer_sessions`、`customer_auth_tokens`、`customer_auth_attempts` | 未验证邮箱前不落 `customers` 占坑；禁止向顾客端暴露 `tags`/`preference_note`/历史订座；`pass_token` 仅限收银扫码不可网页免登；不进 Supabase Auth；不把平台私钥放 on-prem 店机；不做任何自动删除，仅店员手动一键匿名化（留 `email_hmac`） |
| **C. 发券运营** | `coupon_campaigns`（主题模板在代码里，不建表）、`customer_referrals` | 所有自动发券开关默认 `false`；`signup`/`birthday`/`referral` 每店每种至多 1 条；改活动配置不改已发券快照；邀请人券须等被邀请人首笔达标收款成功后发放 |
| **D. 券资产** | `coupons` | 必属 1 个 Customer；`issued → redeemed \| voided`（过期由日期实时推导）；禁止抵销 ≥ 100% 消费（抵后实付必 `> €0`）；单品/人头券必须足额整份且单价 `> €0`；员工手发现金券受权限与上限约束 |
| **E. 三线业务衔接（防腐层）** | `checkout_coupon_selections`；`reservations.customer_id`；`online_takeaway_orders.customer_id/coupon_id/coupon_amount`；`session_collected_payments.customer_id/coupon_amount`（复用已有 `gross_amount`） | 不复制预订/外卖/分单/收款/发票主流程；一张券全局同时最多挂一处；仅报手机号只能攒分不能选券；堂食仅整桌一次付清可用券；改分单/恢复点单/并台/外卖拒单自动释放未核销券（转台保留）；券与员工 `discount_rate` 互斥；所有营业额按扣券后实收算 |
| **F. 积分账本** | `loyalty_rules`、`loyalty_reward_tiers`、`customer_loyalty_ledger` | 全程整数分，按扣券后实收（外卖含打包费）、收款成功时入账；无流水禁止改余额；扫错更正最低扣至 0；不做自动扣分发券，一律由客人主动点兑换；退款冲回本期不做 |

**明确不建的表与列**：不建 `loyalty_claim_codes`（小票认领二维码已作废）；不在 `customer_program_settings` 建 `coupon_discount_mode`（固定互斥）；不在 `loyalty_reward_tiers` 建 `deduct_points`（固定主动扣分兑换）；不建「收款与券」明细表（每桌最多一笔带券收款，由 `coupons.redeemed_session_id` 与 `redeemed_amount_total` 即可查清）；不在 `customers` 冗余当前桌/party；不在 `coupons` 存 `table_id`/`session_id`；不用 Realtime presence 认会员。

**改表评审自检（新增任何列前必过）**：① 新列归属 A–F 哪一个？答不出不准加；② 是否复制了现有结账/发票主数据？禁止；③ 是否让游客 Realtime 承担会员身份或向店机下发私钥？禁止；④ 核心不变量能否用唯一索引 / CHECK / 单一 RPC 守住？须指明落点；⑤ 总闸关时能否完全不读新表且旧结账与报表不变？必须能（唯一例外：关闸后的客户搜索与匿名化接口，不检查总闸，只返回姓名、手机、邮箱）。

---

## 2. 表结构详细定义（唯一合并版）

### 2.1 `restaurants` 加一列（Ops 总闸）

| 列 | 类型 | 说明 |
|---|---|---|
| `customer_program_enabled` | `boolean not null default false` | 仅 Ops `/api/ops/restaurants/[id]` 白名单可改；**不**放店主 `feature_flags`。on-prem 店机的下发见 §4 第 10 条 |

### 2.2 `customer_program_settings`（店内风控与通知设置 · 1 店 1 行）

活动开关在 `coupon_campaigns`，积分开关在 `loyalty_rules`；本表只存店级通用风控与通知配置（**不建 `coupon_discount_mode` 列**，券与员工折扣固定互斥）。

| 列 | 类型 | 说明 |
|---|---|---|
| `restaurant_id` | `uuid PK FK → restaurants(id) ON DELETE CASCADE` | |
| `coupon_email_notification_enabled` | `boolean not null default false` | 发券时是否顺带发促销通知邮件；**默认关闭**（平时发券仅免费推送刷新手机钱包卡面，保护 Resend 发信额度） |
| `auth_email_daily_limit` | `int not null default 20 CHECK (auth_email_daily_limit > 0)` | 每店 24 小时验证码邮件总量上限（没有设置行时按 20）；另有平台上限，见 §4 第 11 条。在「客户 → 优惠券 → 设置」修改 |
| `manual_coupon_max_amount_eur` | `numeric(10,2) not null default 100 CHECK (> 0)` | 手动发放单张现金券的最高面额；具备 `coupons.settings` 权限者不受限（按权限判断，不按角色名或 `owner_id`） |
| `manual_coupon_max_item_qty` | `int not null default 1 CHECK (> 0)` | 单张食品券最多几份 |
| `manual_coupon_max_headcount` | `int not null default 1 CHECK (> 0)` | 单张人头费券最多几位 |
| `manual_points_max_delta` | `int not null default 100 CHECK (> 0)` | 手动调积分单次最多加或减多少分；具备 `coupons.settings` 者不受限 |
| `max_cash_coupons_per_table` | `int not null default 1 CHECK (BETWEEN 0 AND 99)` | 每桌最多用几张现金券；0 = 堂食不可用 |
| `max_menu_item_coupons_per_table` | `int not null default 1 CHECK (BETWEEN 0 AND 99)` | 每桌最多用几张食品券（单品券） |
| `max_buffet_headcount_coupons_per_table` | `int not null default 1 CHECK (BETWEEN 0 AND 99)` | 每桌最多用几张人头费券 |
| `updated_at` | `timestamptz not null default now()` | |
| `updated_by_user_id` | `uuid null FK → auth.users(id) ON DELETE SET NULL` | |

三项单张上限（`manual_coupon_max_amount_eur` / `manual_coupon_max_item_qty` / `manual_coupon_max_headcount`）由服务端在手动发券、创建 / 修改主题活动、发放主题活动时统一校验；具备 `coupons.settings` 者不受限。

### 2.3 主题模板（代码内，不建表）

模板写在 `apps/web/src/lib/coupons/coupon-themes.ts`，随版本发布。**不建 `coupon_campaign_themes`、不做 Ops 维护页**：on-prem 店机用自己的库，Ops 里维护的模板到不了店机。复活节、母亲节日期每年不同，模板不带日期，由店员填写。

### 2.4 `coupon_campaigns`（店内活动 · 四种共用一表 · 自动开关默认全关）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | `uuid PK default gen_random_uuid()` | |
| `restaurant_id` | `uuid not null FK → restaurants(id) ON DELETE CASCADE` | |
| `kind` | `text not null` | `'signup' \| 'birthday' \| 'referral' \| 'theme'` |
| `name` | `jsonb null` | `{pt,en,zh}` 主题活动名称；至少一种语言，只存填了的，显示时取读者语言或最接近的一种。主题活动必填 |
| `enabled` | `boolean not null default false` | 注册 / 生日 / 邀请默认关闭；店员新建的主题活动直接启用（发放仍要手动点）。绑定的菜品被删除时自动停用 |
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
| `min_qualifying_order_eur` | `numeric(10,2) null CHECK (min_qualifying_order_eur IS NULL OR min_qualifying_order_eur > 0)` | 仅 `referral`：被邀请人单笔实付达到多少才触发邀请人奖励；空 = 不限 |
| `created_at` / `updated_at` | `timestamptz not null default now()` | （**不建 `auto_issue_on_start`**：生日券与主题活动券一律由店员手动点击发放，不走定时任务） |
| `updated_by_user_id` | `uuid null FK → auth.users(id) ON DELETE SET NULL` | |

约束与索引：
- 部分唯一索引：`UNIQUE (restaurant_id, kind) WHERE kind IN ('signup', 'birthday', 'referral')`（这三种每店至多一条，`theme` 可多条）。
- CHECK（券种与金额一致；**必须显式 `IS NOT NULL`**，否则空值会让 CHECK 放行）：`(reward_type = 'cash' AND amount IS NOT NULL AND amount > 0) OR (reward_type IN ('menu_item', 'buffet_headcount') AND amount IS NULL)`。
- CHECK（邀请活动完整性）：`kind <> 'referral' OR (inviter_reward_type IS NOT NULL AND inviter_valid_days IS NOT NULL AND inviter_valid_days > 0 AND ((inviter_reward_type = 'cash' AND inviter_amount IS NOT NULL AND inviter_amount > 0) OR (inviter_reward_type IN ('menu_item', 'buffet_headcount') AND inviter_amount IS NULL)))`。

### 2.5 `customers`（顾客档案 · `guest` / `member` 合一 · 未验证不占坑）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | `uuid PK default gen_random_uuid()` | |
| `restaurant_id` | `uuid not null FK → restaurants(id) ON DELETE CASCADE` | |
| `enrollment_status` | `text not null default 'guest'` | `'guest'`（订座/外卖留资自动建档）\| `'member'`（已通过邮箱验证正式领卡） |
| `status` | `text not null default 'active'` | `'active'` \| `'disabled'`（停用）\| `'anonymized'`（RGPD 人工一键匿名化） |
| `member_code` | `text null` | 6 位大写字母+数字短会员码（排除易混淆字符 `0/O/1/I`）；无扫码枪时收银台核销凭证 |
| `name` | `text null` | 活跃行非空；仅 `anonymized` 后置 `null` |
| `phone` | `text null` | **统一存 E.164**（如 `+351912345678`）；`member` 可空，订座/外卖 `guest` 非空；`anonymized` 后置 `null` |
| `phone_verified_at` | `timestamptz null` | 店员当面核实手机号的时间；会员自填未核实为 `null`，此时不参与自动匹配、不能凭手机号攒分 |
| `email` | `text null` | 存 `lower(btrim(email))`；`member` 必填且必已验证；`anonymized` 后置 `null` |
| `email_verified_at` | `timestamptz null` | `member` 必非空 |
| `email_hmac` | `text null` | 门店会员密钥计算的 `HMAC-SHA256(restaurant_id \|\| ':' \|\| lower(email))`；**RGPD 匿名化清空明文 `email` 后保留本字段**，仅用于拦截同一邮箱反复「注销→重注册」骗取注册礼/邀请礼 |
| `birthday` | `date null` | **可空**（渐进式补填） |
| `birthday_set_at` | `timestamptz null` | 生日首次填写或最近修改的时间；门店时区日期须早于当年生日当天才发 |
| `birthday_modified_year` | `int null` | 店员修改生日的年份；等于该生日券所属年份时不发 |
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
  - `UNIQUE (restaurant_id, phone) WHERE phone IS NOT NULL AND status <> 'anonymized' AND (enrollment_status = 'guest' OR phone_verified_at IS NOT NULL)` —— 未核实的会员手机号不占坑；订座/外卖自动匹配只查本索引覆盖的行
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
- **不做任何自动清除**：从 `create_reservation` 中整段删除「超过 90 天清空客人资料」的逻辑，新旧预订、总闸开关都一样；同步更新函数注释、三语隐私文案与后台 `scrubbed` 提示。不新增到期列。旧预订不回填 `customer_id`。资料由店员手动清除。

### 2.6 `customer_wallet_passes`（数字会员卡 · 先做 Apple Wallet，Google 后置）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | `uuid PK default gen_random_uuid()` | |
| `restaurant_id` / `customer_id` | `uuid not null FK` | 所属门店与正式会员 |
| `platform` | `text not null` | `'apple' \| 'google' \| 'web_preview'`（首期实现 `web_preview` 与 `apple`；枚举预留 `google` 避免后续改表） |
| `pass_token_hash` | `text not null unique` | 二维码明文 `pass_token` = `HMAC(门店会员密钥, 本行 id)`，不落库，显示或重新签发时推导；本列存其 SHA-256 供收银扫码查找。**每张卡（网页卡、Apple 卡）各有自己的二维码**。**仅员工端收银接口可识别**，不可用于顾客网页免验证 |
| `apple_serial_number` | `text null unique` | Apple `.pkpass` 序列号 |
| `apple_auth_token_hash` | `text null` | Apple PassKit Web Service 设备回调鉴权哈希；明文同样由门店会员密钥推导，重新签发卡片时可还原 |
| `apple_push_tokens` | `jsonb not null default '[]'` | 已注册设备的 APNs 推送令牌列表（实际推送由中央 Ops 持有证书发出） |
| `google_object_id` | `text null unique` | 占位字段：Google Wallet 后置阶段启用 |
| `last_synced_at` | `timestamptz null` | 最近一次推送卡面更新的时间 |
| `revoked_at` | `timestamptz null` | 挂失/改绑/匿名化时置非空，扫码立即拒绝。**作废后不复用本行，换新卡就新建一行**（新二维码、新序列号） |
| `created_at` / `updated_at` | `timestamptz not null default now()` | |

- 唯一：`UNIQUE (customer_id, platform) WHERE revoked_at IS NULL` —— 每种卡同时只有一张有效。
- **挂失**（手机丢失）：作废该会员**全部**卡与全部会话，**同时更换 `member_code`**（旧卡面印着它，可用来核销）并删除其未核销的 `checkout_coupon_selections`；对 Apple 卡先推送一次「已作废」卡面，随后清空 `apple_push_tokens`，旧手机不再收到积分与券的更新。之后在新手机重新领卡。
- **只是换手机**（旧手机还在自己手里）：不作废，直接在新手机重新添加同一张卡。

### 2.7 `customer_sessions`（顾客浏览器长会话）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | `uuid PK default gen_random_uuid()` | |
| `restaurant_id` / `customer_id` | `uuid not null FK` | |
| `token_hash` | `text not null unique` | cookie 内存随机令牌，库里只存 SHA-256 哈希。**实际 cookie 名为 `mesa_customer_session_<restaurant_id>`**（云端多家店同一域名，同名会互相顶掉；文中 `mesa_customer_session` 均为简称），`HttpOnly`、`Secure`、`SameSite=Lax` |
| `expires_at` | `timestamptz not null` | 180 天滑动续期 |
| `revoked_at` | `timestamptz null` | 登出 / 挂失 / 匿名化时吊销（停用不吊销，靠会员状态拦截） |
| `created_at` / `last_seen_at` | `timestamptz not null default now()` | |
| `user_agent` | `text null` | |

### 2.8 `customer_auth_tokens`（6 位数字验证码 + 一键链接 + 待验证入会草稿）

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | `uuid PK default gen_random_uuid()` | |
| `restaurant_id` | `uuid not null FK → restaurants(id) ON DELETE CASCADE` | |
| `customer_id` | `uuid null FK → customers(id) ON DELETE CASCADE` | **可空**：新客首次堂食领卡尚未落 `customers` 时为 `null`；老会员找回会员卡时指向对应 `customer_id` |
| `purpose` | `text not null` | `'enroll_verify' \| 'magic_login' \| 'email_change'` |
| `email` | `text not null` | 发往的目标小写邮箱 |
| `otp_code_hash` | `text not null` | 6 位数字验证码的哈希（供客人在当前结账页直接输入，不跳出微信/当前浏览器） |
| `token_hash` | `text not null unique` | 邮件内一键链接的随机长令牌哈希（供电脑端或换手机使用）。`GET` 只显示确认页、不写库，`POST` 才消费，防止邮箱自动打开链接用掉本行 |
| `pending_payload` | `jsonb null` | `enroll_verify` 时暂存 `{name, phone?, birthday?, nif?, marketing_opt_in, preferred_locale, inviter_code?, privacy_version}`；验证通过时在同一事务内创建 `customers` |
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
| `bucket_key` | `text not null` | `send:email:{email}`（15 分钟 3 次、24 小时 10 次）、`send:store`（24 小时上限取 `auth_email_daily_limit`）、`send:ip:{ip}`（放宽，仅防异常流量，店内客人共用 WiFi）、`member_code:{ip}`。发信前在按店加锁的事务内检查并计数，避免并发超发 |
| `created_at` | `timestamptz not null default now()` | 发码时顺带或由现有维护任务清理 `> 24h` 的计数行（不新增定时任务） |

### 2.10 `customer_referrals`（邀请关系）

| 列 | 类型 | 说明 |
|---|---|---|
| `invitee_customer_id` | `uuid PK FK → customers(id) ON DELETE CASCADE` | 一人只能被邀请一次 |
| `inviter_customer_id` | `uuid not null FK → customers(id) ON DELETE CASCADE` | `CHECK (inviter_customer_id <> invitee_customer_id)` |
| `restaurant_id` | `uuid not null FK → restaurants(id) ON DELETE CASCADE` | |
| `invitee_email_hmac` | `text not null` | `UNIQUE (restaurant_id, invitee_email_hmac)` —— 即使未来匿名化后重注册，同一邮箱也绝不二次触发邀请奖励 |
| `campaign_id` | `uuid null FK → coupon_campaigns(id) ON DELETE SET NULL` | 入会时开启的邀请活动；活动关时为 `null` |
| `invitee_coupon_id` | `uuid null FK → coupons(id) ON DELETE SET NULL` | 被邀请人验证邮箱入会时所得券 |
| `inviter_coupon_id` | `uuid null FK → coupons(id) ON DELETE SET NULL` | 被邀请人**第一笔达到 `min_qualifying_order_eur` 的收款成功**后发放并回填；非空即不再触发（堂食、外卖同口径） |
| `created_at` | `timestamptz not null default now()` | |
| `inviter_rewarded_at` | `timestamptz null` | |
| `inviter_trigger_source_id` | `uuid null` | 触发奖励的收款 / 外卖单 ID，供扫错更正时判断 |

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
| `customer_email_hmac` | `text null` | 发放时顾客的 `email_hmac` 快照（防注销后重领 `signup` / `birthday` / `theme`）；之后改邮箱不回改 |
| `birthday_year` | `int null` | 仅 `source = 'birthday'`；取**生日当天**所属年份而非发放日年份（12 月 31 日生日在 1 月 2 日手动补发仍算前一年），防同年重发 |
| `notified_at` | `timestamptz null` | 发券邮件通知已发时间（仅邮件开关开启时写，防重发） |
| `issued_by_user_id` | `uuid null FK → auth.users(id) ON DELETE SET NULL` | 员工手动发券操作人 |
| `client_request_id` | `uuid null` | 发券与积分换券的请求编号，防双击 / 重试重复发放。第 3a 期只有店方发券，列为 `not null`；第 6 期自动发券时再放开 |
| `redeemed_at` | `timestamptz null` | 核销时间 |
| `redeemed_session_id` | `uuid null FK → table_sessions(id) ON DELETE SET NULL` | 堂食用在哪一桌；一列只能存一桌，即一券一桌。外卖用在哪一单由 `online_takeaway_orders.coupon_id` 反查。**收款行不反向引用券**，避免互相锁死、清库删不掉 |
| `redeemed_amount_total` | `numeric(10,2) null` | 核销时写入的本券实际抵扣额（三类券都写；现金券等于面额，食品券 / 人头费券为当时订单行单价 × 份数） |
| `voided_at` / `voided_by_user_id` / `void_reason` | `timestamptz / uuid / text null` | 生前人工手动生前作废记录 |
| `created_at` | `timestamptz not null default now()` | |

约束与唯一索引（数据库级兜底）：
- `CHECK ((reward_type = 'cash' AND amount IS NOT NULL AND amount > 0) OR (reward_type IN ('menu_item', 'buffet_headcount') AND amount IS NULL))`
- `CHECK ((status = 'redeemed') = (redeemed_at IS NOT NULL AND redeemed_amount_total IS NOT NULL AND redeemed_amount_total > 0))`；置 `redeemed` 与写入收款 / 标记外卖已付必须在同一事务的收款 RPC 内完成。
- `CHECK ((status = 'voided') = (voided_at IS NOT NULL))`
- `UNIQUE (customer_id) WHERE source = 'signup'` + `UNIQUE (restaurant_id, customer_email_hmac) WHERE source = 'signup' AND customer_email_hmac IS NOT NULL` —— 注册礼一人一邮箱终身一次。
- `UNIQUE (customer_id, birthday_year) WHERE source = 'birthday'` + `UNIQUE (restaurant_id, customer_email_hmac, birthday_year) WHERE source = 'birthday' AND customer_email_hmac IS NOT NULL` —— 生日礼一年一次，注销重领也不重发。
- `UNIQUE (customer_id, campaign_id) WHERE source = 'theme'` + `UNIQUE (restaurant_id, customer_email_hmac, campaign_id) WHERE source = 'theme' AND customer_email_hmac IS NOT NULL` —— 同一主题活动一人一次，注销重领也不重发。
- `UNIQUE (restaurant_id, customer_id, client_request_id) WHERE client_request_id IS NOT NULL` —— 同一请求每位顾客只得一张券；重复提交返回第一次的结果，同编号但内容不同则拒绝。
- 一券只用一次：`status` + `redeemed_session_id` 在券行锁下一次性写入；外卖另有 `online_takeaway_orders.coupon_id` 唯一索引（§2.13）兜底。

### 2.12 `checkout_coupon_selections`（堂食待收款选券）

| 列 | 类型 | 说明 |
|---|---|---|
| `bill_split_id` | `uuid not null FK → bill_splits(id) ON DELETE CASCADE` | 本桌结账计划，必须为 `split_mode = 'whole_table'` |
| `restaurant_id` | `uuid not null FK → restaurants(id) ON DELETE CASCADE` | |
| `session_id` | `uuid not null FK → table_sessions(id) ON DELETE CASCADE` | |
| `customer_id` | `uuid not null FK → customers(id) ON DELETE CASCADE` | 绑定的会员（券必须属于该 `customer_id`） |
| `coupon_id` | `uuid not null FK → coupons(id) ON DELETE CASCADE` | 选定的券 |
| `selected_by` | `text not null` | `'customer'`（手机呼叫时）\| `'staff'`（收银台扫钱包卡 / 输 6 位短码代选） |
| `selected_at` | `timestamptz not null default clock_timestamp()` | 选上的先后，决定显示顺序；行只增删、不修改 |

主键与防锁死规则：
- **其他设备刷新**：收银端监听 `bill_splits`，客人手机监听 `table_checkout_signals`。选券表上的触发器在同一事务更新本桌 `bill_splits`（`revision` +1）并写一条静默信号；不加轮询，也不为选券表另开 Realtime。
- **不存抵扣金额**：每次读账单时按当前菜品现算（`lib/coupons/bill-coupons.ts` 唯一算法，手机和收银台共用）；收款时由服务器算好随收款 RPC 传入，RPC 校验后才写台账。
- 主键：`PRIMARY KEY (coupon_id)` —— 一张券在堂食只能挂一处；索引 `(session_id)`、`(bill_split_id)`。一桌可挂多张。
- **唯一写入 RPC**：在桌台会话锁内依次校验 `split_mode = 'whole_table'`、本桌 `session_collected_payments` 为空、总闸开启、会员 `active`，检查券未过期，再按 `reward_type` 统计本桌已选张数，达到 `customer_program_settings` 对应上限即拒绝。收款 RPC 重新校验前四项，但**不再检查 `valid_until`**（选上后跨过 0 点仍可核销），也不按新设置追溯张数。顾客端（`selected_by = 'customer'`）只能随呼叫整桌结账一起写入；呼叫后拒绝顾客端的一切改动，只有员工端可改。
- **活动预订不可用人头费券**：人头费券只统计不带 `reservation_event_id` 的 `buffet_base` 行（标记由预订模块 R3 写入），现金券与食品券不受影响。
- **跨表并发**：堂食选券与外卖下单都必须**先对 `coupons` 行 `FOR UPDATE`**，再检查另一侧是否占用；锁顺序固定为先桌台会话锁、后券行锁（多张按 `coupon_id` 排序）。
- **自动清理释放点**（防券被死记录锁住）：
  1. `bill_splits` 上一个触发器：`split_mode` 改为非 `whole_table`，或 `status` 变为 `cancelled`（恢复点单、关台等）→ 同一事务删除该计划的选券行。各 RPC 不再各写一遍；
  2. 并台（`merge_table_sessions`）→ 删除源会话选券，目标会话的保留；`restaurants.customer_program_enabled` 由开变关 → 该列上的触发器在同一事务删除本店全部选券行（Ops 关闸与店机同步是两条写入路径，靠触发器统一）；
  3. 员工在后台作废优惠券（`status -> 'voided'`）→ 先锁券行，已被进行中的外卖单占用（`online_takeaway_orders.coupon_id`，状态非 `declined` / `cancelled`）则拒绝并返回单号；否则同一事务删除对应选券行；整桌设置员工折扣 `discount_rate > 0`（`apply-discount`，前端先弹窗确认）→ 先查本桌 `session_collected_payments` 是否已有 `coupon_amount > 0`（有则拒绝），无则同一事务删除对应选券行；
  4. 收款 RPC 校验某张券不再满足条件（整份不足、金额不够等）→ 只删除不满足的选券行，本次不写收款，**返回**错误码 `coupon_released_bill_changed` 与新应付（不能抛异常，否则删除会一起回滚），由收银员按新金额重新确认。

### 2.13 三线业务表扩展（只加可空/默认列，100% 兼容历史数据）

#### A. `session_collected_payments`（堂食收款台账）
> 注：现网已有 `gross_amount numeric NOT NULL CHECK (gross_amount >= amount)`（表示折前菜品金额），**切勿重复添加 `gross_amount`，也切勿添加会破坏历史折扣行的整表 `discount_amount` 等式 CHECK**。

| 新增列 | 类型 | 说明 |
|---|---|---|
| `customer_id` | `uuid null FK → customers(id) ON DELETE SET NULL` | 本笔收款关联的会员（含仅攒分不用券场景） |
| `coupon_amount` | `numeric(10,2) not null default 0` | 本笔券额合计，等于本次核销各券 `redeemed_amount_total` 之和，由收款 RPC 同一事务保证 |

约束与索引：
- 每桌最多一笔带券收款：`UNIQUE (session_id) WHERE coupon_amount > 0`。
- **核销时点**：整桌收款成功的同一事务内，把本桌全部选券置 `redeemed`，写 `redeemed_session_id` 与 `redeemed_amount_total`，删除选券行。
- **已结清金额只有一种算法**：已结清 = 实收 + 券额。SQL 应收、收银台「未收 / 待收」、客人账单、订单历史都用同一个函数取这个数（网页端现有 `lib/checkout-settlement.ts` 自行累加 `amount`，第 3a 期第 2 步一并改掉），不得各算各的。
- 收款函数签名不变（旧版代码仍可收款）；用券收款的 `customer_id` 由已选的券得出。没有用券时「积分记给谁」属第 4 期。
- **应收算法（第 3 期改，SQL `checkout_seat_dues` 与网页端 `resolveCheckoutSeatDues` 同步）**：按席位分摊的规则不动，只加两处：① 已收部分由 `Σ amount` 改为 `Σ (amount + coupon_amount)`，否则券后付清又加菜时会把券额重新算给客人（€40 用 €5 券付 €35，再加 €10，须收 €10 而不是 €15）；② 整桌待收款时，应收再减去已选券总额，结果 `<= 0` 则拒绝选券。抵扣顺序先食品券 / 人头费券、后现金券；多张同菜品券合计份数不得超过实际整份数。
- **票据行**：食品券 / 人头费券的折扣写在对应菜品 / 人头行；同一菜品有多行时依次抵，**每行折扣不得超过该行 `line_before_discount`**。现金券按各行**抵完前者后的剩余金额**用 `allocate_proportional_cents` 分摊。由此每行恒满足 `checkout_invoice_ticket_adds_up` 的「原价 − 折扣 = 实付且不为负」。
- **营业额**：`sessionRevenue` 有「有已付分单」和「关台但无已付分单」两条分支（前者内部还有一条 `total_amount` 回退）。改为各分支先算出券前金额，**在函数唯一出口统一减去本桌 `Σ coupon_amount`**，避免只改一半；无已付分单时没有核销，券额为 0。`isQualifyingSession` 有已付分单即为真，且用券后实收必 `> €0`，无需改判断。调用处的查询都要带上 `coupon_amount`；连锁同步共用该函数。
- **预结单**：两条打印路都从 `enqueueReceiptPrint` 分出，第 3 期须一起改，用同一个函数读取本桌券抵扣（已选 + 已核销），不各算一遍：
  - **普通打印**（`print_jobs` 的 `pre_bill`）：现在只汇总菜价，应付须减去券额，并列出原价、优惠与券名称。
  - **发票程序签名打印**（开关 `consulta_via_fiscal`，单据 `CM`）：`buildConsultaBill` 现在只接收 `discountRate`，须加入券抵扣，按上一条「票据行」的规则写进各行 `discount_amount`。分摊与收款票据共用 `billContent`，保证逐行一致。发票程序的数据格式已有每行优惠，无需修改。
  - **先存券后打印**：呼叫结账时，选券与结账计划写入成功后才能触发自动预结单。
  - **换券后重打**：沿用现有规则，内容变了由发票程序开新的 CM，没变则重打原单。
- 仅针对用券行精确校验（历史折扣行 `coupon_amount = 0` 完全不受影响；用券行因与员工折扣互斥且禁止 100% 免单，必满足以下等式）：
  ```sql
  CHECK (
    coupon_amount >= 0
    AND (
      coupon_amount = 0
      OR (amount > 0 AND gross_amount - coupon_amount = amount)
    )
  )
  ```

#### B. `online_takeaway_orders`（线上外卖订单）

| 新增列 | 类型 | 说明 |
|---|---|---|
| `customer_id` | `uuid null FK → customers(id) ON DELETE SET NULL` | 已识别的 `member`，或按手机号匹配（`guest` 或手机号已核实的 `member`） |
| `coupon_id` | `uuid null FK → coupons(id)`（默认 `NO ACTION`） | 选用的现金券或单品券（**禁止 `buffet_headcount`**） |
| `coupon_amount` | `numeric(10,2) not null default 0 CHECK (coupon_amount >= 0)` | 券足额抵扣金额 |

约束与金额口径：
- 订单金额关系：`subtotal_eur + packaging_fee_eur - coupon_amount = total_eur`（`delivery_fee_eur` 恒为 0：配送由平台负责，与餐厅收款无关），且用券时 `subtotal_eur > coupon_amount`（只按餐品小计校验，打包费不能凑数）。现网 `sumIndependentTakeawayRevenue` 直接汇总 `total_eur`，即扣券后实收。
- **积分、邀请达标与最低消费的计算基数**统一为 `subtotal_eur + packaging_fee_eur - coupon_amount`（含打包费），即 `total_eur`。
- 券与金额成对：`CHECK ((coupon_id IS NULL AND coupon_amount = 0) OR (coupon_id IS NOT NULL AND coupon_amount > 0))`。
- **票据**：单品券的折扣写在对应菜品行，现金券只在餐品行之间按比例分摊，打包费行的 `discount_amount` 恒为 0。
- 为支持匿名化清空，`guest_name`、`guest_phone` 需去掉 `NOT NULL`（下单接口仍必填）；清空 `guest_phone`、`guest_nif` 等带正则 CHECK 的字段时必须置 **`NULL`**，严禁写空字符串 `''`。**同一期必须改读取处**：`online-takeaway-rules.ts` 类型改为 `string | null`；后台外卖列表（含 `tel:` 链接）、`online-takeaway-server.ts` 小票抬头 `slipPrefix` 统一显示「已清除」，不得出现 `null`；`whatsapp-order.ts` 已判空，只改类型。
- **在途单放行**：`coupon_id` 非空的已下单外卖，`collect_payment` RPC 不检查总闸、会员状态与 `valid_until`（均在下单时校验），照常收款并核销；写积分与邀请奖励前再单独检查总闸开启且会员 `active`，不满足则跳过。
- 部分唯一索引：`UNIQUE (coupon_id) WHERE coupon_id IS NOT NULL AND status NOT IN ('declined', 'cancelled')` —— 进行中/已完成订单占用该券；一旦订单被拒单（`declined`）或取消（`cancelled`），部分唯一索引自动放行，券保持 `issued` 可立即重选；**第 1 期先放开取消条件**：`cancel` 现网只允许 `accepted` / `preparing`，要加上未付款的 `ready` / `out_for_delivery`，否则客人没来取餐时券和资料都无法释放；写入时同时校验该券不在 `checkout_coupon_selections` 中。

#### C. `reservations`（线上预订）

| 新增列 | 类型 | 说明 |
|---|---|---|
| `customer_id` | `uuid null FK → customers(id) ON DELETE SET NULL` | 提交预订时按 E.164 手机号自动匹配或建 `guest` 档 |

预订自身的状态、主桌与活动表结构以 [`../product/reservation-checkin-and-events.zh.md`](../product/reservation-checkin-and-events.zh.md) §3–§4 为准，本文不重复定义。

### 2.14 积分账本三张表（全整数分 · 顾客主动兑换）

#### A. `loyalty_rules`（每店 1 行 · 攒分算法）

| 列 | 类型 | 说明 |
|---|---|---|
| `restaurant_id` | `uuid PK FK → restaurants(id) ON DELETE CASCADE` | |
| `enabled` | `boolean not null default false` | 积分功能开关 |
| `earn_mode` | `text not null default 'per_amount'` | `'per_visit'`（按有效消费次数，同一桌同一会员最多 1 次）\| `'per_amount'`（按扣券后实收金额） |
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
| `reward_amount` | `numeric(10,2) null` | 仅 `cash` 必填 `> 0`；其余为 `null`；`CHECK ((reward_type = 'cash' AND reward_amount IS NOT NULL AND reward_amount > 0) OR (reward_type IN ('menu_item', 'buffet_headcount') AND reward_amount IS NULL))` |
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
| `delta` | `int not null CHECK (delta <> 0)` | 正数入账，负数为兑换扣分或扫错更正 |
| `reason` | `text not null` | `'earn_dine_in' \| 'earn_takeaway' \| 'wrong_member_reversal' \| 'wrong_member_credit' \| 'tier_redeem' \| 'tier_refund' \| 'manual_adjust'` |
| `source_type` | `text null` | `'session_payment' \| 'takeaway_order' \| 'member_correction' \| 'coupon_redeem_mint' \| 'coupon_void' \| 'manual'` |
| `source_id` | `uuid null` | 业务单据 ID：攒分为 `payment_id` 或 `takeaway_order_id`；扫错更正为**本次更正编号**（每次更正由请求带一个新 UUID）；兑换扣分为新生成的 **`coupons.id`**（这样同一档位可无限次合规兑换，且每次兑换精确对应一张券！）；作废积分券退分为同一 `coupons.id`；手动调积分为请求编号 |
| `origin_id` | `uuid null` | 攒分与扫错更正都填原收款 / 外卖单 ID，用于汇总某会员在该笔上的净积分 |
| `note` | `text null` | 手动调整备注 |
| `created_by_user_id` | `uuid null FK → auth.users(id) ON DELETE SET NULL` | 员工手动调整或收银台代兑时记录 |
| `created_at` | `timestamptz not null default now()` | |

幂等与防负分规则：
- **按次积分每桌每会员最多 1 次**：收款 RPC 在会话锁内，查该会员在本桌其他收款（按 `origin_id` 关联 `session_collected_payments.session_id`）上的净积分，已 `> 0` 则本笔不再计分。
- 唯一幂等索引：`UNIQUE (restaurant_id, customer_id, reason, source_id) WHERE source_id IS NOT NULL` —— 同一笔收款对**同一会员**只能自动加一次分；扫错更正按更正编号防重，所以 A 改给 B 后还能再改回 A，同一次更正重复提交只生效一次。`tier_redeem` 的 `source_id` 填新生成的 `coupons.id`，同一档位可多次兑换。
- 顾客主动兑换 RPC：对 `customers` 行 `FOR UPDATE` 加锁 → `SELECT COALESCE(SUM(delta), 0)` 校验当前余额 `>= tier.threshold_points` → 插 `coupons`（带 `client_request_id`）+ 插负向流水 `delta = -tier.threshold_points`，并发点击绝不超扣成负分。取得行锁后先查该请求编号，已处理过则直接返回原券，不再扣分。
- 手动调积分 RPC：校验 `coupons.issue` 与 `manual_points_max_delta` → 锁 `customers` 行 → 调整后余额 `< 0` 则拒绝 → 写 `manual_adjust`（`source_id` = 请求编号，`note` 必填）。
- 作废积分券退分：作废 `source = 'loyalty_redeem'` 且未过期的券时，同一事务写 `tier_refund`，`delta` = 该券 `tier_redeem` 流水的扣分数（不取档位现价）；同一张券由唯一索引保证只退一次。
- 扫错会员更正 RPC：校验 `loyalty.correct` 权限；收款日期（门店时区）不是今天、或收款行 `customer_id` 为空则拒绝；锁收款行与两位会员行；用券收款直接拒绝。原会员写 `wrong_member_reversal`，`delta = -LEAST(当前余额, 该会员在该笔 origin_id 上的净积分)`（为 0 则不写）；正确会员写 `wrong_member_credit`，`delta` = 按原规则应得分 − 该会员在该笔 `origin_id` 上的净积分，`<= 0` 则不写（原会员的分已花掉、当时没能扣回的，改回来不再重复给）；按次模式下，正确会员在本桌已计过则不补，原会员在本桌若还有其他达标收款且净积分为 0，则改由其中一笔补计 1 次，两条流水的 `source_id` 都是本次更正编号，并更新收款行 `customer_id`，写 `operation_logs`。 同一事务重算邀请奖励：若误认会员的邀请奖励正是由这笔收款触发，且没有其他达标收款，则作废仍为 `issued` 的邀请人券，并清空 `inviter_coupon_id` / `inviter_rewarded_at`（已 `redeemed` 的不动）；再对正确会员执行同一套达标判断。

---

## 3. 核心写路径与新店交付清库

| 动作 | 事务写入 |
|---|---|
| 申请领卡 / 找回会员卡发码 | 先查发码上限 → 邮箱属于 `disabled` 会员：计入上限并返回相同结果，但**不写 token、不发信**，到此结束 → 同邮箱旧的未用 token 全部作废 → 不论邮箱是否已是会员，统一返回「验证码已发送」→ 写 `customer_auth_tokens`（已有会员用 `magic_login`，否则 `enroll_verify`）→ 经 Ops/Resend (`noreply@mail.oulin.eu`) 发信（**此时不写 `customers`**） |
| 输 6 位码，或打开链接后按确认 | 链接的 `GET` 只读，不建会员、不写 `used_at`；输码或确认页 `POST` 才进入以下流程。经链接新入会时，营销授权取确认页的勾选，不用草稿里的 → 锁 token 行，在同一把锁内检查 `used_at IS NULL`、`expires_at > now()`、`attempt_count < 5`，三项都满足才比对；成功立即写 `used_at`，同一验证码或链接只能成功一次。**输错时 `attempt_count + 1` 必须提交**：RPC 返回错误码，不抛异常，否则回滚会让计数失效 → 已有会员：`status = 'active'` 则恢复会话，`'disabled'` 则消费该 token 后返回 `member_disabled`（不建会话、不新建会员）；新客**新建** `customers`（`member` + `member_code` + `email_hmac`，自填手机号 `phone_verified_at = null`，不动已有 `guest` 档）→ 若 `signup` 活动开，且该 `email_hmac` **既没出现在本店任何其他 `customers` 行（含已匿名化），也没出现在已发的 `signup` 券上**，则发 `coupons` → 写 `customer_sessions` |
| 店员核实手机号并合并客档 | 锁会员行与同号 `guest` 行 → 把该 `guest` 名下**全部**记录改指会员：`reservations`、`online_takeaway_orders`、`session_collected_payments`、`customer_loyalty_ledger`、`coupons`（后三张自建表那一期起），并入 `tags` / `preference_note`，`acquisition_source` 取两份档案中 `created_at` 较早且非空的那个（会员档可能早于客档，不能固定优先 `guest`） → 确认已无任何表引用该 `guest` 后删除它 → 置 `phone_verified_at` → 写 `operation_logs`。同一笔收款两边都有同类积分流水时，先相抵为净额再并入，避免撞唯一索引；**合并前后积分总和必须相等**。若号码已被另一会员核实占用，走改绑流程 |
| 店长改绑邮箱 | 校验 `customers.email_change` 权限（发起时） → 锁会员行 → 新邮箱已被本店活跃会员占用则拒绝 → 发 `email_change` 验证码 → 验证通过时在同一事务再查一次占用，更新 `email`、`email_verified_at`、`email_hmac` → 按挂失流程作废全部旧卡与会话、更换 `member_code`、删除未核销 `checkout_coupon_selections` → 写 `operation_logs`；提交后给原邮箱发更改提醒（失败不回滚）。已发券的 `customer_email_hmac` 不回改 |
| 店方发券（`issue_coupons`，手动与主题活动共用） | 预览与发放是同一个函数，只差 `p_execute`：取本店客户锁 → 查请求编号（同内容返回第一次的结果，内容不同拒绝）→ 取活动权益并核对启用与日期 → `check_coupon_reward`（单张上限、菜品存在）→ 收券人必须全部是 `active` 正式会员，有一位不符整批拒绝 → 已领过该活动的跳过 → 合计超过本次总额整批不发 → 写券 → 写一条 `operation_logs`（只发给一位时记在该会员名下） |
| 清除会员个人资料（`scrub_customers`） | 另把名下 `issued` 的券作废（`void_reason = 'customer_erased'`），保留 `customer_email_hmac` 防止重领同一活动 |
| 停用 / 启用会员 | 停用：置 `status = 'disabled'` → 作废其未用 `customer_auth_tokens` → 删除其未核销 `checkout_coupon_selections`；会话与钱包卡不吊销，靠状态拦截，启用后直接恢复。启用：置回 `active`。均写 `operation_logs`。顾客端 `me` 接口对停用会员只返回 `member_disabled`，前端据此隐藏找回按钮；收银认人、选券、积分兑换与入账、自动发券都在服务端要求 `active`；**已下单的带券外卖单例外**，照常收款核销，只是不加分 |
| 客人主动积分换券 | 锁 `customers` 行 → 查请求编号是否已处理 → 核积分余额足够 → 插 `coupons(source='loyalty_redeem')` → 插 `customer_loyalty_ledger(reason='tier_redeem', source_id=coupon.id)` → 推钱包卡刷新 |
| 堂食确认收款（`confirm_bill_split_payment`、`confirm_bill_split_remaining_payments` 共用同一段用券逻辑） | 有选券时，会话锁下核验（`whole_table` 且本次付清整桌、本桌未收过款、`issued`、满足 `< 100%` 实付 `> €0` 且整份足额、`discount_rate = 0`）→ 按券种定向（单品/人头）或按比例（现金）写 `checkout_invoice_tickets` 行级 `discount_amount` → 插 `session_collected_payments` → 所选券置 `redeemed` 并写 `redeemed_session_id` / `redeemed_amount_total`、删其 `checkout_coupon_selections` → 按实收写积分流水 → 若为被邀请人首笔达标收款且邀请活动开则发邀请人券 |
| 外卖下单与收款 | 下单锁券行并占用；拒单/取消释放；`collect_payment` 使用与堂食共用票据的**单一收款 RPC**（先按 [`checkout-invoice-ticket-plan.zh.md`](./checkout-invoice-ticket-plan.zh.md) §14 落地，第 3b 期在其中加入券与积分），同一事务内：保存 `checkout_invoice_tickets`、订单置 `paid`（已备好则同时 `completed`）、券置 `redeemed`、按 §2.13 B 的计算基数写积分、触发邀请奖励。已下单的带券单不受总闸与会员停用拦截（§2.13 B）。完单动作不再涉及券与积分 |
| RGPD 一键匿名化 | 先查在途：未完结外卖、未收款挂券、未来预订（`new`/`confirmed`）→ 有则拒绝并返回单号。通过后同一事务：清空 `customers` 明文资料与备注并置 `anonymized`；按 `customer_id` 清空 `reservations` 的姓名/电话/邮箱/备注，以及 `online_takeaway_orders` 的姓名/电话/邮箱/NIF/地址/备注；按 `customer_id` 或同邮箱删除 `customer_auth_tokens` 与对应限流行；吊销 `customer_sessions` 与 `customer_wallet_passes`；删除其外卖单的厨房票打印任务；保留 `email_hmac`、金额、菜品、日期与已开发票。同手机号但未关联的记录列出由店员确认。`operation_logs` 只记 `customer_id`，不写个人资料 |
| 单条清除客人信息（预订 / 外卖详情，**不检查总闸**） | 服务端校验 `customers.manage` 与门店归属 → 锁该行 → 预订为当日及以后的 `new` / `confirmed`，或外卖状态不是 `completed` / `declined` / `cancelled` / `refunded` 时拒绝 → 姓名、电话、邮箱、NIF、地址、客人与店员备注置 `NULL`，不动 `customer_id`、金额、菜品与已开发票 → 写 `operation_logs`（只记单据 ID）。外卖单同时删除其厨房票打印任务（`print_jobs.table_id` = 外卖订单 ID；票面备注含客人姓名与留言，现网不会定期清理）。与一键匿名化共用同一套清空函数 |
| 批量清除 90 天前的客人信息（预订 + 外卖 + 未入会客人档案，**不检查总闸，只由店员点击触发**） | 预览与执行用同一套条件：`created_at < now() - 90 天`、尚未清空，且符合上一行的单条清除规则 → 执行时在事务内重新筛选并锁行，调用同一套清空函数（含删除厨房票打印任务） → 再匿名化符合条件的 `guest` 档（复用一键匿名化函数）：`enrollment_status = 'guest'`、未匿名化、`created_at` 满 90 天、积分流水合计为 0，且按 `customer_id` 查 90 天内无预订 / 外卖 / 收款、无未来预订与未完结外卖（积分与收款条件自相应表建立的那一期起加入） → 返回预订、外卖、客人档案各清多少 → 写一条 `operation_logs`（只记条数与截止时间）。不动 `member`。现网 `create_reservation` 里的自动清除照 §2.5 删除，不改成定时任务 |
| 删除菜品（`delete_menu_items`，第 3a 期起） | 先用 `menu_items_coupon_usage` 查绑定该菜品的 `issued` 且未过期的券、启用中的活动与兑换档位（第 4 期起）；有则返回数量，店员确认后再次请求才删除，`delete_menu_items` 在同一事务停用相关活动与档位。券不自动作废；选券与收款校验找不到菜品时按「不满足条件」处理 |
| **新店交付清库**（`clear_restaurant_business_data`） | 顺序：`checkout_coupon_selections`、`customer_loyalty_ledger`、`customer_referrals` → `session_collected_payments`、`online_takeaway_orders`（先删其开票任务与票据）、`reservations`（后两张现网函数未清，本次补上）→ 按现有顺序删到 `table_sessions` → `coupons` → `customer_wallet_passes`、`customer_sessions`、`customer_auth_tokens`、`customer_auth_attempts` → `customers`（保留 `customer_program_settings` / `loyalty_rules` / `loyalty_reward_tiers` / `coupon_campaigns`） |

### 3.1 分期建表（已定 · 用到哪期建哪期）

§2 是最终结构，**不一次建完**。每期迁移只建本期功能真正读写的表和列，并同步更新 `clear_restaurant_business_data`、匿名化 RPC 与 `docs/ai-schema.md`。

| 期 | 本期新建 |
|---|---|
| **1** | `restaurants.customer_program_enabled`；`customers`；`reservations.customer_id`；`online_takeaway_orders.customer_id`，并放开 `guest_name` / `guest_phone` 的 `NOT NULL`（匿名化需要）。`bill_splits.customer_nif` 代码停用，列留到以后单独删除（§4 第 12 条） |
| **2** | `customer_program_settings`（仅 `auth_email_daily_limit` 与更新信息列）；`customer_auth_tokens`、`customer_auth_attempts`、`customer_sessions`；`customer_wallet_passes`（仅网页卡所需列）；中央库 `platform_auth_email_usage`（§4 第 11 条） |
| **3a 第 1 步（发券）** | `customer_program_settings` 的三项单张上限；`coupon_campaigns`（只有 `kind = 'theme'`，不含邀请列）；`coupons`（状态只有 `issued` / `voided`，不含核销、积分、生日、通知列） |
| **3a 第 2 步（用券）** | `customer_program_settings` 的三项每桌张数；`coupons` 的 `redeemed` 状态与核销列；`checkout_coupon_selections`；`session_collected_payments.customer_id` / `coupon_amount`；开关由开变关时退回选券的触发器 |
| **4** | `loyalty_rules`、`loyalty_reward_tiers`、`customer_loyalty_ledger`；`coupons.loyalty_tier_id`；`customer_program_settings.manual_points_max_delta` |
| **3b** | `online_takeaway_orders.coupon_id` / `coupon_amount` 及其唯一索引；作废券、堂食选券的 RPC 同期加上「未被外卖单占用」检查。前置：外卖开票已完成 |
| **5** | `customer_wallet_passes` 的 `apple_*` 列与 `last_synced_at`。开工前置：用真机验证公网能访问 on-prem 店机的 PassKit 接口 |
| **6** | `customer_referrals`；`customer_program_settings.coupon_email_notification_enabled`；注册礼、生日礼、邀请礼沿用第 3 期的 `coupon_campaigns`，不另建表 |
| 后置 | `customer_wallet_passes.google_object_id`，做 Google Wallet 时再加 |

店员核实手机号并合并客档在**第 2 期**交付（第 1 期还没有正式会员）。实施顺序为 1 → 2 → 3a → 4 → 外卖开票（[`checkout-invoice-ticket-plan.zh.md`](./checkout-invoice-ticket-plan.zh.md) §14）→ 3b → 5 → 6；文中单写「第 3 期」均指 3a（堂食）。

---

## 4. 权限矩阵与安全硬约束

1. **新增员工权限键**（接入 `ROLE_PERMISSION_PAGE_TREE` 与 `ROLE_TEMPLATES`）：
   - `customers.view`：查看客户列表与 360 详情（预制默认：店主、前台、收银；**后厨无此权限**）。**返回内容不含 `member_code`**：任何员工接口都不返回短码，只接受输入核对。
   - `customers.manage`：改客户标签/偏好、当面核实改绑手机号、执行 RGPD 匿名化、单条与批量清除预订与外卖的客人信息（清除不受总闸影响；预制默认：店主、前台）。
   - `customers.email_change`（第 2 期）：改绑会员邮箱（预制默认：仅店主角色，可分配）。
   - `coupons.issue`：手动发券，创建 / 修改 / 启停 / 发放主题活动，手动调积分（预制默认：**仅店主角色，即店长**；可由具备 `settings.staff.manage` 的角色分配给其他角色）。
   - `coupons.settings`：修改每桌张数上限、单张上限、自动活动（注册 / 生日 / 邀请）开关与积分规则（预制默认：仅店主角色）。
   - `coupons.void`：手动作废未核销券（预制默认：店主）。
   - `loyalty.correct`（第 4 期）：扫错会员更正，仅限收款当天（预制默认：仅店主角色，可分配）。
2. **收银台核销硬门禁**：收银台关联会员若带 `coupon_id` 或代客积分兑券，服务端强制要求本次关联凭证为 `wallet_qr`（`pass_token`）或 `member_code`（6 位短码）；凭证为 `phone`（须 `phone_verified_at` 非空或 `guest` 档）时只允许绑定 `customer_id` 攒积分，传 `coupon_id` 直接 `403 coupon_requires_card_or_code`。
3. **Apple 卡面刷新**：店机只向中央 Ops 提交「推送令牌」与「待签名的卡面摘要（manifest）」，复用现有 `checkinCredential` 鉴权与开票签名中继的模式；中央返回签名，不落库、不记录卡面内容。PassKit 接口由各店自己提供，校验 `apple_auth_token_hash`。
4. **平台私钥零下发**（第 8 条的本店会员密钥不属于平台私钥）：on-prem 店机环境变量不含 `RESEND_API_KEY` 或 Apple Pass 证书私钥（及后续 Google Wallet 私钥），一律经中央 Ops 鉴权中继。
5. **退订令牌**：链接带 `customer_id` 与 `HMAC(门店会员密钥, 'unsubscribe' \|\| restaurant_id \|\| customer_id)`，不建表、长期有效，只能清 `marketing_email_opt_in_at`，不能登录或读取资料。`GET` 只显示确认页，`POST` 才执行；邮件头带 `List-Unsubscribe` 与 `List-Unsubscribe-Post`。**第 6 期须先扩展发信通道**：现网 `OutboundEmailMessage` 与 Ops `/api/platform/email/send` 没有邮件头字段，也只能逐封发送；邮件头只放行这两个名称，批量接口每次最多 100 封。
6. **认证通道与 Realtime 复用约束**：
   - `middleware-session-policy.ts` 已对 `^/api/restaurants/[^/]+/(customer|staff)` 跳过员工会话，顾客会员 API 直接挂 `/api/restaurants/[slug]/customer/...` 下即可（现网该级目录只有 `[slug]`，不可混用 `[id]`），**无需改动 middleware**。
   - 桌台 Realtime 唯一客户端 `createGuestClient()` 永远保持 **anon**（`persistSession: false`），不读员工 cookie 也不读会员 cookie；前端判断登录态只调顾客 `me` 接口，禁止用 Realtime 在线状态判断。
7. **发票程序**：第 2 版格式已支持每行优惠，无需改格式；第 3 期上线前用带券票据联调一次确认。
8. **门店会员密钥（第 2 期）**：`pass_token`、`email_hmac`、退订链接和 Apple 卡鉴权都由它推导。
   - **生成**：`HMAC-SHA256(总密钥, 'customer:v' || 版本号 || ':' || restaurant_id)`，每店一把，互不相通；版本号由中央按店保存，默认 1。总密钥只在中央 Ops 与云端 Web 的环境变量中，另在密码管理器留离线备份；**不下发店机**。
   - **下发**：随现有认领流程（`/api/platform/license/claim`）返回本店密钥，与 `checkinCredential` 一起写入店机 `platform.json`（权限 `0600`）；已装好的店在下次授权 check-in 时补领。云端店用同一算法直接推导，不另存。
   - **换机 / 重装**：重新认领得到同一把密钥，旧会员卡继续有效。断网不影响扫卡。
   - **不进数据库、备份与日志**。店机没有密钥时，发卡与登录报错并提示重新联网，**不得临时生成一把顶替**。
   - **更换（工具未做，第 2 期只留版本号列 `restaurants.customer_key_version`）**：总密钥不做定期更换。总密钥的环境变量名为 `MESA_CUSTOMER_MASTER_KEY`。某店泄露时，只把该店版本号加 1：旧卡与退订链接失效，客人重新领卡；`email_hmac`（含券与邀请表里的快照）须在同一次操作中按明文邮箱重算，已匿名化的行没有明文、无法重算，该部分防重领随之失效。
9. **会员改动记录永久保留**：仍写 `operation_logs`，不另建表。会员相关 `action_type` 集中在一份清单里，`purgeExpiredOperationLogs` 按它跳过；客户详情按 `entity_type = 'customer'` + `entity_id` 读取，不套用天数限制。`before_data` / `after_data` 只记字段名与结果，不存手机号、邮箱、姓名、NIF、地址的明文。单条清除预订 / 外卖客人信息的记录同样保留。整店清空数据（`clear_restaurant_business_data`）仍会全部删除。
10. **总闸下发到 on-prem 店机（第 1 期）**：中央在 `/api/platform/license/claim` 与 `/api/platform/license/check-in` 的返回中加 `customerProgramEnabled`，店机写入本地 `restaurants.customer_program_enabled`。
    - 「开变关」时删除本店全部选券行（第 3a 期第 2 步起），由开关列上的触发器完成，店机同步与 Ops 关闸都不各写一遍。
    - 授权检查失败或返回中没有此字段（中央版本较旧）时保持原值，不当作关闭。
11. **验证码邮件平台限量（第 2 期）**：中央机与云端是两套分开的库，各有一张计数表 `platform_auth_email_usage(usage_date date PK, sent_count int not null default 0)`，各记各的；按 UTC 日期计数，一条 SQL 原子「未满才加 1」，满了返回 `auth_email_platform_limit`，不发信。
    - 上限：中央机默认 30（所有 on-prem 店合用），云端默认 20（所有云端店合用），合计不超过 50；各自可用环境变量 `MESA_AUTH_EMAIL_DAILY_LIMIT` 覆盖，升级付费档后只改这个值。
    - on-prem 店经 `/api/platform/email/send` 发信时标明用途为会员验证码，由中央机计数；云端店发信前在云端库调用同名函数。`enroll_verify`、`magic_login`、`email_change` 都计入；订座、发票与改绑提醒不计入。
    - 先查店级上限，再查全平台上限。
12. **`bill_splits.customer_nif` 分两步删除（与总闸无关）**：第 1 期只停用代码，**不删列、不动函数**，保证旧代码配新库照常结账；云端与所有店机都换成新版后，再单独发迁移删除。该列没有页面写入，开票也不读取；发票税号来自收款 / 开票弹窗，随 `bill_sync_jobs.payload` 提交。
    - 后续迁移（未做）删除该列（旧数据随之清除），并以不含 `p_customer_nif` 的签名重建 `upsert_bill_split_request`，同时 `DROP` 旧签名，不留两个版本；权限按现有函数重新授予 `service_role`。
    - 第 1 期已移除 `checkout/request` 接口的 `customer_nif`、`requestCheckoutRequest` / `checkout-split-intent` / `checkout-active-bill-split` / `checkout-request-server` 中的 `customerNif` 与 `BillSplit` 类型字段。**不动**开票链路（`bill-syncs`、`bill-sync-payload`、收款与开票弹窗）里的同名字段。
    - `bill_sync_jobs.payload` 与发票属于开票记录，匿名化不清除。`customers.nif` 与 `online_takeaway_orders.guest_nif` 仍按匿名化规则清除。

**客户列表「近 30 天攒分次数」（第 4 期）**：直接统计 `customer_loyalty_ledger` 中 30 天内 `reason` 为 `earn_dine_in` / `earn_takeaway` 的条数，不在 `customers` 存冗余列。
