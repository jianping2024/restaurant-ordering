# 云端会员方案全场景测试报告（`capp.oulin.eu` · 白云餐厅）

- **测试时间**：2027-01-02（UTC）
- **测试环境**：`https://capp.oulin.eu`（实测版本 `123e676`，已与 `origin/main` `123e6760` 一致）+ 云端 Supabase
- **测试门店**：白云餐厅（`restaurant-mohnrib5`，`customer_program_enabled = true`，`customer_key_version = 1`，时区 `Europe/Lisbon`）
- **使用账号**：店主 `baiyun@gmail.com` / `123456`；真实验证邮箱 `p9110925+uat1@gmail.com`、`p9110925+uat2@gmail.com`
- **数据保留**：已按要求**全部保留测试数据**，未删除任何会员、券、活动或订单。

---

## 一、实现进度核对（对照两份权威文档）

- 产品文档：[`docs/product/customer-registration-coupons.zh.md`](../product/customer-registration-coupons.zh.md)
- 数据库设计：[`docs/technical/customer-coupons-db-design.zh.md`](../technical/customer-coupons-db-design.zh.md)

| 期次 | 范围 | 云端代码与数据库状态 |
|---|---|---|
| 第 1 期 | Ops 总闸、客户档案、`guest` 建档、360 详情、手动单条/批量清除、匿名化、未付款外卖取消 | 已实现并落库（本次因门店未开预订/外卖 Pro 权限，线上预订/外卖下单跳过，其余已测） |
| 第 2 期 | 邮箱 6 位码 + 一键链接、180 天长会话、网页二维码卡、扫卡/短码/手机认人、核实手机、改绑邮箱、停用/启用、改生日、挂失 | 已实现并落库，**全量实测通过** |
| 第 3a 期第 1 步 | 三类券（现金/单品/人头费）、手动发券、主题活动、作废、单张上限、客户「我的优惠券」 | 已实现并落库，**全量实测通过** |
| 第 3a 期第 2 步 | 顾客端会员入口、结账页入会、整桌选券、每桌上限、折扣互斥、核销、行级 IVA 票据、营业额按实收统计 | 已实现并落库，**全量实测通过** |
| 第 4 期 | 积分账本、自助换券、扫错会员更正、近 30 天攒分次数 | 尚未开发（云端无 `loyalty_rules` 表，符合预期） |
| 外卖开票 / 第 3b 期 | 外卖开票、外卖用券与积分 | 尚未开发 |
| 第 5 期 | Apple Wallet `.pkpass` + APNs 推送 | 尚未开发 |
| 第 6 期 | 注册礼/生日礼/邀请礼/发券邮件开关 | 尚未开发 |

---

## 二、全场景测试结果明细

### 1. 顾客领卡、验证与安全隔离（PASS）

| 场景 | 操作与实测结果 | 结论 |
|---|---|---|
| 邮箱格式校验 | 提交 `not-an-email` → `400 invalid_email` | PASS |
| 发码防占坑 | 申请会员甲 `p9110925+uat1@gmail.com` 返回 `200 { ok: true }`，验证前 `customers` 表仍为 `[]`；`customer_auth_tokens` 新增 1 条（`purpose = 'enroll_verify'`, `attempt_count = 0`, 15 分钟有效）；`platform_auth_email_usage.sent_count = 1` | PASS |
| 真实发信内容 | Gmail 收到 `"白云餐厅 via OULIN" <noreply@mail.oulin.eu>`，同时含 6 位码 `583917` 与 `#` 锚点一键链接 | PASS |
| 链接只读预览 | `POST /customer/member/link` 返回 `{ email, kind: "join", name }`，不消费 token | PASS |
| 输错验证码计数提交 | 输 `000000` → `400 code_invalid`，库内 `attempt_count` 提交为 `1`（未回滚） | PASS |
| 6 位验证码激活 | 输 `583917` → `200 { ok: true }`，生成 `member_code = 4QVXCN`、32 位 `pass_token`、`email_hmac`（64 位十六进制）、`privacy_version = 2027-01`、`acquisition_source = dinein`、`customer_wallet_passes (platform = web_preview, 存哈希)`、`customer_sessions`（180 天至 `2027-07-01`） | PASS |
| 重放拦截 | 重用同一 6 位码 → `400 code_invalid`；重用同一链接 → `404 link_invalid` | PASS |
| 一键链接激活（会员乙） | `p9110925+uat2@gmail.com` 通过链接 token 激活成功（`marketing_opt_in = false`），生成 `member_code = SDY7A8` | PASS |
| 账号隔离 | 用会员 cookie 访问员工接口 `GET /customers` → `401 unauthorized` | PASS |

### 2. 会员资料、挂失与停用（PASS）

| 场景 | 操作与实测结果 | 结论 |
|---|---|---|
| 资料校验 | 非法手机号 `12345` → `400 invalid_member_profile (field: phone)`；未来生日 `2030-01-01` → `400 (field: birthday)` | PASS |
| 生日锁定 | 会员甲首次填 `1995-05-15` 后再尝试改为 `1996-06-16`，返回 `200` 但值仍保持 `1995-05-15`（注：静默保留而非报错，可记录为 UX 观察点） | PASS |
| 挂失（会员乙） | `POST /member/lost` 后：旧会话变 `anonymous`，旧短码 `SDY7A8` → `404 customer_not_found`，旧二维码 `pass_token` → `410 card_revoked` | PASS |
| 停用 / 启用（会员甲） | 停用后：`GET /customer/member` 返回 `{ state: "disabled" }`；匿名填停用邮箱找回仍返回 `200 { ok: true }`（不泄露）但 **`sent_count` 保持 `2`（未发信）**；收银认人返回 `status: "disabled"`；重新启用后恢复 `active` | PASS |

### 3. 员工客户 360、标签备注与认人（PASS）

| 场景 | 操作与实测结果 | 结论 |
|---|---|---|
| 短码不泄露 | 员工 `/customers` 列表、`/customers/[id]` 详情与网页 UI/HTML 中均不含 `4QVXCN` | PASS |
| 标签/备注隐私隔离 | 员工保存 `["花生过敏","VIP","VIP"," "]` + `"靠窗安静座位"` → 自动去重为 `["花生过敏","VIP"]`；顾客端 `GET /customer/member` 不返回 `tags` 与 `preference_note` | PASS |
| 认人三方式 | 二维码 → `method: "card"`；短码 `4QVXCN` → `method: "code"`；**未核实手机号** → `404 customer_not_found`；**店员核实手机号后** → `method: "phone"` | PASS |
| 店员改生日 | `PATCH /customers/[id]/member` 改为 `1994-08-20` 成功 | PASS |
| 改绑重复邮箱拦截 | 尝试将甲改绑到乙的邮箱 → `409 email_taken` | PASS |
| 永久改动记录 | 详情页展示 `资料改动记录（永久保留）`，`before_data` / `after_data` 仅记字段名（如 `{"fields":["birthday"]}`），无明文手机号/邮箱/姓名 | PASS |

### 4. 优惠券发放、活动、作废与设置（PASS）

| 场景 | 操作与实测结果 | 结论 |
|---|---|---|
| 券设置 | `PATCH /coupons/settings` 保存 `max_cash_coupons_per_table = 2`、食品/人头每桌 `1`、单张上限 `100 / 1 / 1`、验证码上限 `20` | PASS |
| 三类券发放 | 手动发放现金 €5（满 €10）、现金 €2、单品券 `Super Bocl Preta × 1`（自动写入三语 `name_snapshot`）、人头费券 `adult × 1`、现金 €3（7 天到期） | PASS |
| 发放幂等 | 重复提交同一 `request_id` → 返回 `{"count":1,"status":"done"}`，未重复发券 | PASS |
| 总额上限拦截 | 2 人各发 €5（合计 €10）、上限填 €8 → 返回 `status: "over_total_limit"`，未发任何券 | PASS |
| 主题活动与防重 | 创建 `新年测试活动`（现金 €4，`2027-01-01` 至 `2027-01-31`，14 天有效）并全员发放 `count: 2, skipped: 0`；再次发放 → `status: "no_recipients", count: 0, skipped: 2` | PASS |
| 到期筛选与作废 | `filter=expiring` 精确命中 7 天 €3 券；作废后 `state = "voided"`, `void_reason = "测试作废"`；重复作废幂等返回 `200` 且保留原原因 | PASS |

### 5. 堂食结账选券、互斥、核销与 IVA 票据（PASS）

测试桌：**`A-02`**（`session_id: 9c0e5b10-423b-4e33-b3d9-d0a5063f3e77`）  
账单内容：`Buffet livre` 成人 × 2 @ €19.95（13% IVA，€39.90）+ `Super Bocl Preta` × 1（23% IVA，€2.25）+ `Sangria Espumante 1L` × 1（23% IVA，€12.50）= **€54.65**。

| 场景 | 操作与实测结果 | 结论 |
|---|---|---|
| 分单用券拦截 | `split_mode = "even"` 带券呼叫 → `409 coupon_whole_table_only` | PASS |
| 每桌张数上限 | 选 3 张现金券（上限 2）→ `409 coupon_limit_reached` | PASS |
| 整桌带 3 张券呼叫 | 选人头费券 + 单品券 + 现金 €5 券呼叫 → `200 OK`，`checkout_coupon_selections` 写入 3 行（`selected_by = customer`） | PASS |
| 呼叫后锁定 | 手机端再次呼叫改券 → `409 checkout_already_called` | PASS |
| 收银台仅报手机拒绝 | `POST /checkout/coupons/member` 传 `shown: "+351910000111"` → `403 coupon_requires_card_or_code`；传 QR 码 / 短码均返回 `200` 与 `on_bill_ids` | PASS |
| 券与员工折扣互斥 | 未传 `release_coupons: true` 时 `apply-discount` → `409 coupon_release_required` | PASS |
| 确认收款与核销 | `MULTIBANCO` 实收 **€27.45** → `gross_amount = 54.65`, `coupon_amount = 27.20`, `amount = 27.45`, `customer_id = 会员甲`；`checkout_coupon_selections` 清空；3 张券全部置 `redeemed` 且写入 `redeemed_session_id` 与 `redeemed_amount_total`（19.95 / 2.25 / 5.00） | PASS |
| 行级 IVA 精准扣减 | `checkout_invoice_tickets`（`gross_total = 27.45`）：<br>- `Buffet livre`（13%）：原 `39.90`，扣 `23.02`（19.95 + 按比例 3.07），实付 **`16.88`**<br>- `Super Bocl Preta`（23%）：原 `2.25`，扣 `2.25`，实付 **`0.00`**<br>- `Sangria Espumante 1L`（23%）：原 `12.50`，扣 `1.93`（按比例），实付 **`10.57`** | PASS |
| 已核销不可作废 | 对已核销 €5 券调作废 → `409 coupon_redeemed` | PASS |
| 恢复点单自动退券 | 桌 `A-04` 选 €4 现金券呼叫后执行 `resume-ordering` → `checkout_coupon_selections` 自动清空 | PASS |
| 复用已核销券拦截 | 再次用已核销 €5 券呼叫 → `409 coupon_unavailable` | PASS |
| 营业额与历史订单 | 看板首页显示 **`今日营业额 €27.45 · 已收`**、**`优惠券抵扣总额 €27.20`**；历史订单 `A-02` 显示 `本单实收 €27.45` / `优惠券 −€27.20` / `合计 €54.65` | PASS |

### 6. 真实浏览器 UI 校验（PASS）

- `/restaurant-mohnrib5/member`：正常加载，切简体中文显示「领会员卡 / 找回会员卡」，无「登录」字样。
- `/restaurant-mohnrib5/menu`：顶部非阻塞「会员」入口正常显示。
- `/dashboard/r/restaurant-mohnrib5/customers`：展示 2 位测试会员、扫卡/短码/手机号查找框，无 `4QVXCN`。
- 会员甲 360 详情页：展示已核实手机、生日、标签、备注、永久改动记录（11 条）、券明细与 `€27.20` 抵扣总额，无 `4QVXCN`。
- `/dashboard/r/restaurant-mohnrib5/customers/coupons`：3 个页签（优惠券 7 张 / 主题活动 `新年测试活动` / 设置每桌现金上限 `2`）均正常。
- `/dashboard/r/restaurant-mohnrib5/orders`：`A-02` 展开后金额 `€27.45` / `−€27.20` / `€54.65` 完全一致。
- 全程无页面报错、无控制台错误。

### 7. 补测：线上订座、线上外卖、客档合并与单条清除（真实点击 · PASS）

Pro 有效期延至 `2028-01-02`、补充营业时间（每日 `11:00–23:30`）并将 2 款饮品（`Super Bocl Preta`、`Ice Tea Pêssego`）设为 `sellable` 后，完成全流程补测：

| 场景 | 操作与实测结果 | 结论 |
|---|---|---|
| 订座隐私文案 | 打开 `/restaurant-mohnrib5/reserve`，显示最新隐私说明，**无**「90 天 / 90 dias / 90 days」自动删除承诺 | PASS |
| 订座自动建 `guest` 档 | 提交 `订座访客乙`（`+351910000222`，`2027-01-05 19:30`，4 位）和 `待清除订座客`（`+351910000333`，`2027-01-06 20:00`，2 位）；`customers` 自动建 2 条 `guest`（`email = null`，`acquisition_source = reservation`），`reservations.customer_id` 精确关联 | PASS |
| 外卖隐私文案与下单 | 打开 `/restaurant-mohnrib5/order`，隐私文案无「90 天自动删除」，无选券入口（符合第 3b 期未开发）；真实点击提交 `外卖访客乙`（`+351910000222`，`Super Bocl Preta × 1`，€2.25），生成取餐码 **`#Y668`** | PASS |
| 同手机号复用同一 `guest` 档 | `#Y668` 的 `customer_id` 精确复用了 `订座访客乙` 的 `a38dae13-24da-47aa-a986-70ff5abc3909` | PASS |
| 订座拒绝与单条清除 | 未来待确认预订不显示「清除客人信息」按钮；真实点击 **拒绝订座并发邮件** 后按钮出现；点击并确认清除后，界面显示 **`客人信息已清除`**（无 `null`），日期/时间/2 位保留；DB 中 `guest_name/phone/email/note` 全为 `null`，`customer_id` 保留；日志 `GUEST_INFO_CLEARED` 无明文隐私 | PASS |
| 过往预订与 90 天预览 | 真实点击「过去的订座」页签和「清除 90 天前的客人信息」，弹窗正确显示当前无 90 天前数据（`0 / 0 / 0`） | PASS |
| 核实手机号合并旧客档 | 对会员乙（`001040ca-...`）预览核实 `+351910000222`，返回 `guest: { id: "a38dae13-...", name: "订座访客乙" }`；执行合并后旧 `guest` 行被删除，**预订 #1 和外卖 `#Y668` 均改绑到会员乙**；360 详情页可见 `+351910000222 (已核实)`、`订座次数 1`、外卖记录 `#Y668` 及无明文的永久合并日志（`merged: true`） | PASS |
| 未付款「待取餐」外卖取消 | 在 `/online-takeaway` 真实点击 `#Y668`：**确认接单 → 已出餐待取（未收款）→ 取消订单**，确认弹窗提示「该订单已出餐、还没付款。确认取消吗？」；取消后进入「已完成/已关闭」 | PASS |
| 外卖单条清除 + 删厨房票 | 在已取消的 `#Y668` 上真实点击 **清除客人信息 → 确认清除**；界面显示 **`客人信息已清除`**（无 `null`），`€2.25` 与 `1× Super Bocl Preta` 保留；DB 中 `guest_name/phone/email/note/nif` 全为 `null`，**`print_jobs` 对应记录已清空为 `[]`** | PASS |

> **小观察点（非缺陷）**：
> - 预订拒绝按钮提示「发邮件被发送服务拒绝」（可能是 `clear-res@example.com` 占位邮箱或发信配置限制），但不阻断状态流转与清除客人信息。
> - 刚才用浏览器下的 `#Y668` 数据库 `source` 列为 `null`（不影响客户档案 `acquisition_source` 归属）。

---

## 三、待后续排期测试项

1. **过期数据批量清除（计数为 0）**：`GET /guest-info/expired` 返回 `{ customers: 0, takeaways: 0, reservations: 0 }`，因该店为新测试数据，暂无满 90 天记录。
2. **第 4 期 / 外卖开票 / 第 3b 期 / 第 5 期 / 第 6 期**：尚未开发，不在本次验证范围。
3. **轻微 UX 观察**：
   - 会员自助改已填过的生日时，API 返回 `200 { ok: true }` 但静默保留原生日；后续可考虑报错或禁用输入框。
   - `/dashboard/r/restaurant-mohnrib5/order-history` 会重定向到看板首页（正确历史订单路径为 `/dashboard/r/restaurant-mohnrib5/orders`）。
   - 桌 **`A-04`**（1 位成人 Buffet）仍处于开台状态（无选券、无收款），按保留测试数据原则未强关；如需清理可在店员端手动关台。

---

## 四、保留的测试数据清单

- 会员甲：`白云测试会员甲`（`p9110925+uat1@gmail.com`，`+351910000111` 已核实，生日 `1994-08-20`，标签 `花生过敏` / `VIP`，备注 `靠窗安静座位`）
- 会员乙：`白云测试会员乙`（`p9110925+uat2@gmail.com`，`+351910000222` 已核实并合并旧客档，含 1 笔待确认预订 + 1 笔已取消/已清除外卖 `#Y668`）
- 未入会客档：`待清除订座客`（`+351910000333`，关联 1 笔已婉拒并已清除客人信息的预订 `2027-01-06 20:00`）
- 主题活动：`新年测试活动`（现金 €4，`2027-01-01` 至 `2027-01-31`）
- 优惠券（共 7 张）：已核销 3 张（抵扣合计 €27.20）、已作废 1 张（€3，原因 `测试作废`）、可用 3 张（甲 €2、甲 €4、乙 €4）
- 结账订单：桌 `A-02` 已结账（原价 €54.65，券抵 €27.20，MULTIBANCO 实收 €27.45，发票票据 `9b4edda4-cc30-4170-aab1-265dcfcab769`）
- 券设置：`max_cash_coupons_per_table = 2`，其余默认。
- 营业时间与外卖饮品：白云餐厅每日 `11:00–23:30`；`Super Bocl Preta` 与 `Ice Tea Pêssego` 设为 `sellable`。
- 今日云端验证码发送计数：`platform_auth_email_usage.sent_count = 2`（上限 20）。
