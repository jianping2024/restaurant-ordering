# 葡萄牙配送对接（Uber Direct / Glovo On-Demand）注册与资金方案

> 范围：**只接纯叫骑手配送**（Uber Direct / Glovo On-Demand），不接平台外卖点餐（Marketplace API）和菜单同步。
> 更新日期：2027-01-01

> **口径更新（2027-01-01）：** 配送由平台（如 Uber Eats）负责，与餐厅收款和发票无关。下文「餐厅先收配送费、平台再扣餐厅」的资金流与配送费税率不再适用；§6 邮件按旧口径写成，不要照发。

## 1. 选定模式：模式 A（商户各自绑卡付配送费）

Uber Direct 官方支持多商户 SaaS 平台使用 **Organizations API + 分散计费**：

- **我方公司（母账号）**：持有一套全局凭据（带 `direct.organizations` 权限）。
- **每家餐厅（子账号）**：入驻时调用 `POST /direct/organizations` 创建子组织，`billing_type` 设为 `BILLING_TYPE_DECENTRALIZED`。
- **结果**：每家餐厅绑定自己的银行卡、独立接收 Uber 发票，平台将返回的 `organization_id` 映射为该餐厅调用配送接口时的 `customer_id`。

> **关键边界**：Uber Direct / Glovo 不支持通过第三方支付（如 Stripe Connect）直接分账收配送费，它们只从账号绑定的付款方式扣款。

## 2. 资金流与第三方支付手续费

以一单 **菜品 €20.00 + 配送费 €4.50 = 顾客付 €24.50** 为例：

1. 下单前调配送平台询价接口拿到报价（如 `€4.50`）。
2. 顾客通过餐厅自己的收款账户付款 `€24.50`。
3. 第三方支付扣除交易手续费（约 €0.62，其中包含配送费部分产生的小额手续费）。
4. 若我方有按单抽成且开启支付分账（如 Stripe Connect），此时只切分 **我方服务费 + 餐厅净额**；配送费 `€4.50` 先随餐厅款项进入餐厅账户。
5. 叫骑手成功后，Uber Direct / Glovo 从**该餐厅绑定的银行卡**扣走 `€4.50`。
6. 我方公司全程**不经手配送费、不垫钱、不对账**。

**手续费缓冲建议**：若不想让餐厅承担配送费部分被刷走的几欧分手续费，后台可支持为顾客端展示的配送费叠加小额缓冲。

## 3. 葡萄牙 IVA（增值税）口径

分为两张独立发票：

- **餐厅 → 顾客（Fatura）**：
  - 现做餐食：**13%**（葡萄牙本土中档税率；亚速尔 9%、马德拉 12%）。
  - 汽水 / 酒类：**23%**（正常税率）。
  - **配送费（`taxa de entrega`）**：按“附属服务跟随主菜”原则（CIVA / OCC 口径）——订单含餐食时通常跟餐食按 **13%**；纯酒水饮料订单按 **23%**。
  - **工程建议**：配送费税率做成每家餐厅可配置项，以各店会计确认为准。
- **Uber Direct / Glovo → 餐厅**：
  - 平台开具 B2B 物流服务费发票（葡萄牙 23% IVA 或欧盟跨境反向征税 `autoliquidação`，取决于开票主体），由餐厅会计作为成本/进项处理。
  - **开发注意**：对接询价 API 时务必确认返回价格是否**含税**，避免餐厅少收税差。

## 4. 我方与商户各自要做的事

### 我方公司（`FAINA VAIDOSA, LDA`）
- 完成母账号注册与 `direct.organizations` + `BILLING_TYPE_DECENTRALIZED` 商务开通。
- 开发 4 个核心能力：询价（Quote）、叫骑手（Create Delivery）、状态回调（Webhook）、取消订单（Cancel）。
- 后台提供餐厅配置：取餐地址/经纬度/取餐备注/联系人、启用渠道、配送费缓冲/税率。
- 在开发测试阶段使用 `Developer` 页面的 **`Switch to test`** 沙盒模式（不派真骑手、不扣费）。

### 商户（餐厅老板）
- 提供精确取餐地址、地图坐标、取餐口备注与联系电话。
- 配合完成各自子账号的银行卡绑定，并确认配送费 IVA 税率与取消/退款规则。
- 员工了解：查看骑手预计到达时间、扣款失败或无人接单时的处理方式。

## 5. 今日进度（Uber Direct）

### 已完成
- [x] 注册 Uber Direct 组织（`FAINA VAIDOSA, LDA`，注册邮箱 `hello@oulin.eu`）。
- [x] 完成 `Billing` → `Invoice Settings`（`Legal Entity`，未勾选 `Small Business Regime for VAT`）。
- [x] 解锁左侧 **`Developer`** 菜单，已获取 `Customer ID`、`Client ID` 与 `Client secret`（凭据本地保管，**严禁提交到 Git**）。
- [x] 确认官方渠道区别：
  - `developer.uber.com` 创建应用页不含 `Uber Direct`（不用在那边选 API Suite）。
  - 之前拿到的 Google Form 为 **Uber Eats (Marketplace)** 支持表单，不是 Uber Direct。
  - 真正的 Uber Direct API 支持入口为：`https://uber.retool-hosted.com/p/direct-integration-support/Home`
  - 后台右下角聊天客服仅处理配送单问题，无 API 权限。

### 发现的阻塞项
- [ ] 使用新生成的 `Customer ID` + `Client ID` 登录上述 Retool 支持门户时，表单返回 `! true`（实测后台 `get_req_id` 返回 HTTP 200 但结果为空数组）。
  - 判断：新注册账号尚未同步到该支持门户名单，或该门户仅放行已建档合作方。

### 待办 / 下一步
- [ ] 用 `hello@oulin.eu` 发送邮件至 `uberdirect@uber.com` 申请多商户权限与葡萄牙区对接经理（模板见下节）。
- [ ] 隔天重试 Retool 支持门户是否已同步账号。
- [ ] 在 `direct.uber.com` → `Developer` 切换至 **`Switch to test`**，验证询价/下单/Webhook/取消接口。
- [ ] （后续）启动 **Glovo On-Demand** 葡萄牙商务申请与合同对接。

## 6. 发给 `uberdirect@uber.com` 的邮件模板

**Subject:** `New Uber Direct Multi-Merchant Integration — Portugal (FAINA VAIDOSA, LDA)`

```text
Hello Uber Direct Team,

We are a restaurant ordering SaaS platform based in Portugal (FAINA VAIDOSA, LDA).
We have just created our Uber Direct organization and would like to request multi-merchant API onboarding:

- Enable the `direct.organizations` scope (so we can provision sub-organizations for each restaurant)
- Enable `BILLING_TYPE_DECENTRALIZED` (so each restaurant binds its own payment method and pays its own delivery fees)
- Connect us with an Account Manager / Partner Engineering contact for Portugal

Our newly created account details:
- Organization / Customer ID: <CUSTOMER_ID>
- Client ID: <CLIENT_ID>
- Registered email: hello@oulin.eu

Note: We also tried logging into the Direct Integration Support portal (Retool), and our new keys are not recognized there yet.

Thank you!
```

> 注：正文里用 **restaurant ordering SaaS platform** 而非未提审的 POS 表述；发送前填入本地保管的 `<CUSTOMER_ID>` 与 `<CLIENT_ID>`（**不要**附带 `Client secret`）。
