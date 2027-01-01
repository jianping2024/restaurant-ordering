# 预订升级：搜人、一键入座开桌与特殊活动预订（定稿）

> **状态：定稿（2027-01-01）· 未实现**  
> **权威：是**（本子模块产品与开发口径；与实现冲突时以本文为准，改行为先改本文）  
> **所属域**：预订域（`reservations`）+ 复用现有桌台开台与结账域（`table_sessions` / `buffets` / `checkout_invoice_tickets`）  
> **跨模块总览**：[`./customer-registration-coupons.zh.md`](./customer-registration-coupons.zh.md#16-全局三大轨道与开发步骤)  
> **会员衔接**：[`./customer-registration-coupons.zh.md`](./customer-registration-coupons.zh.md)（共享 `customers` 客档，但本模块可独立先行上线，不依赖会员卡）

---

## 0. 一句话与边界

**把前厅“找到客人 → 一键入座开桌 → 特殊节日按活动价自动生成账单”连成一条线。**

| 项 | 定稿口径 |
|---|---|
| 预订搜人 | 前厅在预订页按姓名、完整手机号或手机尾号秒查预订，直接看到时段、人数、已排桌台与备注 |
| 一键到店入座开桌 | 在预订行点「到店入座」，直接复用现有开台逻辑开启已预排桌台，并标为 `seated` |
| 特殊活动预订 | 老板可新建母亲节、情人节、跨年等活动，设主题、起止时间、大人/小孩价与可选人数上限 |
| **「自动结算」定义** | **到店入座时自动按活动的大人/小孩价格生成人头费账单**；客人吃完走现有结账/分单/开票流程。**不做**线上预付或定金扣款 |
| 第三方支付 | **后期再做**（审批通过后再单独评估活动预付/定金与外卖第 2 阶段配送） |
| 会员卡衔接 | 先做 **Apple Wallet `.pkpass`**（会员第 5 期）；完成后在扫码识别时直接查出该会员当日已确认预订并直达「到店入座」（复用本模块能力，零返工） |

---

## 1. 现状盘点（基于仓库 2027-01-01 真实底座）

1. **已有能力（直接复用，禁止重造）**
   - `reservations` 表：`reservation_date`、`slot_time`、`party_size`（总人数）、`guest_name` / `guest_phone`（E.164）/ `guest_email` / `guest_note`、`source`（`^[a-z0-9_-]{1,32}$`）、`status`（目前仅 `'new' | 'confirmed' | 'declined'`）。
   - `reservation_tables` + `assign_reservation_tables` RPC：支持多桌分配与防时间冲突（UTC `tstzrange` + 店铺级 advisory lock）。
   - 开台唯一写路径：`openTableSessionIfAbsent` / `ensureOpenTableSession`（普通单点店）与 `applyBuffetOpenToSession`（自助餐/按人头计费行）。
   - 计价与开票底座：`buffets` / `buffet_price_rules` / `resolve_buffet_prices` / `checkout_invoice_tickets`。
2. **缺失能力（本次新增）**
   - 预订状态缺 `'seated'`（已入座），也未记录开出的 `table_session_id` / `seated_at` / `seated_by_user_id`。
   - 预订后台缺姓名/手机号搜索框。
   - 缺少独立活动预订定义表（`reservation_events`）与预订行上的活动关联及大人/小孩分项人数。

---

## 2. 功能 1：预订搜人

| 项 | 规则 |
|---|---|
| 入口 | 后台预订页（`ReservationsInbox` / `ReservationsTimelineView`）顶部搜索框 |
| 搜索维度 | 客人姓名（大小写不敏感模糊匹配）、手机号（支持完整号码或后 4 位等数字片段） |
| 排序与默认范围 | 默认优先展示**门店时区当日**的 `confirmed` 预订（可切全部日期/状态），按 `slot_time` 升序 |
| 展示内容 | 姓名、手机号、时段、人数（活动预订显式展示「大人 X + 小孩 Y」）、已排桌台、客人备注 |
| 会员卡衔接（后期） | 会员第 2/5 期完成后，收银台扫 Apple Wallet 钱包卡二维码或输 6 位 `member_code` 时，若今日有该 `customer_id` 的 `confirmed` 预订，直接跳出该预订并显示「到店入座」按钮 |

---

## 3. 功能 2：一键到店入座开桌

### 3.1 数据变更（仅增，不破坏旧状态）

- `reservations.status` 约束扩展为：`CHECK (status IN ('new', 'confirmed', 'declined', 'seated'))`
- `reservations` 新增可空列：
  - `seated_at timestamptz null`
  - `seated_by_user_id uuid null FK -> auth.users(id) ON DELETE SET NULL`
  - `table_session_id uuid null FK -> table_sessions(id) ON DELETE SET NULL`（多桌时指向主桌会话）

### 3.2 入座规则（严防误开桌与算错钱）

| 场景 | 行为 |
|---|---|
| 触发前置 | 仅 `status = 'confirmed'` 的预订显示「到店入座」按钮；须具备预订管理或楼面开台权限 |
| 未提前排桌 | 弹出桌台选择器（复用 `ReservationTablePicker`）先选桌台，再继续入座 |
| 预排桌被占用 | 任一目标桌已有 `open` / `billing` 会话 → 明确拦住并提示哪张桌仍未结账，引导换桌，**禁止静默覆盖** |
| **普通单点餐厅（非活动预订）** | 调用现有 `openTableSessionIfAbsent` 开启预排桌台 → 回填 `status = 'seated'`、`table_session_id`、`seated_at` → 跳转桌台详情点餐 |
| **自助餐餐厅（非活动预订）** | 因普通预订只存总人数 `party_size`（未分大人/小孩），**弹出复用现有开台面板并默认把 `party_size` 预填到成人栏**，店员核对大人/小孩人数后点确认 → 调 `applyBuffetOpenToSession` 开台并回填 `seated`（绝不擅自把小孩按成人价计费） |
| **特殊活动预订（已分大人/小孩）** | 直接带入预填的 `adult_count`、`child_count` 与活动锁定的单价，点击确认一次完成开台 + **自动生成活动人头费账单行** + 标为 `seated` |
| **多桌预订** | 若预排了多桌（如 `T05 + T06`），确认时明确提示涉及哪几张桌，开主桌会话（或按现有同行组口径成组；实现时在方案步骤 2 对齐同行组 `buffet` 一致性校验，不另造第二套并桌逻辑） |
| 会员关联（若总闸开） | 若 `reservations.customer_id` 非空，后续结账关联同一客档（遵循会员文档的认人分级规则：报手机号仅攒分，核销券须出示卡/6 位码） |

---

## 4. 功能 3：特殊活动预订（母亲节 / 情人节 / 跨年等）

### 4.1 领域模型与复用边界

遵循单一计价与结账域原则——**活动表只定义「什么时候能订、多少钱、最多接多少」，绝不自建第二套结账、分单或发票表**：

**新建表 `reservation_events`（活动定义，RLS 按店隔离）**

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | `uuid PK default gen_random_uuid()` | |
| `restaurant_id` | `uuid not null FK -> restaurants(id) ON DELETE CASCADE` | |
| `name` | `jsonb not null` | `{pt, en, zh}` 主题名称（如「母亲节晚宴」「跨年倒数」） |
| `description` | `jsonb not null default '{}'` | `{pt, en, zh}` 可选简介/菜单说明 |
| `starts_at` / `ends_at` | `timestamptz not null` | 活动开始与结束时间（展示与时段切分一律按 `restaurants.timezone`）；`CHECK (ends_at > starts_at)` |
| `adult_price` | `numeric(10,2) not null CHECK (adult_price >= 0)` | 活动大人单价（含税，按门店餐食 IVA 口径） |
| `child_price` | `numeric(10,2) not null default 0 CHECK (child_price >= 0)` | 活动小孩单价；`child_enabled = false` 时忽略 |
| `adult_enabled` | `boolean not null default true` | 至少启用一边（与 `buffet_price_rules` 同构：`CHECK (adult_enabled OR child_enabled)`） |
| `child_enabled` | `boolean not null default true` | 关闭后客人端不显示小孩人数选择 |
| `max_guests` | `integer null CHECK (max_guests IS NULL OR max_guests > 0)` | 可选：整个活动累计总人数上限（防超订；空=不限） |
| `slot_interval_minutes` | `integer null CHECK (slot_interval_minutes IS NULL OR slot_interval_minutes BETWEEN 15 AND 180)` | 可选：覆盖门店默认订座间隔 |
| `vat_rate` | `numeric(5,2) null` | 可选：活动人头费税率；空则复用门店餐食默认税率 |
| `is_paused` | `boolean not null default false` | 暂停接收新预订（不影响已提交预订） |
| `is_active` | `boolean not null default true` | 下架归档（不影响历史预订与账单） |
| `created_at` / `updated_at` | `timestamptz not null default now()` | |

**`reservations` 扩展可空列**

| 列 | 类型 | 说明 |
|---|---|---|
| `event_id` | `uuid null FK -> reservation_events(id) ON DELETE SET NULL` | 空=普通预订；非空=特殊活动预订 |
| `adult_count` | `integer null CHECK (adult_count IS NULL OR adult_count >= 0)` | 活动预订必填（`adult_count + child_count = party_size`） |
| `child_count` | `integer null CHECK (child_count IS NULL OR child_count >= 0)` | 活动预订必填（`child_enabled = false` 时必为 0） |
| `adult_unit_price_snapshot` | `numeric(10,2) null` | **提交预订时的活动大人单价快照**（后台改价不回改已订客人价格） |
| `child_unit_price_snapshot` | `numeric(10,2) null` | **提交预订时的活动小孩单价快照** |

### 4.2 客人端体验（云端 `/{slug}/reserve`，on-prem `/reserve`）

1. 当存在 `is_active = true AND is_paused = false` 且 `ends_at > now()` 的活动时，订座页顶部展示活动卡片（主题名、起止日期时间、大人价 / 小孩价、剩余名额提示如已设上限）。
2. 客人点选某个活动进入下单表单：
   - 可选时段严格落在 `[starts_at, ends_at)` 内（按门店时区）。
   - 人数分别填写**大人**与**小孩**（`child_enabled = false` 仅填大人）。
   - 实时展示**预计活动餐费小计**（`大人×单价 + 小孩×单价`），并明确文案：「**到店后自动计入账单，现场结账；无需线上预付**」。
   - 提交时在事务内校验名额上限（店铺级 advisory lock 防并发超订）并写入单价快照。
3. 未选活动则完全走现有普通订座流程，零影响。

### 4.3 「自动生成账单」落点（复用现有开台与结账体系）

- 客人到店点 **「到店入座」** 时，服务端按预订快照的 `(adult_count, adult_unit_price_snapshot, child_count, child_unit_price_snapshot)` **自动在开出的桌台会话里生成活动人头费订单行**（与现有 `buffet_base` 同一条结算/开票/营业额管道，支持后续改人数、加酒水单点、整桌/均摊/按菜分单、IVA 开票、营业额统计）。
- 活动价一旦写入订单行即以订单行为准；若店员后续在桌台详情调整实际到店大人/小孩数，按锁定快照单价重新计算该人头费行，并同步更新营业额与待付金额。
- 堂食总闸与活动开关独立：无活动或非活动预订完全按现有路径运行。

---

## 5. 开发步骤（独立 3 步，不混进会员第 1 期）

| 步 | 名称 | 交付物与验收一句话 |
|---|---|---|
| **R1** | **预订搜人 + 一键入座开桌** | 扩展 `reservations`（`seated` 状态、`seated_at`、`table_session_id`）+ 顶部搜人框（姓名/电话/尾号）+ 「到店入座」按钮（复用 `openTableSessionIfAbsent` / `applyBuffetOpenToSession`；被占桌拦截；自助餐弹面板预填人数） |
| **R2** | **特殊活动预订表 + 后台配置 + 客人端下单** | 新增 `reservation_events` 与 `reservations` 活动/人数/价格快照列；后台新建/编辑/暂停活动（主题三语、起止时间、大人/小孩价、可选上限）；客人端活动卡片与下单（advisory lock 防超订、标注现场结账） |
| **R3** | **活动入座自动生成账单 + 回归验收** | 活动预订点「到店入座」自动写入按快照计价的人头费订单行；打通加单、分单、IVA 发票、营业额报表与 `clear_restaurant_business_data`；全流程 UAT（含普通预订回归、并发超订、多桌、改人数、会员总闸关/开零冲突） |

---

## 6. 当前明确不做

- **线上预付 / 定金 / 自动扣款**（第三方支付后期再做；审批通过后另出文档评估）。
- **在活动模块内另建一套收银台、发票或报表**（一律复用现有结账域）。
- **活动券与核销强耦合**（等会员第 3 期完成后，活动生成的账单天然按同一结账域兼容现金券/单品券等规则）。
- **未核实的 90 天自动删除旧承诺**：与会员文档一致，隐私文案改写以会员第 1 期同步清理为准。
