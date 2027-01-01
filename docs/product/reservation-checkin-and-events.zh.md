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
| 一键到店入座开桌 | 在预订行点「到店入座」，复用现有开台规则开启已预排桌台，并标为 `seated`；点错可撤销，没来可标「未到店」 |
| 特殊活动预订 | 老板可新建母亲节、情人节、跨年等活动，**选一个套餐**，设主题、起止时间、大人/小孩价与可选人数上限 |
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

- `reservations.status` 约束扩展为：`CHECK (status IN ('new', 'confirmed', 'declined', 'seated', 'no_show', 'cancelled'))`
- `reservations` 新增可空列：
  - `seated_at timestamptz null`
  - `seated_by_user_id uuid null FK -> auth.users(id) ON DELETE SET NULL`
  - `table_session_id uuid null FK -> table_sessions(id) ON DELETE SET NULL`（多桌时指向主桌会话；并台时随之改指目标会话）
- `reservation_tables` 新增 `is_primary boolean not null default false`，部分唯一索引 `UNIQUE (reservation_id) WHERE is_primary`；`assign_reservation_tables` 增加主桌参数，仍是唯一排桌写入口。
- **新增表 `table_session_linked_tables`**（副桌挂到主桌会话）：`table_id uuid PK FK -> restaurant_tables(id) ON DELETE CASCADE`、`session_id uuid not null FK -> table_sessions(id) ON DELETE CASCADE`、`restaurant_id uuid not null FK -> restaurants(id) ON DELETE CASCADE`、`created_at`。`table_id` 作主键，保证一张桌同时只跟一个主桌；会话关闭时在同一事务删除。`RLS on`，写入只走服务端 RPC。

### 3.2 入座规则（严防误开桌与算错钱）

| 场景 | 行为 |
|---|---|
| 触发前置 | 仅 `status = 'confirmed'` 的预订显示「到店入座」按钮；须具备预订管理或楼面开台权限 |
| 未提前排桌 | 弹出桌台选择器（复用 `ReservationTablePicker`）先选桌台，再继续入座 |
| 预排桌被占用 | 任一目标桌已有 `open` / `billing` 会话，或正作为副桌挂在别的会话 → 明确拦住并提示是哪张桌，引导换桌，**禁止静默覆盖**。注意 `openTableSessionIfAbsent` 遇到已开的桌会直接返回旧会话，入座必须自己先查，不能依赖它拦截 |
| **普通单点餐厅（非活动预订）** | 开启预排桌台 → 回填 `status = 'seated'`、`table_session_id`、`seated_at` → 跳转桌台详情点餐 |
| **自助餐餐厅（非活动预订）** | 因普通预订只存总人数 `party_size`（未分大人/小孩），**弹出复用现有开台面板并默认把 `party_size` 预填到成人栏**，店员核对大人/小孩人数后点确认 → 开台并回填 `seated`（绝不擅自把小孩按成人价计费） |
| **特殊活动预订（已分大人/小孩）** | 直接带入活动绑定的套餐、预填的 `adult_count`、`child_count` 与活动锁定的单价，点击确认一次完成开台 + **自动生成活动人头费账单行** + 标为 `seated` |
| **多桌预订** | 见 §3.3：可指定主桌，指定后全部桌共用主桌一张账单 |
| 会员关联（若总闸开） | 若 `reservations.customer_id` 非空，后续结账关联同一客档（遵循会员文档的认人分级规则：报手机号仅攒分，核销券须出示卡/6 位码） |

### 3.3 多桌与主桌（预订多桌、同行组共用一套规则）

排桌或入座时选了多张桌，界面多一个**可选项「指定主桌」**（入座时仍可更改）：

| 情况 | 行为 |
|---|---|
| **指定了主桌** | 只开主桌一个会话，其余为副桌，全部显示占用，副桌标「随 T05」。**客人扫任何一张副桌的二维码，都进入主桌点餐**；厨房票、账单、收款、发票一律用主桌桌号 |
| **没指定主桌** | 每张桌各开各的会话、各点各的、各结各的；自助餐店由店员逐桌填写人数 |
| **活动预订选了多桌** | **必须指定主桌**，活动人头费只记在主桌一份，避免重复计费 |
| 中途调整 | 店员可把副桌单独释放（已点的菜留在主桌账单，不拆回）；主桌转台时副桌跟着会话走；主桌并入别桌时副桌改挂目标会话 |
| 关台 | 主桌会话关闭，全部副桌同时释放 |

实现约束：
- 副桌 → 主桌的换算只放在顾客桌台唯一解析入口 `resolveCustomerTableContext`，点餐页、账单页与 Realtime 订阅都使用换算后的主桌，不在各页面各写一套。
- 副桌不能单独开台；开台、转台、并台、楼面看板与排桌冲突检查都要把 `table_session_linked_tables` 视为占用。

**同行组指定主桌**（没有预订、临时来的多桌客人也能用）：

| 情况 | 行为 |
|---|---|
| 入口 | 看板同行组组头「指定主桌」，可选；需具备并桌权限 `tables.merge`。不指定则同行组与现在完全一样 |
| 主桌还没开台 | 先开主桌，再挂其余桌 |
| 组内其他桌还没开台 | 直接挂为副桌，扫码即进主桌 |
| 组内其他桌**已经开台点过菜** | 先弹窗列出这些桌，确认后用现有并台 `merge_table_sessions` 把菜和人数并入主桌，再挂为副桌 |
| 某桌**已收过款**、套餐不同或其他不能并台的情况 | 沿用现有并台规则拒绝，并指出是哪张桌；整次操作不生效，不会只并一半 |
| 指定后再加桌进组 | 新桌自动按上面规则挂到主桌；移出组则释放该副桌 |
| 更换主桌 | 用现有转台把主桌会话转到新主桌，原主桌改为副桌 |
| 解散同行组 | 副桌全部释放，账单留在主桌 |
| **呼叫结账** | 现网组内超过 1 桌就报 `party_merge_required`。改为**按独立账单数判断**：组内全部挂在同一主桌时只有一张账单，可直接呼叫；仍有两张以上独立账单时照旧要求先并桌 |

- 主桌只由 `table_session_linked_tables` 表达，同行组表**不另存「主桌」字段**，避免两处不一致。
- 指定主桌（并台 + 挂副桌）在同一个事务内完成。

**来源桌小字与历史订单**（预订多桌、同行组相同）：

| 位置 | 显示 |
|---|---|
| 厨房票 / 备餐屏 / 传菜 | 大字为主桌 `T05`；从副桌扫码或由店员为副桌点的菜，菜名下加小字「来自 T06」。同一道菜来自不同桌时分行显示，不合并数量 |
| 历史订单列表 | **只有一行**，桌号写「T05（含 T06、T07）」，金额与人数只算一次 |
| 历史按桌筛选 | 选 T06 也能查到这一单，显示同一行，不另造一条 T06 订单 |
| 历史订单详情 | 顶部写「主桌 T05 · 副桌 T06、T07」；菜品仍按下单时间排列，副桌的菜带小字「来自 T06」，主桌的菜不加字 |
| 客人账单、预结单、发票 | 只写主桌桌号，不显示来源小字；相同菜品照常合并 |
| 营业额与桌台统计 | 全部计入主桌，副桌不重复计 |

- **菜品来源**：订单菜品行新增可选快照 `source_table_id`、`source_table_name`，下单时写入，仅副桌来源才有。桌子以后改名或删除，历史仍显示当时的桌号。指定主桌时从副桌并过来的已点菜品，同样补写来源。
- **主副桌关系**：`table_session_linked_tables` 关台即删，不能供历史查询。挂上与释放副桌时，在现有 `table_session_events` 各记一条（`event_type` 增加 `link` / `unlink`，`from` = 副桌，`to` = 主桌），历史列表、筛选与详情只读这里。
- 来源小字只用于显示，不参与计价、分单、合并或用券校验。

### 3.4 入座、撤销、未到店、取消

| 操作 | 前提 | 结果 |
|---|---|---|
| **到店入座** | `confirmed` | → `seated`。开台、写人头费、挂副桌、改预订状态在**同一个数据库事务**内完成，失败则全部不生效；重复点击只生效一次 |
| **撤销入座**（点错了） | 本桌没有点过菜（系统自动写的人头费行不算）、没有收款、没有呼叫结账 | 关闭该空会话、释放副桌，→ 回到 `confirmed`，排桌保留。已点菜或已收款则拒绝，提示走正常关台 |
| **未到店** | `confirmed` 且已过预订时间 | → `no_show`，释放桌台与活动名额。由店员手动点，系统不自动判定 |
| **取消** | `new` / `confirmed`，客人来电取消 | → `cancelled`，释放桌台与活动名额；与店方拒绝 `declined` 区分，便于统计 |
| **恢复** | `no_show` / `cancelled`（客人迟到又来了） | 重新检查桌台冲突与活动名额，通过才回到 `confirmed`；桌被占则要求重新排桌 |

- **入座不丢排桌**：现网状态只要变为非 `confirmed` 就删除 `reservation_tables`，冲突检查、时间轴和楼面提示也只看 `confirmed`。须改为：只有 `declined` / `cancelled` / `no_show` 才释放；`seated` 保留排桌并继续占桌，直到对应会话关闭。
- 以上操作全部记 `operation_logs`。

---

## 4. 功能 3：特殊活动预订（母亲节 / 情人节 / 跨年等）

### 4.1 领域模型与复用边界

遵循单一计价与结账域原则——**活动表只定义「什么时候能订、多少钱、最多接多少」，绝不自建第二套结账、分单或发票表**：

**新建表 `reservation_events`（活动定义，RLS 按店隔离）**

| 列 | 类型 | 说明 |
|---|---|---|
| `id` | `uuid PK default gen_random_uuid()` | |
| `restaurant_id` | `uuid not null FK -> restaurants(id) ON DELETE CASCADE` | |
| `buffet_id` | `uuid not null FK -> buffets(id)`（默认 `NO ACTION`） | **活动使用的套餐**，决定客人能点哪些菜、税率与账单名称。**可以选未激活、或还没到生效日期的套餐** |
| `name` | `jsonb not null` | `{pt, en, zh}` 主题名称（如「母亲节晚宴」「跨年倒数」） |
| `description` | `jsonb not null default '{}'` | `{pt, en, zh}` 可选简介/菜单说明 |
| `starts_at` / `ends_at` | `timestamptz not null` | 活动开始与结束时间（展示与时段切分一律按 `restaurants.timezone`）；`CHECK (ends_at > starts_at)` |
| `adult_price` | `numeric(10,2) not null CHECK (adult_price >= 0)` | 活动大人单价（含税）；活动计价只认本表，不读套餐自己的价格规则 |
| `child_price` | `numeric(10,2) not null default 0 CHECK (child_price >= 0)` | 活动小孩单价；`child_enabled = false` 时忽略 |
| `adult_enabled` | `boolean not null default true` | 至少启用一边（与 `buffet_price_rules` 同构：`CHECK (adult_enabled OR child_enabled)`） |
| `child_enabled` | `boolean not null default true` | 关闭后客人端不显示小孩人数选择 |
| `max_guests` | `integer null CHECK (max_guests IS NULL OR max_guests > 0)` | 可选：整个活动累计总人数上限（空=不限；已占名额统计 `status IN ('new', 'confirmed', 'seated')`，`declined` / `cancelled` / `no_show` 自动释放） |
| `slot_interval_minutes` | `integer null CHECK (slot_interval_minutes IS NULL OR slot_interval_minutes BETWEEN 15 AND 180)` | 可选：覆盖门店默认订座间隔 |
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

- 客人到店点 **「到店入座」** 时，服务端按活动绑定的套餐与预订价格快照写入**一条现有的 `buffet_base` 人头费行**（单价用快照，另带 `reservation_event_id` 标记）。**不新造 `event_base` 行类型**，改人数、分单、IVA 开票、营业额、客人点餐权限全部沿用现有套餐逻辑。
- **未激活套餐的放行范围**：只有活动入座、以及该桌入座后的改人数可以使用，跳过 `is_active` 与当前时段检查；普通开台列表、顾客首页和其他桌仍看不到、选不了它。现网 `runBuffetWaiterOpenPipeline` 只认已激活套餐，须把「本桌当前套餐」也纳入，否则活动桌改人数会报 `buffet_not_found`。
- **套餐起订人数 `min_guest_count`** 在客人提交活动预订时就校验，不留到入座才报错。
- 有未入座预订的活动所绑定的套餐不可删除或更换。
- 人头费券（`buffet_headcount`）遇到带 `reservation_event_id` 的行一律不可抵扣。
- 活动价一旦写入订单行即以订单行为准；若店员后续在桌台详情调整实际到店大人/小孩数，按锁定快照单价重新计算该人头费行，并同步更新营业额与待付金额。
- 堂食总闸与活动开关独立：无活动或非活动预订完全按现有路径运行。

---

## 5. 开发步骤（独立 3 步，不混进会员第 1 期）

| 步 | 名称 | 交付物与验收一句话 |
|---|---|---|
| **R1** | **主桌能力 + 预订搜人 + 一键入座开桌** | 先做共用的 `table_session_linked_tables`（扫副桌码进主桌、楼面显示占用、关台释放），同行组与预订都接上「指定主桌」；厨房票来源桌小字、历史订单主副桌显示；扩展 `reservations` 状态与入座列、`reservation_tables.is_primary`；顶部搜人框（姓名/电话/尾号）；「到店入座 / 撤销 / 未到店 / 取消 / 恢复」；被占桌拦截；自助餐弹面板预填人数 |
| **R2** | **特殊活动预订表 + 后台配置 + 客人端下单** | 新增 `reservation_events`（绑定套餐，可选未激活套餐）与 `reservations` 活动/人数/价格快照列；后台新建/编辑/暂停活动（套餐、主题三语、起止时间、大人/小孩价、可选上限）；客人端活动卡片与下单（advisory lock 防超订、标注现场结账） |
| **R3** | **活动入座自动生成账单 + 回归验收** | 活动预订点「到店入座」写入带 `reservation_event_id` 的 `buffet_base` 行；未激活套餐放行；打通改人数、加单、分单、IVA 发票、营业额报表与 `clear_restaurant_business_data`；全流程 UAT（普通预订回归、并发超订、多桌主副桌、撤销入座、会员总闸关/开零冲突） |

---

## 6. 当前明确不做

- **线上预付 / 定金 / 自动扣款**（第三方支付后期再做；审批通过后另出文档评估）。
- **在活动模块内另建一套收银台、发票或报表**（一律复用现有结账域）。
- **活动券与核销强耦合**（等会员第 3 期完成后，活动账单天然兼容固定价值的 `cash` 现金券与 `menu_item` 单品券，**但默认排除日常 `buffet_headcount` 免人头券**，避免平时低价券抵扣节日高价菜单）。
- **自动删除客人资料**：一律由店员手动清除（单条，或一键清除 90 天前的记录）；现网的 90 天自动删除与对应文案在会员第 1 期去掉。
