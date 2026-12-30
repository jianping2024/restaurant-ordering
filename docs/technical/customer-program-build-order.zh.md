# 客户计划 · 终极版开发顺序（已定）

> **状态：评审修订定稿（2026-12-30）**  
> **产品**：[`../product/customer-registration-coupons.zh.md`](../product/customer-registration-coupons.zh.md)  
> **领域边界**：[`./customer-program-domain-model.zh.md`](./customer-program-domain-model.zh.md)  
> **库设计**：[`./customer-coupons-db-design.zh.md`](./customer-coupons-db-design.zh.md)

---

## 分期顺序（先打通三线认人，再接足额核销、自助换券与钱包卡）

| 期 | 名称 | 交付物一句话 |
|---|---|---|
| **1** | **底座迁移 + 三线认人 + 客户 360** | 落 Ops 总闸、`customer_program_settings`、`customers`（`guest`/`member` + `member_code` + `email_hmac`）、三张业务表可空扩展列、`customer_wallet_passes`、`loyalty_*`、`coupons` 表壳与交付清库 `clear_restaurant_business_data` 同步；预订/外卖按 E.164 自动建 `guest` 档并更新隐私说明（去掉 90 天自动删承诺）；后台客户列表、360 详情页与 RGPD 一键匿名化 |
| **2** | **邮箱 6 位码/链接登录 + 网页二维码会员卡** | 复用中央 Ops 中继 + `noreply@mail.oulin.eu` 发送「6 位数字验证码 + 一键链接」邮件（未验证通过前不落 `customers` 占坑）；`mesa_customer_session` 长会话 cookie；`web_preview` 二维码会员卡（随机 `pass_token`）；收银台扫码/6 位短码（可花券）与手机号（仅攒分）分级认人；验证登录不替换游客 Realtime |
| **3** | **券引擎 + 店方主动发券 + 全渠道足额核销** | 支持 `cash` / `menu_item` / `buffet_headcount` 三类券；后台手动发券（含非店主单张现金券上限风控）与主题活动手动发放；堂食与线上外卖（`/{slug}/order`）结账选券与足额核销（强制实收 `> €0.00` 禁 100% 免单；单品/人头券定向扣对应行 IVA，现金券按比例扣 IVA；按菜解锁/恢复点单/并台/外卖拒单自动释放未核销券；营业额报表与连锁同步统一按实收统计） |
| **4** | **整数积分账本 + 顾客自助积分换券** | `per_visit` / `per_amount` 实收整数积分配置 + `customer_loyalty_ledger` 只追加流水 + 外卖退单冲回（最低扣至 0 分不出现负分）+ `loyalty_reward_tiers` 兑换菜单（客人主动点「兑换」扣分生券，无系统自动乱扣分） |
| **5** | **真 Apple / Google Wallet 钱包卡** | 在中央 Ops 配置 Apple Pass Type ID 签名证书与 Google Wallet Service Account（on-prem 店机零私钥下发）；签发 `.pkpass` 与 Google Wallet Object、积分/发券变动免费推送刷新卡面、门店地理围栏锁屏浮出；正面二维码仅收银可扫、背面公开快捷链接直达外卖/订座/会员页 |
| **6** | **UI 收口与可选拉新活动开关** | 默认关闭的注册礼 / 生日礼 / 邀请礼 / 节日定时发放 / 发券邮件通知（Batch API 分批）独立开关；修复夜间任务 `/api/cron/nightly-close-sessions` 冬夏令时与多时区生日扫描门闸（不新增第 3 条 Vercel Cron）；三语（zh/en/pt）全面收口 |

---

## 硬约束（全程）

1. **身份与会话隔离**：顾客**不进** Supabase Auth；会员 cookie `mesa_customer_session` 与员工会话彻底隔离；顾客端 API 永不返回员工备注 `tags` / `preference_note` 与历史订座记录。  
2. **Realtime 隔离**：桌台 Realtime **永远**只走 `createGuestClient`（anon）；登录或登出会员严禁替换（产品 §8.5 / 技术参考 §1.1）。  
3. **数据与私钥安全**：所有新表 `RLS on，无 policy`，只走服务端 `service_role`；on-prem 店机**不存** Resend / Apple / Google 任何平台私钥，一律经中央 Ops 中继。  
4. **金额与税务红线**：**禁止抵销或超出本笔消费额 100%**（抵扣后实付必须 `> €0.00`），且**必须足额抵扣**（单品/人头券必须点够完整整数份且单价 `> €0`）；券与整桌员工 `discount_rate` 一律互斥；所有营业额统计一律取扣券后实收。  
5. **分期演进边界**：**第 3 期之前**禁止改动现有收款金额语义与核销 RPC（第 1 期给台账与外卖表加列时仅加可空/默认 `0` 列，且不加破坏历史折扣数据的整表等式约束，保证旧收款与部署零影响）；全程**禁止**在 `vercel.json` 新增第 3 条定时任务。

---

## 当前进度

| 期 | 状态 |
|---|---|
| 1 底座迁移方案 | **四份文档已评审定稿，待确认后开专用分支写迁移** |
| 2–6 | 按上表顺序逐期实施与本地 UAT |

确认第 1 期开工后：开专用功能分支写迁移 → 本机 `db push --local` → 更新 `docs/ai-schema.md`。Apple Developer 账号（\$99/年）与 Google Wallet Issuer 凭证可同步申请并配置在中央 Ops。
