# 后台布局层 3 个 Provider 拆分方案

> 状态：已按代码评审修订，**待复审，未开工**。先测量，再决定做到哪一步（见 §0）  
> 目标：把 `apps/web/src/app/dashboard/r/[slug]/layout.tsx` 中全站挂载的 3 个 Provider 拆为**全站角标层**和**业务页明细层**，非业务页不再拉取完整列表，同时不丢失现有的红点、横幅和提示音。

---

## 0. 建议：先测量，再决定做到哪一步

**已于 2027-01-01 完成本地测量与首批高性价比修复（提交 `1507ff46`）：**

| 接口（本地 `next dev`，白云 `restaurant-mohnrib5`） | 热态单次耗时 | 本地返回大小 | 本地数据量 | 备注 |
| --- | --- | --- | --- | --- |
| `checkout/requests` | **643–649 ms** | 15 B | 0 条 | 未登录 401 也要 ~380 ms（固定开销大） |
| `reservations` | **688–691 ms** | 6,993 B | 3 条预约 + 22 张桌 | `tables` 占 4,216 B，预约占 2,046 B |
| `online-takeaway` | **637–706 ms** | 3,971 B → **2,139 B** | 2 条外卖单 | 瘦身 48→18 列后，`orders` 3,684 B → **1,852 B（−49.7%）** |
| **3 个并发一起拉** | **1,797 ms** | ~11 KB | — | 接近 3 次串行叠加 |

按库里真实单行 JSON 大小推算的满上限原始体积：`online_takeaway_orders`（瘦身前 48 列）200 条 ≈ 356 KB（瘦身后减半），`reservations` 500 条 ≈ 360 KB，`bill_splits` 100 条 ≈ 70 KB（单行最大 10,911 B）。

- **`bill_splits` 计数查询计划**（`restaurant-mo9y14xc`，1,112 条 `bill_splits`）：**2.57 ms**，仅读 6 个页（`shared hit=5 read=1`），走部分唯一索引 `idx_bill_splits_one_active_per_session`，无需新增迁移。
- **Node 与 Postgres 时钟差**：本地同机 ≈ 0 秒（上云后仍需核对跨机偏差）。
- **已落地（`1507ff46`）**：
  - ✅ `session_collected_payments` 改为服务端 `GET .../checkout/requests`（按 `dashboard.checkout.view`）一起返回，删除浏览器直查（已在真实浏览器部分收款活单 `A-04` 上核对通过）；
  - ✅ `listOnlineTakeawayOrders` 报错改为抛错返回 500，前端 `catch` 保留旧列表；
  - ✅ 抽共用声音工厂 `createStaffVoiceAlert`（补齐外卖 `NotAllowedError` 跳过兜底与 `capture: true` 监听）；
  - ✅ 外卖 `select *` 瘦身为 18 列（`ONLINE_TAKEAWAY_STAFF_LIST_SELECT` + `OnlineTakeawayOrderListItem`）。
- **未测项**：生产构建（`next start`）耗时、真实门店高峰期 Realtime 触发频率。

**当前结论**：进入 **Phase 0（角标接口）→ Phase 1（建立角标层 + 下沉外卖）**，把外卖的列表请求从非业务页摘掉；结账和预约按计划分别留在 Phase 2、Phase 3。

---

## 1. 现状

### 1.1 谁在用什么

| Provider | 全站消费者 | 全站实际需要 | 明细消费者（仅业务页） | 一次拉取的内容 |
| --- | --- | --- | --- | --- |
| `CheckoutRequestsProvider` | `DashboardTopBar` | 待处理数量 | `CheckoutRequestsManager`、`CheckoutRequestDetailHost` | 最多 100 条 `bill_splits` + 按人结账的呼叫状态；浏览器再查一次 `session_collected_payments` |
| `ReservationsProvider` | `DashboardTopBar`、`ReservationsBanner`、**Provider 内的提示音** | 新预约数量、新到达信号、声音开关 | `ReservationsInbox`、`ReservationTablePicker`、`ReservationsTimelineView`、`CreateReservationModal` | 今天及以后最多 500 条预约 + 桌台数据 + 门店预约设置 |
| `OnlineTakeawayProvider` | `OnlineTakeawayBanner`、**Provider 内的提示音** | 待处理数量、新到达信号、声音开关 | `online-takeaway/page.tsx` | 最多 200 条外卖单（`select *`）+ 关联桌台会话 + 外卖设置 |

结账没有全站横幅，也没有全站提示音：提示音在 `CheckoutRequestsManager` 里，只在结账页响。本方案保持这一点。

### 1.2 什么时候会拉

布局在同一门店内切换页面时**不会重新挂载**，所以不是「每开一页拉一次」。完整列表在以下时机拉取：

- 首次进入或刷新后台、切换门店；
- 页面从隐藏变为可见：结账和预约的 `useRestaurantStaffEntryReconcile` 拉一次，Realtime 重新订阅成功后再补拉一次；外卖只有后一次；
- 窗口重新获得焦点（结账和预约）；
- 对应表的 Realtime 事件（防抖：外卖默认 1.2 秒，预约 0.8 秒）。

### 1.3 代价

明细层下沉后，每次进入业务页都要重新拉一次列表。频繁往返结账页的收银员，这一页的请求会**变多**。因此改造前后都要实测对比（见 §6），不能只看非业务页的收益。

---

## 2. 终态架构

```mermaid
flowchart TD
  Layout["dashboard/r/[slug]/layout.tsx"] --> Badges["DashboardQueueBadgesProvider（全站）"]
  Badges -->|"GET .../staff/dashboard-badges"| BadgeAPI["角标接口：数量 + 待处理编号和创建时间"]
  RT["Realtime：bill_splits / reservations / online_takeaway_orders"] --> Badges
  Badges --> TopBar["DashboardTopBar 红点"]
  Badges --> Banners["预约横幅 / 外卖横幅"]
  Badges --> Sound["预约 / 外卖提示音 + 声音开关"]
  Badges -->|"变更信号"| Detail["业务页明细层"]
  Detail -->|"员工操作成功后刷新角标"| Badges
  Layout --> PrintAsk["收款后的打印询问（全站）"]
  Detail --> C["/checkout：CheckoutRequestsProvider"]
  Detail --> R["/reservations：ReservationsProvider"]
  Detail --> T["/online-takeaway：OnlineTakeawayProvider"]
```

### 2.1 职责划分

| 职责 | 唯一归属 |
| --- | --- |
| 红点数量、横幅、横幅高亮 | 全站角标层 |
| 预约 / 外卖的新到达判断、响铃、声音开关、浏览器声音解锁 | 全站角标层 |
| 3 张角标表的 Realtime 订阅（`bill_splits` / `reservations` / `online_takeaway_orders`） | 全站角标层 |
| `reservation_tables` 排桌表的 Realtime 订阅 | 仅 `/reservations` 明细层（不影响红点，只在预约页订阅；频道改用独立名称如 `reservation-tables-${restaurantId}`，避免与角标层的 `reservations-${restaurantId}` 撞名） |
| 列表、筛选、详情、增删改 | 业务页明细层 |
| 结账提示音 | 结账页明细层 |
| 收款后的打印询问和自动开票 | 独立的全站打印询问组件，不拉列表 |

迁移后，明细 Provider 中与角标层重复的代码（到达判断、响铃、`soundEnabled` / `setSoundEnabled` 声音状态、自己的 Realtime 订阅）必须删除，不能两边都留；业务页上的声音开关直接读写角标层。

### 2.2 角标接口

新增 `GET /api/restaurants/[slug]/staff/dashboard-badges`：

```ts
{
  checkoutPendingCount: number | null;        // null = 无权限
  // null = 无权限或未开通 Pro
  reservationNew: { id: string; createdAt: string }[] | null;
  onlineTakeawayPending: { id: string; createdAt: string }[] | null;
  serverNow: string;                          // 服务器当前时间，用作新到达的比较基线
}
```

预约和外卖返回编号和创建时间，而不只是数量，因为只看数量判断不了「有没有新单」：

- 处理一单的同时新来一单，数量不变，会漏响；
- 店员把已处理的预约「重新打开」，数量加 1，会误响。

口径必须与现有列表一致：

| 字段 | 条件 |
| --- | --- |
| `checkoutPendingCount` | 直接复用 `countCheckoutRequestsQueue`（`status = 'requested'` 且 `session_id` 非空，精确总数，无列表的 100 条上限），不另写。极端大店可能出现红点大于列表 100 条上限，属于预期行为 |
| `reservationNew` | `status = 'new'` 且 `reservation_date >=` **门店时区的今天**；不加日期条件，过期未处理的预约会让红点一直亮 |
| `onlineTakeawayPending` | `status` 为 `pending_payment` 或 `paid`，与 `isOnlineTakeawayOrderPending` 共用同一份状态定义 |

- 预约和外卖只查 `id` 和 `created_at`，不取其它字段；3 个查询并发。外卖横幅和顶栏都不展示暂停接单状态，因此角标接口不返回 `onlinePaused`。
- `serverNow` 必须在查询**开始前**取。若在查询后取，查询期间创建的新单会早于基线，永远不响。当前仓库没有现成的数据库时间 RPC；为保持 §4「不新增迁移」，默认在查询前取应用服务器时间（`new Date().toISOString()`）。Phase 0 查 SQL 执行计划时顺带核对应用服务器与数据库的时间差（云端跨机即使差 1～2 秒，也可能让刚打开后台时的新单漏响或误响）；若存在偏差，再补一个极小的只读 `now()` RPC 与 `created_at` 同源。
- 任一查询失败时接口返回 500，前端**保留上一次的值**，不能把失败当成 0。

### 2.3 角标层行为

- **数量：** 预约和外卖取编号列表长度，不另存一份数字。
- **新到达：** 首次加载成功时，记下 `serverNow` 作为基线时间，不响铃。之后只有同时满足以下两点才触发高亮和响铃：
  - 本次会话没见过这个编号；
  - `createdAt` 晚于基线时间。
  - 提示音在新到达判定成立的当下直接触发（仅当当前声音开关开启），不要用 `useEffect` 监听 `arrivalSeq` 去播放，避免静音期间来单后，重新打开声音开关时把旧预约补响一遍。
- **见过的编号**从待处理列表消失后也不移除。
- **重新打开旧预约不响：** 创建时间不变，所以即使它在打开后台之前就已确认、浏览器从没见过，也不会被当成新单。只记编号做不到这一点，因为接口不返回已确认的预约。
- **已知例外：** 预约在打开后台之后才创建，且在浏览器看到它之前就已确认，之后又被重新打开，这时会响一次。可以接受。
- **Realtime：** 收到变更后继续保留防抖（沿用现有节奏：外卖 1.2 秒、预约 0.8 秒），避免短时间连续更新打爆接口；并同时刷新一次角标、通知对应业务页的明细层重新拉列表。**变更信号由 Realtime 事件或重连直接触发，不等待角标接口返回成功**，以免角标接口临时 500 时业务页也跟着不刷新。此外，当角标层因焦点/可见性/`online` 恢复而拉取角标时，若**发现数量或编号集合发生变化**，或处于 **`online` 恢复**，也要通知对应业务页刷新列表，避免红点变了而列表停留在旧数据。每张表全站只有一个订阅，不会重复订阅或频道重名。
- **员工操作后：** 确认预约、处理外卖、收款等操作成功后，明细层主动刷新角标，不等 1.2 秒防抖。
- **请求乱序：** 沿用现有的请求序号做法，只采用最后一次请求的结果。
- **切换门店：** 按 `restaurantId` 重置数量、累计编号和基线，新门店的首次加载不响铃。切店和组件卸载时，还要作废未完成的旧请求（递增请求序号或用 `AbortController` 取消）；否则旧请求晚到时，会把旧门店的红点画到新门店，或在新门店响铃。
- **声音解锁：** 预约或外卖任一启用时，在首次用户手势及打开声音开关时，对已启用的通道分别调用各自的解锁函数（两者是独立的 `HTMLAudioElement`，各有自己的浏览器自动播放锁）。两者逻辑 90% 重复，且外卖目前漏了 `NotAllowedError` 跳过判断（未交互时误播兜底叮咚声），监听也未统一（预约在 `enabled && soundEnabled` 时用 `capture: true` 绑定，外卖关着声音也在绑且无 `capture: true`）；在 **Phase 1** 直接抽一个共用工厂函数（如 `createStaffVoiceAlert({ src, storageKey })`），统一复用预约的 `NotAllowedError` 处理与监听参数，避免搭角标层时再抄一遍。`soundEnabled` 初始值保持 `true`、在 `useEffect` 中再读 `localStorage`（沿用现有两个 Provider 的写法），避免首屏水合报错。
- **外卖付款状态变化不响：** `pending_payment` 变为 `paid` 时，编号和创建时间都不变，不再响铃，与现状一致。

### 2.4 切回窗口的 5 秒冷却

角标层因获得焦点或恢复可见而触发的刷新，若 5 秒内已成功拉过则跳过。首次加载、Realtime、断网重连（`online`）和员工操作后的刷新不受限制。

作用范围要说清楚：它主要减少窗口一直可见时来回切换焦点产生的请求。页面从隐藏恢复时，Realtime 重新订阅后仍会补拉一次，这次补拉用来找回隐藏期间的变更，**必须保留**。

实现方式：在 `use-restaurant-staff-entry-reconcile.ts` 里增加 `StaffEntryReconcileReason = 'mount' | 'visibility' | 'focus' | 'online'`，把触发原因作为参数传给 `refresh(reason)`（老调用方传无参函数仍完全兼容，不改变现有全局行为，也不在角标层另装第二套监听器）。角标层仅在 `reason` 为 `'focus'` 或 `'visibility'` 且 5 秒内刚成功拉过时跳过；`'mount'`、`'online'` 以及 Realtime / 员工操作直接调用都不受冷却限制。注意该 hook 的挂载 `useEffect` 依赖了 `refresh`，角标层传进去的 `refresh` 引用必须保持稳定（只依赖 `enabled` 和门店标识），否则每次重新渲染都会触发 `'mount'` 刷新、绕过 5 秒冷却。

**避免业务页重复拉取：** 停留在 `/checkout`、`/reservations` 或 `/online-takeaway` 并从隐藏切回时，若明细层自己仍挂着 `useRestaurantStaffEntryReconcile`，而角标层在 Realtime 重新订阅后又发一次变更信号，两边会同时触发列表刷新。唯一终态：**切回/焦点监听只留在角标层**；明细层不挂 `useRestaurantStaffEntryReconcile`，只负责进页加载一次 + 听角标层发来的变更信号重拉。

### 2.5 明细层下沉

- 3 个明细 Provider 分别挂到 `/checkout`、`/reservations`、`/online-takeaway` 的路由 `layout.tsx`（统一加 `key={restaurantId}`，防止复用组件时把上一家店的列表短暂留在屏幕上），启用条件和操作权限（如外卖的 `canManage`、`canToggleOnline`）保持现状。
- `CheckoutRequestsProvider` 和 `OnlineTakeawayProvider` 要给页面提供 `loading / ready / failed` 状态，做法与 `ReservationsProvider` 现有的 `status` 一致：
  - 加载中显示加载状态，失败显示重试，`ready` 后才能显示「暂无请求」；
  - 进入 `ready` 后，后台刷新不退回加载中，刷新失败也保留已有列表；
  - 外卖设置（如包装费）和随列表返回的 `canCheckout` 权限在 `ready` 前都不按默认值渲染/决定按钮状态；并删除旧的 `loading: boolean`，只保留 `status`，避免两份加载状态打架。
  - 现有的 `CheckoutRequestsProvider.reload`（`apps/web/src/components/dashboard/CheckoutRequestsProvider.tsx`）是 `catch {}` 静默吞错；下沉后需改为首次失败进入 `failed`、`ready` 后后台刷新失败保留已有列表。
  - 现有的 `OnlineTakeawayProvider.reload` 没有请求序号，也没有 `catch`（目前只有 `try { ... } finally { setLoading(false); }`，断网会变成未捕获报错）；下沉后需补上请求序号和 `catch`（首次失败进入 `failed`、`ready` 后失败保留已有列表），只采用最后一次请求的结果，避免进页加载与 Realtime 刷新并发时旧响应覆盖新响应。
  - 现有的 `listOnlineTakeawayOrders`（`apps/web/src/lib/online-takeaway/online-takeaway-server.ts`）出错时会静默返回 `[]`（`if (error || !data) return []`），需改为抛错并让接口返回 500，否则数据库报错时外卖页会误进 `ready` 空态、不会显示重试。
- 结账页的提示音以**首次 `ready` 时的条数为基线**，之后增加才响。否则每次带着待处理请求进入结账页，条数从 0 变成 N，都会误响。
- 从楼面带着桌台跳进结账页时，`CheckoutRequestsManager` 会因 `focusKey` 额外刷新一次，与 Provider 的首次加载重复。处理规则：
  - 首次加载未完成时，共用那一次请求，不再另发；
  - 加载完成后 `focusKey` 变化（换到另一桌），仍要重新拉取，所以不能直接删掉这段逻辑。
- **打印询问留在全站：** 把 `CheckoutPrintAskController` 及其状态从 `CheckoutRequestsProvider` 中拆出，做成独立的全站组件，放在根布局。
  - 收款后按浏览器返回键等方式离开结账页，未回答的弹框仍要显示，与现状一致；若随结账页下沉，要回到结账页才会再出现。
  - 自动开票仍在收款后立即发起，切换页面不中断，沿用现有的防重复处理。
  - 复用现有的 `checkout-print-ask-store.ts` 作为**唯一状态**。它现在只是普通变量，变化时不会通知页面，且未绑定 `restaurantId`：需要加上订阅能力（如 `useSyncExternalStore`），并在记录上绑定 `restaurantId`（渲染、开票和切换门店时都核对它，切换门店时清空，避免 A 店的打印询问带到 B 店或误用 B 店的 `restaurantSlug`）；`writePendingCheckoutPrintAsk` 在类型上直接要求必传 `restaurantId`，让编译器检查所有写入点。同时删掉 `CheckoutRequestsProvider` 里的 React 状态，并把 `CheckoutRequestDetailHost.tsx` 中的重复写入收口到只写一次 store（第 942 行、第 1044 行的 `writePendingCheckoutPrintAsk`，以及紧随其后的 `setPrintAsk(printAsk)` 和 `applyConfirmPaymentOutcome({ printAsk })`）。
  - 结账明细层订阅这个 store，继续在回答前保留已付清的那一行，回答后移除。具体衔接：收银员停留在 `/checkout` 并完成打印询问时，根布局里的打印询问组件只负责清空 store，结账明细层通过 store 订阅感知到该 `allPaid` 记录被清空后，再把对应的 `billSplitId` 从本地列表移除；同时清理 `applyConfirmPaymentOutcome` 里顺手写 `printAsk` 的分支，避免两边重复写入。调用方须**先写 store 再调 `applyConfirmPaymentOutcome`**（或给它传纯布尔标记如 `holdRowForPrintAsk`），防止那一行在同一个渲染周期里闪掉再出现。`onDone(forAsk)` 是异步结束后才执行的，清空 store 时需核对当前记录仍是同一条 `forAsk`（条件清理），避免请求途中切店后把新门店的打印询问误清掉。
- 列表、筛选、收款和乐观更新逻辑不改。

---

## 3. 权限与租户隔离

- 接口通过 `requireStoreRestaurantId` + `getDashboardAccess` + `can(...)` 鉴权，每个查询都带 `restaurant_id` 条件。
- 每一项是否启用，由一个共用函数判断，根布局、业务页布局和角标接口都调用它：

| 项 | 条件 |
| --- | --- |
| 结账 | `dashboard.checkout.view` |
| 预约 | `dashboard.reservations.view` + 已开通对应 Pro 功能 |
| 外卖 | `dashboard.online_takeaway.view` + 已开通对应 Pro 功能 |

- 未启用的项不查数据库，返回 `null`。
- **结账权限已拍板（选 A：支持只看不收款）：** 现在结账页与顶栏标签只看 `dashboard.checkout.view`，但只读列表接口 `GET /api/restaurants/[slug]/checkout/requests`（注意无 `/staff/` 前缀，区别于新增的 `/api/restaurants/[slug]/staff/dashboard-badges`）却要求 `checkout.confirm_payment`。落地时将该 GET 接口改为按 `dashboard.checkout.view` 单独鉴权（**不要改动** `authorizeCheckoutConfirmPayment` 本身，收款与改账接口继续复用它）。
- **已核实的关联风险（`session_collected_payments` 读取权限）：** 结账页目前在浏览器里直接查 `session_collected_payments`（[CheckoutRequestsProvider.tsx](../../../apps/web/src/components/dashboard/CheckoutRequestsProvider.tsx)）。查迁移文件（`20260709120000_session_collected_payments_resume_ordering.sql`、`20260726120000_rls_auth_uid_initplan.sql`），该表的 SELECT RLS 策略目前只放行：
  - 门店老板（`owner_id = auth.uid()`）
  - 写死角色名的 `cashier`、`frontdesk` 在职员工
  - **其他角色（如服务员、经理、自定义角色）即使勾了 `dashboard.checkout.view`，浏览器直查也会被 RLS 挡成空数组，导致「已收金额」显示错误（变成 0）。**
  - **最佳修复方案（唯一终态）：** 把 `session_collected_payments` 的读取并入服务端 `GET .../checkout/requests`（已按 `dashboard.checkout.view` 鉴权并带 `restaurant_id` 条件），**删除浏览器直查**。这样权限只有一份真相（不依赖写死的角色名）、不用改敏感账本表的 RLS，还省掉进结账页的一次瀑布流请求，并顺手修掉现有浏览器直查失败时直接清空已收款 Map（[CheckoutRequestsProvider.tsx](../../../apps/web/src/components/dashboard/CheckoutRequestsProvider.tsx#L145-L148)）的问题。队列为空（没有 `session_id`）时直接跳过查询 `session_collected_payments`，不要发空的 `.in('session_id', [])`。改动接口返回体时要同步核对所有调用方（目前只有 `request-checkout-requests-queue.ts`），并**保留 `mergeCollectedLedgersBySession` 挪到 `reload` 成功回调里**（防止收款后旧响应盖掉本地刚写入的记录）；已收款查询失败时整个接口返回 500（前端保留上一次列表），不能降级成空数组把已收金额误显为 0。

---

## 4. 数据库

不改表结构、RLS，不新增迁移。

- 预约和外卖已有 `(restaurant_id, status, created_at)` 索引。
- `bill_splits` **没有** `restaurant_id + status` 索引，只有 `restaurant_id` 单列索引。Phase 0 用 `EXPLAIN (ANALYZE, BUFFERS)` 在数据量接近真实门店的库上确认耗时。如果确实慢，再单独提索引迁移，不混入本方案。

---

## 5. 分阶段实施

> 前提：已完成 §0 的测量，并决定拆分。

| 阶段 | 改动 | 风险 |
| --- | --- | --- |
| **Phase 0：接口** | 新增角标接口、共用的启用判断和单测；检查 `bill_splits` 计数的查询计划 | 低，不影响现有页面 |
| **Phase 1：外卖** | 新增 `DashboardQueueBadgesProvider`，先接管外卖的横幅、提示音、声音开关（含双音解锁）和订阅；外卖明细层下沉并补加载状态与 `reload` 序号；`listOnlineTakeawayOrders` 出错改为抛错返回 500 | 中，首次建立角标层 |
| **Phase 2：结账** | 顶栏结账红点改读角标层；`GET .../checkout/requests` 单独按 `dashboard.checkout.view` 鉴权（不动 `authorizeCheckoutConfirmPayment`）并并入 `session_collected_payments` 读取、删除浏览器直查；打印询问拆为全站组件（`onDone` 条件清理）；结账明细层下沉，补加载状态、提示音基线，合并进页的重复请求 | 中，涉及收款页和打印询问 |
| **Phase 3：预约** | 顶栏预约红点、横幅、提示音、声音开关和 `reservations` 订阅改由角标层负责；预约明细层下沉并保留 `reservation_tables` 订阅；做整体验收和请求数对比 | 中，明细消费者最多 |

每个阶段都要满足：

- 角标层只接管**已迁移**的项，未迁移的项仍由旧 Provider 负责，过渡期间不会两边同时响铃或订阅。
- 同一阶段内从根布局移走对应的旧 Provider，并删除旧角标读取入口（`useCheckoutRequestsPendingCount`、`useReservationsNewCount`）。前者找不到 Provider 时会静默返回 0，漏改不会报错，必须用搜索确认没有残留。
- Phase 1 要确认 `OnlineTakeawayBanner` 已改读角标层，不再调用 `useOnlineTakeaway()`，保留原有「已在 `/online-takeaway` 页面时隐藏横幅」的判断（`pathname.startsWith(targetHref)`），并同步移除 `online-takeaway/OnlineTakeawayProvider.tsx` 中原有的旧 `OnlineTakeawayBanner` 导出。`useOnlineTakeaway()` 找不到 Provider 时会返回默认值（数量为 0、列表为空），漏改会让横幅静默消失；同时把它改为找不到 Provider 就报错，与 `useReservations` 一致。
- 同步更新过时的代码注释，如 `reservations-context.ts` 中「布局内唯一读取模型」的说明，以及 `CheckoutRequestsProvider.tsx` 第 55 行「Owner dashboard has no checkout queue nav badge or Realtime sync.」的说明。
- 单独开分支，通过 `gate.sh scan`、`uat`、`check` 后再合入；出问题时回退该阶段的合并。

### 单测范围

- 接口：各项口径、门店时区跨日、无权限返回 `null`、不返回其他门店的数据。
- 到达判断：首次加载不响、一进一出仍响、待付款变为已付款不响、旧门店的请求晚到时不更新也不响、重新打开不响（包括打开后台前就已确认、浏览器没见过的预约）、切换门店重置。
- 打印询问 store：切换门店时清空并核对 `restaurantId`、`onDone` 条件清理不误清更新后的记录、`allPaid` 行在回答前保留并在 store 清空后从结账列表移除。

---

## 6. 验收清单（UAT）

**请求数对比（改造前的数据来自 §0 的测量，每阶段合入后复测；记录请求数和传输大小）**

1. 首次打开 `/menu`、`/tables`、`/orders`、`/value-analytics`、`/settings`：不再请求 3 个完整列表。
2. 从隐藏切回、只切换窗口焦点：分别记录请求数。
3. 楼面与结账页来回切换 5 次：记录新增的列表请求和页面出现数据的时间。

**提醒（两个标签页）**

4. 停在 `/menu`，另一端呼叫结账：结账红点更新（结账没有横幅）。
5. 停在 `/menu`，另一端提交新预约和新外卖：预约红点、两个横幅和提示音正常。
6. 停在预约页、外卖页时来新单：只响一次。
7. 在业务页关掉声音，留在本页和切到其他页面后来新单都不响；重新打开后恢复。
8. 处理一单的同时新来一单，数量不变也会响。
9. 重新打开已处理的预约：红点加 1，不响铃。分别测试本次会话见过的，以及打开后台之前就已确认的。
10. 昨天未处理的预约不计入红点。
11. 页面隐藏期间来新单，切回后能补上提醒。

**业务页**

12. 带着待处理请求进入结账页：不误响，不闪「暂无请求」；从楼面跳转时能定位到对应请求，且只拉一次列表；已在结账页时换到另一桌，会重新拉取。
13. 列表首次加载失败时显示重试，不显示空列表；加载完成后，后台刷新不闪加载状态，刷新失败时保留原列表；角标接口失败时红点保留原值。
14. 收完最后一笔后：打印询问、自动开票和返回楼面正常。收款后立刻离开结账页，打印询问仍在；自动开票继续完成，且只开一张。
15. 确认预约、处理外卖后，红点或横幅数量随操作结果更新，不等防抖。
16. 预约页的时间线、选桌、手动新建预约正常；外卖页的收款、暂停接单、包装费正常。

**权限与门店**

17. 受限员工：无权限的项返回 `null`，不显示红点，不报 403。
18. 只勾了 `dashboard.checkout.view`、没勾 `checkout.confirm_payment` 的员工（含非 `cashier`/`frontdesk` 角色），能看到结账标签、红点数量和只读列表，「已收金额」与老板账号一致，但不能执行收款操作。
19. 切换门店后数量重置，没有旧门店残留，也不响铃；未回答的打印询问也会随切店清空；在旧门店请求未返回时切店，结果相同。

---

## 7. 不做的事

- 不修改 `WaiterBoardProvider`，它继续留在根布局。
- 不修改 `useRestaurantStaffEntryReconcile` 的默认行为（仅可选传出触发原因 `reason`，老调用方零改动）。
- 不增加定时轮询。
- 不增加结账横幅或结账页以外的结账提示音。

---

## 8. 决定记录

**沿用之前的决定**

1. 如果决定拆分，按外卖 → 结账 → 预约的顺序分批合入。
2. 角标层使用 5 秒冷却，实际作用范围见 §2.4。

**本次修订，待确认**

0. 先测量再决定范围，不默认三块全拆（§0）。
1. 预约和外卖的提示音、声音开关、3 张表的 Realtime 订阅统一归角标层。
2. 接口对预约和外卖返回编号和创建时间，不只返回数量；用创建时间排除重新打开的旧预约。
3. 结账权限采用**选项 A（支持只看不收款）**：`GET .../checkout/requests` 改为 `dashboard.checkout.view`，收款与改账接口继续要求 `checkout.confirm_payment`。
4. 取消原 Phase 4：移除旧 Provider 并入各阶段，`WaiterBoardProvider` 不在范围内。
5. 打印询问拆为独立的全站组件，不随结账页下沉。
6. 进结账页时，首次加载与 `focusKey` 刷新共用一次请求。
7. **已核实并拍板终态：** `session_collected_payments` 浏览器直查的 RLS 只放行老板和 `cashier`、`frontdesk` 角色，其他只勾了 `dashboard.checkout.view` 的角色会读不到已收款记录。不再保留「另开任务」或双方案，在 Phase 2 直接把读取并入服务端 `GET .../checkout/requests` 并删除浏览器直查。
