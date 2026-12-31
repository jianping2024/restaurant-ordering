# 后台布局层 3 个 Provider 拆分方案

> 状态：已按代码评审修订，**待复审，未开工**。先测量，再决定做到哪一步（见 §0）  
> 目标：把 `apps/web/src/app/dashboard/r/[slug]/layout.tsx` 中全站挂载的 3 个 Provider 拆为**全站角标层**和**业务页明细层**，非业务页不再拉取完整列表，同时不丢失现有的红点、横幅和提示音。

---

## 0. 建议：先测量，再决定做到哪一步

**判断：有必要，但不紧急，目前没有数据证明值得三块全拆。**

- **收益比最初估计的小。** 站内切换页面不会重新拉取，完整列表只在首次进入、切回窗口和 Realtime 事件时拉取（§1.2）。
- **有代价。** 下沉后每次进入业务页都要重新拉列表，结账页往返最频繁，影响最大（§1.3）。
- **风险不低。** 预约和结账牵涉提示音、红点同步、进页加载和收款后的打印询问。

因此先只做测量，不改产品代码。按 §6「请求数对比」测当前版本，并记录 3 个列表接口各自的耗时、传输大小，以及营业时段由 Realtime 触发的次数。然后三选一：

| 测量结果 | 做法 |
| --- | --- |
| 三个接口的耗时和流量都不大 | **不拆**，本方案搁置 |
| 主要是外卖接口偏大 | **先缩小外卖列表的查询字段**，把 `select *` 改为只取页面用到的字段；不需要角标层，改动最小。做完再测，仍不够才进入 Phase 0 和 Phase 1 |
| 多个接口都明显拖慢首屏或切回窗口 | 按 Phase 0 → Phase 3 实施，每阶段合入后复测，收益不足就停 |

「只拆外卖」也要先建接口和角标层（Phase 0 + Phase 1），工作量不小，不应当作缩小字段的同级替代。缩小字段前，要逐个确认外卖页实际用到哪些字段，本方案尚未核对。

「不大」和「明显」的具体界线，拿到数据后由负责人确定。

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
- 对应表的 Realtime 事件（防抖 1.2 秒）。

### 1.3 代价

明细层下沉后，每次进入业务页都要重新拉一次列表。频繁往返结账页的收银员，这一页的请求会**变多**。因此改造前后都要实测对比（见 §6），不能只看非业务页的收益。

---

## 2. 终态架构

```mermaid
flowchart TD
  Layout["dashboard/r/[slug]/layout.tsx"] --> Badges["DashboardQueueBadgesProvider（全站）"]
  Badges -->|"GET .../staff/dashboard-badges"| BadgeAPI["角标接口：数量 + 待处理编号"]
  RT["Realtime：bill_splits / reservations / online_takeaway_orders"] --> Badges
  Badges --> TopBar["DashboardTopBar 红点"]
  Badges --> Banners["预约横幅 / 外卖横幅"]
  Badges --> Sound["预约 / 外卖提示音 + 声音开关"]
  Badges -->|"变更信号"| Detail["业务页明细层"]
  Detail -->|"员工操作成功后刷新角标"| Badges
  Detail --> C["/checkout：CheckoutRequestsProvider"]
  Detail --> R["/reservations：ReservationsProvider"]
  Detail --> T["/online-takeaway：OnlineTakeawayProvider"]
```

### 2.1 职责划分

| 职责 | 唯一归属 |
| --- | --- |
| 红点数量、横幅、横幅高亮 | 全站角标层 |
| 预约 / 外卖的新到达判断、响铃、声音开关、浏览器声音解锁 | 全站角标层 |
| 3 张表的 Realtime 订阅 | 全站角标层 |
| 列表、筛选、详情、增删改 | 业务页明细层 |
| 结账提示音、收款后的打印询问 | 结账页明细层 |

迁移后，明细 Provider 中与角标层重复的代码（到达判断、响铃、声音状态、自己的 Realtime 订阅）必须删除，不能两边都留。

### 2.2 角标接口

新增 `GET /api/restaurants/[slug]/staff/dashboard-badges`：

```ts
{
  checkoutPendingCount: number | null;        // null = 无权限
  reservationNewIds: string[] | null;         // null = 无权限或未开通 Pro
  onlineTakeawayPendingIds: string[] | null;  // null = 无权限或未开通 Pro
}
```

预约和外卖返回编号而不是数量，因为只看数量判断不了「有没有新单」：

- 处理一单的同时新来一单，数量不变，会漏响；
- 店员把已处理的预约「重新打开」，数量加 1，会误响。

口径必须与现有列表一致：

| 字段 | 条件 |
| --- | --- |
| `checkoutPendingCount` | 直接复用 `countCheckoutRequestsQueue`（`status = 'requested'` 且 `session_id` 非空），不另写 |
| `reservationNewIds` | `status = 'new'` 且 `reservation_date >=` **门店时区的今天**；不加日期条件，过期未处理的预约会让红点一直亮 |
| `onlineTakeawayPendingIds` | `status` 为 `pending_payment` 或 `paid`，与 `isOnlineTakeawayOrderPending` 共用同一份状态定义 |

- 预约和外卖只查 `id`，不取其它字段；3 个查询并发。
- 任一查询失败时接口返回 500，前端**保留上一次的值**，不能把失败当成 0。

### 2.3 角标层行为

- **数量：** 预约和外卖取编号列表长度，不另存一份数字。
- **新到达：** 前端累计「本次会话见过的编号」。首次加载只建立基线，不响；之后出现没见过的编号，才触发高亮和响铃。编号从待处理列表消失后**不从累计集合中移除**，所以重新打开旧预约不会响。
- **Realtime：** 收到变更后刷新一次角标，并通知对应业务页的明细层重新拉列表。每张表全站只有一个订阅，不会重复订阅或频道重名。
- **员工操作后：** 确认预约、处理外卖、收款等操作成功后，明细层主动刷新角标，不等 1.2 秒防抖。
- **请求乱序：** 沿用现有的请求序号做法，只采用最后一次请求的结果。
- **切换门店：** 按 `restaurantId` 重置数量、累计编号和基线，新门店的首次加载不响铃。

### 2.4 切回窗口的 5 秒冷却

角标层因获得焦点或恢复可见而触发的刷新，若 5 秒内已成功拉过则跳过。首次加载、Realtime 和员工操作后的刷新不受限制。

作用范围要说清楚：它主要减少窗口一直可见时来回切换焦点产生的请求。页面从隐藏恢复时，Realtime 重新订阅后仍会补拉一次，这次补拉用来找回隐藏期间的变更，**必须保留**。

### 2.5 明细层下沉

- 3 个明细 Provider 分别挂到 `/checkout`、`/reservations`、`/online-takeaway` 的路由 `layout.tsx`，启用条件和操作权限（如外卖的 `canManage`、`canToggleOnline`）保持现状。
- `CheckoutRequestsProvider` 和 `OnlineTakeawayProvider` 要给页面提供 `loading / ready / failed` 状态，做法与 `ReservationsProvider` 现有的 `status` 一致：
  - 加载中显示加载状态，失败显示重试，`ready` 后才能显示「暂无请求」；
  - 外卖设置（如包装费）在 `ready` 前不显示默认值。
- 结账页的提示音以**首次 `ready` 时的条数为基线**，之后增加才响。否则每次带着待处理请求进入结账页，条数从 0 变成 N，都会误响。
- `CheckoutPrintAskController` 随结账 Provider 下沉，未回答的打印询问继续由 `checkout-print-ask-store` 保留。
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
- **行为变化：** 现在布局按 `dashboard.checkout.view` 启用结账队列，但队列接口要求 `checkout.confirm_payment`。只有查看权限的员工因此请求失败，看不到红点。改造后他们会看到**数量**；结账列表接口的权限不变。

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
| **Phase 1：外卖** | 新增 `DashboardQueueBadgesProvider`，先接管外卖的横幅、提示音、声音开关和订阅；外卖明细层下沉并补加载状态 | 中，首次建立角标层 |
| **Phase 2：结账** | 顶栏结账红点改读角标层；结账明细层下沉，补加载状态和提示音基线 | 中，涉及收款页和打印询问 |
| **Phase 3：预约** | 顶栏预约红点、横幅、提示音、声音开关和订阅改由角标层负责；预约明细层下沉；做整体验收和请求数对比 | 中，明细消费者最多 |

每个阶段都要满足：

- 角标层只接管**已迁移**的项，未迁移的项仍由旧 Provider 负责，过渡期间不会两边同时响铃或订阅。
- 同一阶段内从根布局移走对应的旧 Provider，并删除旧角标读取入口（`useCheckoutRequestsPendingCount`、`useReservationsNewCount`）。前者找不到 Provider 时会静默返回 0，漏改不会报错，必须用搜索确认没有残留。
- 同步更新过时的代码注释，如 `reservations-context.ts` 中「布局内唯一读取模型」的说明。
- 单独开分支，通过 `gate.sh scan`、`uat`、`check` 后再合入；出问题时回退该阶段的合并。

### 单测范围

- 接口：各项口径、门店时区跨日、无权限返回 `null`、不返回其他门店的数据。
- 到达判断：首次加载不响、一进一出仍响、重新打开不响、切换门店重置。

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
9. 重新打开已处理的预约：红点加 1，不响铃。
10. 昨天未处理的预约不计入红点。
11. 页面隐藏期间来新单，切回后能补上提醒。

**业务页**

12. 带着待处理请求进入结账页：不误响，不闪「暂无请求」；从楼面跳转时能定位到对应请求。
13. 列表加载失败时显示重试，不显示空列表；角标接口失败时红点保留原值。
14. 收完最后一笔后：打印询问、自动开票和返回楼面正常。
15. 确认预约、处理外卖后，红点或横幅数量随操作结果更新，不等防抖。
16. 预约页的时间线、选桌、手动新建预约正常；外卖页的收款、暂停接单、包装费正常。

**权限与门店**

17. 受限员工：无权限的项返回 `null`，不显示红点，不报 403。
18. 只有 `dashboard.checkout.view` 的员工能看到结账数量，但列表接口仍拒绝访问。
19. 切换门店后数量重置，没有旧门店残留，也不响铃。

---

## 7. 不做的事

- 不修改 `WaiterBoardProvider`，它继续留在根布局。
- 不修改 `useRestaurantStaffEntryReconcile` 的全局行为。
- 不增加定时轮询。
- 不把 `session_collected_payments` 并入 `checkout/requests`；等 3 个阶段稳定后单独评估。
- 不增加结账横幅或结账页以外的结账提示音。

---

## 8. 决定记录

**沿用之前的决定**

1. 如果决定拆分，按外卖 → 结账 → 预约的顺序分批合入。
2. 角标层使用 5 秒冷却，实际作用范围见 §2.4。
3. `session_collected_payments` 的合并另开任务。

**本次修订，待确认**

0. 先测量再决定范围，不默认三块全拆（§0）。
1. 预约和外卖的提示音、声音开关、3 张表的 Realtime 订阅统一归角标层。
2. 接口对预约和外卖返回编号列表，不只返回数量。
3. 只有结账查看权限的员工也能看到结账红点数量。
4. 取消原 Phase 4：移除旧 Provider 并入各阶段，`WaiterBoardProvider` 不在范围内。
