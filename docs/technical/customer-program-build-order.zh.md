# 客户计划 · 终极版开发顺序（已定）

> **状态：已定顺序（2026-12-30 终极版升级）**  
> **产品**：[`../product/customer-registration-coupons.zh.md`](../product/customer-registration-coupons.zh.md)  
> **领域边界**：[`./customer-program-domain-model.zh.md`](./customer-program-domain-model.zh.md)  
> **库设计**：[`./customer-coupons-db-design.zh.md`](./customer-coupons-db-design.zh.md)

---

## 分期顺序（先打通三线认人，再接核销与钱包卡）

| 期 | 名称 | 交付物一句话 |
|---|---|---|
| **1** | **底座迁移 + 三线认人 + 客户 360** | 落总闸、`customers`（`guest`/`member` + `member_code`）、三张业务表可空 `customer_id`、`customer_wallet_passes`、`loyalty_*`、`coupons` 表壳；预订/外卖按 E.164 自动建 `guest` 档；后台客户列表与 360 详情页 |
| **2** | **邮箱免密 + 网页同款二维码会员卡** | 邮箱免密链接（Magic Link，走 Resend）+ 会话 cookie；`web_preview` 二维码会员卡（随机 `pass_token`）；收银台扫码/输 6 位短码认人；验登录不换游客 Realtime |
| **3** | **券引擎 + 全渠道发券与核销** | 支持 `cash` / `menu_item` / `buffet_headcount` 三类券；注册/生日/邀请/主题活动；堂食与外卖结账核销（接 `confirm_bill_split_payment` 与外卖完成流程，保证发票 `checkout_invoice_tickets` IVA 正确） |
| **4** | **积分流水 + 达标自动发券** | `per_visit` / `per_amount` 配置 + `customer_loyalty_ledger` 只追加流水 + 退单/退款冲回 + `loyalty_reward_tiers`（含 `deduct_points` 开关） |
| **5** | **真 Apple / Google Wallet 钱包卡** | 接入 Apple Pass Type ID 签名证书（`.pkpass` + PassKit 推送 + 地理围栏）与 Google Wallet API；卡片背面直达外卖/订座/我的券 |
| **6** | **UI 收口与增长飞轮** | 外卖完单送堂食券、沉睡老客唤醒、三语（zh/en/pt）全面收口 |

---

## 硬约束（全程）

1. 顾客**不进** Supabase Auth；会员 cookie 与员工会话隔离。  
2. 桌台 Realtime **永远** `createGuestClient`（anon）；登录不得替换（产品 §8.4 / 技术方案 §1.1）。  
3. 新顾客表：`RLS on，无 policy`，只走服务端 service_role。  
4. 均摊行为变更**不跟**优惠券总闸分两套路径。  
5. **第 5 步之前**禁止改收款金额语义 / 核销 RPC（第 1 步若加台账列，只加可空列，旧收款行为不变）。

---

## 当前进度

| 步 | 状态 |
|---|---|
| 1 底座迁移方案 | **已定稿（终极版），待你确认后开分支写迁移** |
| 2–6 | 待第 1 期完成后逐期出细案 |

确认第 1 期开工后：开专用分支写迁移 → 本机 `db push --local` → 更新 `docs/ai-schema.md`。Apple Developer 账号（$99/年）与 Google Wallet Issuer 凭证可同步申请。
