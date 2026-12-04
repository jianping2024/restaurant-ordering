# 功能地图

> **状态**：阶段 2 已填充（2026-06-30）  
> **读者**：产品、开发、AI 代理

## 用途

按模块列出「已有功能 / 业务边界 / 当前不做 / 代码位置」。是防止 AI 乱加功能的核心索引。

每个模块结构：**已有功能** · **业务边界** · **当前不做** · **相关代码位置**

---

## 1. 桌位管理

### 已有功能

- 桌位 CRUD：`display_name`（1–16 字）、排序
- 桌位分组：命名分组、组成员、备注；分组列表与组内桌位均拖拽手柄（@hello-pangea/dnd）调整顺序，松手一次提交 `ordered_ids` / `reorder_members`
- 桌位看板：空闲 / 用餐 / 待结账等状态展示
- **同行组（看板标记）**：看板楼面 lane + 同行组入口同一条（窄屏竖排满宽按钮，`sm+` 横滑 chip；选中 brand-ink）；同行组入口紧跟最后一桌组；点「同行组」进整页列表（顶区「创建」）；点组项进入该组面板；新建同行组 `sort_order` 追加（ASC，菜单顺序）；创建后进该同行组并焦点落在组名（默认名 `{login_name}-together-{N}`，店主无登录名用 `owner`；失焦提交；同店组名唯一、大小写不敏感）；仅开台用餐中桌可加入（空闲/待结账过滤；无可选桌时提示先开台）；**同一同行组只能同一种自助餐套餐**（与并台同口径：套餐 id 不同或一桌无套餐则不可加入；加人勾选后不同套餐灰显；服务端 `buffet_mismatch`）；进组后只在该组显示；**组内仅剩最后一桌时可呼叫结账**（成员数 > 1 时账单页提示先并桌，服务端 `party_merge_required`）；结账后仍留在组内、不进待结账置顶；关台/移出后自动退出同行组；若组内已无成员则自动解散该组（新建空组仍允许，不定时扫空组）；**组内桌详情禁用转台/并台**（仅 UI）；**组外并台目标列表排除组内桌**；**组头「一键合并」**：仅合并组内用餐中桌到展示序第一张用餐中桌，确认弹窗放大目标桌号；成功后来源桌移出组，待结账等未参与桌保留；用餐中不足两桌时提示不需要合并
- 软删除桌位（`deleted_at`），不硬删历史订单
- HTML `window.print()` 桌位二维码/列表兜底打印

### 业务边界

- 桌位身份 = `table_id`（UUID）；展示名 = `display_name`
- 纸面与小票**禁止**暴露 `table_id`
- 一桌同时最多一个活跃会话（`uniq_active_table_session`）
- 看板状态由活跃 `table_sessions` + 订单/结账请求推导，非独立「桌位状态列」

### 当前不做

- 桌位平面图拖拽布局
- 预定 / 候位排队
- 按区域计费
- 同行组与打印业务联动（结账仍按会话独立；**组内多桌须先并桌/只剩一桌才可呼叫结账**；转台/并台：组内详情 UI 禁转/并、并台目标排除组内桌；组头一键合并走既有 `tables/action` merge，不在 action API 拒组内来源）

### 相关代码位置

| 类型 | 路径 |
|------|------|
| 页面 | `apps/web/src/app/dashboard/tables/page.tsx` |
| UI | `apps/web/src/components/dashboard/TablesManager.tsx` |
| 分组 UI | `apps/web/src/components/dashboard/TableGroupsManager.tsx` |
| 同行组 UI | `apps/web/src/components/waiter/WaiterBoardPartySections.tsx`、`WaiterBoardPartyListPage.tsx` |
| Lib | `apps/web/src/lib/restaurant-tables.ts`、`restaurant-table-groups.ts`、`table-party-groups.ts`、`table-party-one-click-merge.ts` |
| API | `apps/web/src/app/api/dashboard/tables/route.ts`、`table-groups/route.ts`、`.../staff/waiter/table-parties/route.ts` |

---

## 2. 开台流程

### 已有功能

- 自助餐开台：服务员录入成人/儿童数，写入 `buffet_base` 订单行
- 改人数：仅更新自助餐行金额，不动已有 menu 行与厨房状态
- 无变化 no-op：成人/儿童分项比较（非总人数），未变则不写库
- 非自助餐场景：服务员操作可创建 `open` 会话（`openTableSessionIfAbsent`）
- 开台优先：无 active `buffet_base` 时顾客与服务员均不可加菜

### 业务边界

- 开台是会话 `status=open` + 存在有效自助餐基准行的组合条件（见 `guestOrderingEnabled`）
- 计价依赖 `resolve_buffet_prices` RPC 与日历规则（工作日/周末/节假日）
- 乐观 UI 更新后与服务端 `fetchWaiterTableDetail` 对齐

### 当前不做

- 顾客自助开台（无服务员）
- 非自助餐餐厅的独立「开台费」SKU（无 buffet 配置时逻辑不同）
- 开台时预选菜品

### 相关代码位置

| 类型 | 路径 |
|------|------|
| API | `apps/web/src/app/api/restaurants/[slug]/staff/waiter/buffet/route.ts` |
| Lib | `apps/web/src/lib/buffet-open-table.ts`、`buffet-order.ts`、`table-session-open.ts` |
| 门禁 | `apps/web/src/lib/guest-table-ordering.ts` |
| UI | 服务员桌台详情内自助餐面板（`WaiterTableDetail.tsx` / Layout） |
| 设置 | `apps/web/src/app/dashboard/settings/buffet`、`BuffetSettingsManager.tsx`（价目运营；`buffet_service_mode` 仅 Ops 开店/详情可写，店内不展示） |

---

## 3. 点餐流程

### 已有功能

- 顾客扫码菜单：`/{slug}/menu`，三语切换、分类浏览、购物车
- 服务员协助点餐：从看板带 `from=waiter` 跳转菜单，回桌台路径编码在 URL
- 加菜入队：`POST .../orders/append`，合并同会话订单项
- 地理围栏：可配置 `order_radius_meters`（未设默认 500 米）；店主取锚点与顾客下单共用 `getBrowserPositionForGeoFence`（先预查权限，被拒即停；顾客优先粗定位命中围栏秒放行，超距/失败再高精度复核）。开启后菜单浏览不拦截，仅堂食顾客提交下单或寿司送厨时校验（外带桌与员工代点不拦；已授权则进页后台静默预热），失败或超距弹出交互式引导弹窗（支持手势重试、分端开启步骤、切回页面自动复检；超距主文案「请到店后再点餐」）；点餐/账单页 SW 走 `networkFirst` 确保配置即时生效；下单与寿司送厨仍服务端校验
- 点餐门禁：会话 `open` + 已开台；整桌/均摊 `billing` 时禁止加菜；按菜仅本机已呼叫未付票时锁本机加菜
- 店面信息带（客人页）：封面/Logo/营业时间（Lisbon）/简介；空封面用静态默认图；设置在餐厅资料
- 同桌飘窗：经典 = 他人加菜；寿司 = 免费轮次同行 + 收费加菜；本机 baseline 后才飘，约 10s 淡出
- 外观胶囊：语言+主题同一组；提交成功用底栏 ✓ / 购物袋 pop（菜单页无成功 toast）
- Demo 菜单：`/demo/menu` 无后端

### 业务边界

- 仅 `available=true` 的菜品可加菜
- 价格以服务端 `resolve-append-cart-items` 为准，不信任客户端价格
- 新单默认进入 `pending`，订单级状态由 items 推导
- 加菜成功后自动触发出品联入队（`station-ticket-enqueue`）
- 客人 Realtime / 读模型 sole `createGuestClient`（anon），不用员工 cookie 客户端

### 寿司同桌轮次（`buffet_service_mode = sushi`，**已实现**）

- 契约：[`sushi-round-ordering.zh.md`](./sushi-round-ordering.zh.md)
- 免费菜（`price=0`）：同桌 round 合单 → 发起送厨 → 冷却期间仍可点进下一篮、冷却后才能再送厨；功能设置可配轮次上限、冷却秒数
- 收费菜：不进 round，即时 append
- 同 URL；`SushiMenuPage` vs `ClassicMenuPage` 服务端分支
- Realtime：`table_order_round_*` postgres_changes；**禁止**顾客端 interval 轮询

### 当前不做

- 顾客账号登录 / 历史订单
- 套餐组合定价（除自助餐人头外）
- 桌边支付
- 无开台时跳过自助餐规则的纯点餐模式（当前代码强制 buffet_base）
- 寿司轮次：否决原因、顾客可见否决者、共享收费菜轮次、新 QR（见契约 §15）

### 相关代码位置

| 类型 | 路径 |
|------|------|
| 页面 | `apps/web/src/app/[slug]/menu/page.tsx`、`demo/menu/page.tsx` |
| UI | `apps/web/src/components/menu/MenuPage.tsx`、`CartDrawer.tsx`、`CustomerStorefrontBand`、`CustomerMenuPeerFloats`；轮次 `components/menu/sushi/*` |
| API | `apps/web/src/app/api/restaurants/[slug]/orders/append/route.ts`；轮次 `.../table-order-round/**` |
| Lib | `apps/web/src/lib/resolve-append-cart-items.ts`、`customer-menu-order-gate.ts`、`customer-geo-order.ts`、`restaurant-storefront-*` |
| 顾客会话 | `apps/web/src/app/api/restaurants/[slug]/customer/session/route.ts` |

---

## 4. 菜品管理

### 已有功能

- 分类树：多语言名称、排序、打印档口绑定、`item_code`
- 分类同级排序：同一父分类下拖拽手柄（@hello-pangea/dnd，桌面+触控）调整顺序，松手一次提交 `parent_id` + `ordered_ids`；不能拖到其他分类下
- 菜品 CRUD：中葡英名称与描述、价格、VAT、emoji、图片上传
- **推荐菜**：`menu_recommended_items` 策展列表（最多 12 道、可排序）；权限与添加菜品相同（`dashboard.menu.view`）；空列表则顾客菜单不出现「推荐」
- 打印档口管理：kitchen / beverage / standard 布局；档口列表拖拽手柄调整顺序，松手一次提交 `ordered_ids`
- 菜品排序：同一分类内拖拽手柄（@hello-pangea/dnd，桌面+触控）调整顺序，松手一次提交 `ordered_ids`
- 备注预设（`note_preset_group_ids` → 本店 `menu_note_preset_groups.id`；菜单管理「预选备注」Tab 维护分组/条目；菜品只勾大类；顾客每组最多选一条）
- 菜品含有过敏源（`allergen_codes`，EU 14 类；空=未标注，≠无过敏源）
- 菜品是否素食（`is_vegetarian`）与中文描述（`description_zh`）
- 菜品风味提示（`flavor_codes` + 功能开关 `menu_flavor_hints_enabled` **默认关**；开后列表名下 / 详情图左下文字金软 chip；不辣不提示；不进打印）。权威：[`menu-flavor-hints.zh.md`](./menu-flavor-hints.zh.md)
- 寿司点餐：功能设置可分别开启素食亮灯筛选 / 过敏源避开筛选（默认关；仅寿司页）
- 顾客详情：备注预选 + 自由文本（与购物车同一 `CustomerCartItemNoteFields`）

### 业务边界

- 店主（后台管理员）与 frontdesk 可通过 `/dashboard/menu` 管理；后台管理员顶栏默认含「菜单管理」
- 角色权限勾选为产品页面树（`ROLE_PERMISSION_PAGE_TREE`）：设置子页（含后厨大屏）挂在「餐厅设置」下，与设置 Tab 同文案同源；**出品档口**为菜单管理子集 key `dashboard.menu.print_stations.manage`（文案读 `menuManager.tabStations`），分类/菜品绑定档口仍只需 `dashboard.menu.view`
- `/dashboard/settings/menu` 已重定向到 settings 主页；**菜单管理主入口是 `/dashboard/menu`**
- 分类与菜品变更即时影响顾客菜单（无草稿发布流）
- 推荐不是真实分类、也不是 `menu_items` 布尔；顾客目录只带有序 `recommendedItemIds`；有上架推荐时右列经 `catalogLeading` 挂一条横滑海报轨（在 sticky 二级 chip **之上**）（`CustomerRecommendedRail`：锁死 4:3 图槽 + 两行目录名槽 + 价齐底，点卡进详情，无角上 `+`、不吸顶、无「换一批」；金底上下同一 `py-*`，卡止于价格），左侧类目栏不插入虚拟「推荐」；下架推荐菜不出现在该轨
- 后台挑推荐 / 已选排序行与菜品 Tab 列表共用 `MenuItemListThumb`；不要再画一套 40×40 图或顾客点餐卡
- 推荐弹窗是勾选 + 分类 chip + 一次 `POST menu_item_ids`；已推荐行可见且勾选禁用；不要点一行即关窗，也不要并行 `menu_item_id` 单条写入

### 当前不做

- 菜单版本 / 定时上下架（除 `available` 开关外）
- 多规格 SKU（大小杯、辣度加价等）
- 配方 / BOM
- 批量 Excel 导入
- classic 点餐页饮食筛选（筛选暂绑寿司 + 功能开关）
- 纯素（vegan）独立字段

### 相关代码位置

| 类型 | 路径 |
|------|------|
| 页面 | `apps/web/src/app/dashboard/menu/page.tsx` |
| UI | `apps/web/src/components/dashboard/MenuManager.tsx`、`RecommendedMenuItemsManager.tsx`、`MenuItemListThumb.tsx`、`CustomerRecommendedRail.tsx` |
| Lib | `apps/web/src/lib/dashboard-menu-server.ts`、`dashboard-menu-client.ts`、`menu-admin.ts`、`print-station-admin.ts`、`menu-recommended.ts` |
| API | `apps/web/src/app/api/dashboard/menu/items/route.ts`、`categories/route.ts`、`print-stations/route.ts`、`recommended/route.ts` |

---

## 5. 今日菜单（上下架）

### 已有功能

- 菜品 `available` 布尔字段：一键上架/下架（「今日不在菜单」）
- 下架菜品在管理页显示 badge；加菜 API 返回 `menu_item_unavailable`
- 无独立「日结菜单」表或按日快照

### 业务边界

- **「今日菜单」= 当前 `menu_items.available` 状态**，不是按自然日自动重置的菜单计划
- 下架不删除菜品数据，可随时重新上架
- 自助餐规则与日历覆盖影响的是**人头价格**，不是单品上下架

### 当前不做

- 按日期预设明日菜单
- 沽清数量（卖完自动下架）
- 时段菜单（午餐/晚餐不同列表）

### 相关代码位置

| 类型 | 路径 |
|------|------|
| UI 切换 | `apps/web/src/components/dashboard/MenuManager.tsx`（`toggleAvailableTitle`） |
| 加菜校验 | `apps/web/src/lib/resolve-append-cart-items.ts` |
| Schema | `menu_items.available`（见 `docs/ai-schema.md`） |

---

## 6. 订单管理

### 已有功能

- Dashboard 订单历史：按日期范围、桌位筛选
- 订单列表展示：菜品 chip、数量、客人标签、金额
- 首页概览：今日营业额展示为「已收 + 未收」——已收 = Lisbon 日 qualifying 关台营业额；未收 = 当前 open|billing 尚欠合计（`diningUncollectedAmount` / `liveSessionUncollectedAmount`）；同卡旁为今日桌数（含今日用餐人数大人/小孩）、当前用餐桌数（含当前用餐人数大人/小孩）；区间营业额为额外一块（Lisbon 起止日、含首尾最多 31 天），不替代今日营业额
- 厨房/服务员看板：活跃订单实时刷新（Realtime）
- 订单数据存于 `orders.items` JSONB，含行级 `item_status`
- **转出台 / 并出台** 立刻出现在来源桌订单历史：并台复用 `closed_reason=merged` 关台会话；转台由 `table_session_events(transfer)` 投影为 `transferred_source` 行（不插假关台会话）；UI 统一为操作来源关台（`isOperationalSourceCloseKind`）

### 业务边界

- 历史页为**只读查看**，不在此修改订单状态
- 订单归属 `session_id` + `table_id` + `display_name` 快照
- 订单级 `status` 由 items 聚合（`deriveOrderStatusFromItems`）
- 合并/转台后订单挂到目标会话与桌位；来源桌历史只做加法，保留目标桌正餐历史不变

### 当前不做

- 订单导出 CSV / 会计对接
- 跨餐厅订单搜索
- 厨房历史单归档查询（看板侧重活跃单）

### 相关代码位置

| 类型 | 路径 |
|------|------|
| 页面 | `apps/web/src/app/dashboard/orders/page.tsx`、`dashboard/page.tsx` |
| UI | `apps/web/src/components/dashboard/OrdersHistoryManager.tsx`、`DashboardPageClient.tsx` |
| Lib | `apps/web/src/lib/staff-board.ts`、`order-list-display.ts`、`dashboard-overview.ts` |
| 状态 | `apps/web/src/lib/order-status.ts` |
| 类型 | `apps/web/src/types/index.ts`（`Order`、`OrderItem`） |

---

## 7. 退菜 / 修改数量

### 已有功能

- 后厨大屏：**不可退菜**（只备餐 / 已出餐 / 上桌；见 [`station-kitchen-screens.zh.md`](./station-kitchen-screens.zh.md)）
- 楼面（前台 / 收银员）：`/dashboard/waiter` 桌台详情减数量（`decrement-item`），`pending`/`cooking` 可减；点减号直接生效，无弹框
- 服务员（同一 `/dashboard/waiter`，角色禁止）：**不可**菜单减数量（API `403 menu_decrement_not_allowed`）
- 减到 0 等价退菜，写 `void_reason`（reason 默认 `qty_adjustment`），写 `ITEM_QTY_DECREMENTED` 操作记录，不进异常队列

### 业务边界

- 退菜 / 减量后重算订单 status；全 void 时订单特殊处理
- 厨房 Demo 本地态不写库退菜

### 当前不做

- 顾客自助退菜
- 退菜自动退款（无支付网关）
- 退菜后自动重打厨房联（P2）
- 后厨 void 入口（已移除）

### 相关代码位置

| 类型 | 路径 |
|------|------|
| Lib | `apps/web/src/lib/order-item-void/*`、`apps/web/src/lib/order-item-decrement/decrement-policy.ts` |
| API | `apps/web/src/app/api/restaurants/[slug]/staff/waiter/orders/[orderId]/decrement-item/route.ts` |
| UI | `WaiterTableDetail.tsx` + `WaiterOrderQtyMinus.tsx`（楼面减号；后厨无 void） |

---

## 8. 结账流程

### 已有功能

- 顾客呼叫结账：整桌/均摊 → 会话 `billing`；按菜 → 只锁本机票，桌不进 `billing`（见 [`../guest-individual-checkout.zh.md`](../guest-individual-checkout.zh.md) §15）
- 呼叫结账：不因开台人数为 0 拦截；结账台进详情时若**堂食**会话有自助餐套餐且人数为 0 则软确认（**外卖**会话开台人数固定为 0，不弹）。账单页同行组并桌门禁仍在；账单页靠进页/回前台拉权威单（顾客端无 orders Realtime）
- 员工楼面：`quick_table_close` 关 →「呼叫结账」进结账台；开 →「关台结账」settled 关台（与打印发票互斥）；顾客手机呼叫不受该开关影响
- 结账台：仅列表+详情壳；三 tab（整桌/按菜/均摊）；队列空完回楼面
- 按人确认收款：`confirm-payment`（可带 `client_request_id` 幂等），写入 `session_collected_payments`
- 折扣：折后金额 + 原因，有收款后不可再改
- 恢复点单：整桌/均摊会话脚可用；**按菜会话脚不放「恢复点单」**（份额区票级按钮文案仍是「恢复点单」，API 为解锁票）
- 关台：收讫自动关、关台结账（开关）、或强制未付关台（原因 + 异常记录）
- 收银员角色仅见结账页

### 业务边界

- 结账以 **bill_split + 收款台账** 为准，不是直接改 `orders.total`
- 多人分账须逐人收款；摘要「待收」= 折后应收 − 已收合计
- 确认收款与并发安全见专项文档（RPC / 竞态防护）
- `bill_receipt_print` 功能关时跳过自动账单 print_jobs，手动打印不受影响
- 员工「接管结账」标记 `staff_checkout_requested_at`：票都付清但池未分完时队列仍保留

### 当前不做

- 银行卡 / MB Way 等在线支付
- 自动小费 / 服务费行
- 手填金额分单（`custom` 已删除）
- 跨会话合并结账

### 相关代码位置

| 类型 | 路径 |
|------|------|
| 页面 | `apps/web/src/app/dashboard/checkout/page.tsx` |
| UI | `apps/web/src/components/dashboard/CheckoutRequestsManager.tsx`、`checkout/*` |
| API | `apps/web/src/app/api/restaurants/[slug]/checkout/*` |
| Lib | `apps/web/src/lib/checkout-confirm-payment.ts`、`checkout-settlement.ts`、`checkout-session-payments.ts`、`table-checkout-pending.ts` |
| 关台 | `apps/web/src/components/dashboard/CloseTableSessionAction.tsx`、`lib/table-session/close-table-session.*` |

---

## 9. 打印流程

### 已有功能

- 出品联：加菜后 `station_ticket` 自动入队
- 开台小票（可选）：冷开台成功入队 `receipt_variant=open_table`（`open_table_receipt_print`）；改人数不重打
- 账单类：`order_receipt`、`pre_bill` 入队（受 `bill_receipt_print` 门控）
- 打印代理：配对码、claim JWT、轮询 `pending-jobs`、TCP/WinSpool 打印
- Dashboard：打印助手、设备列表、吊销、档口映射、重试失败任务
- 打印发票：`runStaffPrintFiscalInvoice`（auto_issue，**不关台**）；确认收款后询问打印账单/发票
- 无代理时：`TablesManager` HTML 打印兜底

### 业务边界

- 打印成功**不驱动**订单状态变更
- `print_jobs` 租户隔离；代理 JWT 绑定 `restaurant_id` + device
- 纸面语言读 `restaurants.print_locale`（默认 `pt`）
- 任务状态：pending → processing → done | failed

### 当前不做

- Mac 代理
- 58mm 模板
- 按单档选择性重打 UI（P2）
- 打印队列离线缓存（代理需能访问云 API）

### 相关代码位置

| 类型 | 路径 |
|------|------|
| Web API | `apps/web/src/app/api/print-agent/*`、`order-receipt/print/route.ts`、`station-tickets/auto/route.ts` |
| Lib | `apps/web/src/lib/order-receipt-enqueue.ts`、`station-ticket-enqueue.ts`、`print-agent-*` |
| UI | `PrintAgentPairingPanel`、`PrintAgentDevicesPanel`、`PrintStationsManager`、`ReceiptBillPrinterPanel` |
| 代理 | **farvoo-fatura** Fiscal Agent（本仓仅入队 / claim API） |
| 共享 | `packages/shared/src/print-agent-*.ts` |

---

## 10. 分单流程

### 已有功能

- 顾客账单页 `/{slug}/bill`：查看会话消费
- 三种模式（按钮顺序）：`whole_table`（整桌，默认）、`by_item`（按菜；手机一人认菜）、`even`（均摊）；已移除 `custom`（手填金额）
- 按菜分单：手机 `GuestClaimPanel` 填一次名 + 1|½|⅓|¼|⅕ 认领；职员台 `StaffByItemSplitWorkbench` 串行人轨+池（无「+添加人员」）
- 客人可见分单词表（短标签 + 何时用 + 进店第 3 步）以 `guest-split-mode-messages` 为唯一来源；进店预览与账单模式区共用，不另写一套
- 均摊 draft 人数下限/默认 1（`splitDraftPersonCount`）；自助餐份数分配
- 分单确认 → `bill_splits` 持久化 → 可发起结账请求
- 结账台展示分单结果与逐人应收
- 未提交分单草稿本机缓存（`localStorage`，三种模式），避免手机刷新丢失
- 客人账单底栏 sole `GuestBillBottomDock`：编辑态呼叫+返回；待结账/已结清只「返回点单」（无客人「恢复点单」/「刷新页面」）

### 业务边界

- 分单数据在 `bill_splits.persons` / `result` JSONB
- 按菜分单金额算法以 `bill-split-by-item.ts` 为唯一真相
- 整桌/均摊 `billing` 后菜单禁止加菜；恢复点单走会话 resume。按菜不靠会话 `billing` 锁桌；加菜门禁用本机占用票
- 纸面展示桌名用 `display_name`

### 当前不做

- 分单中途切换模式（已确认分单后的迁移规则需专项定义）
- 电子发票按分单人开具
- 与外部 POS 同步分单

### 相关代码位置

| 类型 | 路径 |
|------|------|
| 页面 | `apps/web/src/app/[slug]/bill/page.tsx` |
| UI | `apps/web/src/components/menu/BillPage.tsx`、`GuestClaimPanel.tsx`、`GuestClaimDishCard.tsx` |
| Lib | `apps/web/src/lib/bill-split-by-item.ts`、`bill-split-draft.ts`、`bill-split-local-draft.ts`、`bill-split-validate.ts`、`use-by-item-split-state.ts` |
| API | `apps/web/src/app/api/restaurants/[slug]/customer/bill/route.ts` |

---

## 11. 经营分析

### 已有功能

- 增值分析页 `/dashboard/value-analytics`（需 `dashboard.value_analytics.view`：餐厅 `owner_id` 与店主员工预设默认有）
- 按日（近 30 天）/ 按周 / 按月 / 按季：营业额与客流趋势（日经营表 + 当日现算；懒轧账仅回看近 7 天有关台日）
- 口径：qualifying 关台 `table_sessions`，归属日按 Lisbon `opened_at`（开桌日）；无营业日不写日表

### 业务边界

- 只读；不改变营业数据
- 营业额优先 `bill_splits` 实收，无 paid split 时回退 orders 合计
- 排除 voided 行；自助餐基准行特殊处理（`isBuffetBaseItem`）
- API 不接受客户端 `restaurant_id`，服务端从 owner 会话解析

### 当前不做

- 实时大屏 / TV 模式
- 导出 PDF 报表
- 员工绩效 / 服务员提成
- 快照表或预聚合 cron（V1 纯查询聚合）

### 相关代码位置

| 类型 | 路径 |
|------|------|
| 页面 | `apps/web/src/app/dashboard/value-analytics/page.tsx` |
| UI | `apps/web/src/components/dashboard/ValueAnalyticsPageClient.tsx` |
| API | `apps/web/src/app/api/analytics/value-overview/route.ts` |
| Lib | `apps/web/src/lib/analytics/*` |

---

## 12. 设置管理

### 已有功能

- 餐厅资料：名称、地址、电话、Logo、国家码、点餐地理半径
- 员工账号：kitchen / waiter / cashier / frontdesk / owner 等 CRUD、禁用、重置密码；持 `settings.staff.manage` 时列表为全店员工（与 staff API 同 admin 读路径，不依赖员工 RLS 自看）；新建/改角色下拉经 `GET /api/dashboard/roles`，持 `settings.staff.manage` 或 `settings.roles.manage` 可读（改角色定义仍仅 `settings.roles.manage`）
- 账户菜单：外观 / 语言 / **自愿修改密码**（与强制改密同一表单与 API）/ 退出登录
- 功能开关：`kitchen_serve_to_table`、风味等在功能管理；`bill_receipt_print`、`open_table_receipt_print`、`quick_table_close`、打印发票等在**打印设置**页编辑；自动已出餐等待分钟 `kitchen_ready_after_minutes` 仍在功能管理（档口后厨大屏见 [`station-kitchen-screens.zh.md`](./station-kitchen-screens.zh.md)；后台顶栏厨房入口与厨房页共用 `floor.kitchen_board.view`）
- 自助餐规则：时段、价格矩阵、周五晚周末、日历覆盖
- 店面资料：封面/Logo/营业时间/简介（客人菜单店面带）
- 打印设置（原打印助手 Tab）：结账出票开关 + 打印语言/纸面选项 + 配对、设备、档口、账单打印机、打印代理 schedule（与客人营业时间字段分开）
- 桌位与分组：也可从 `/dashboard/tables` 进入（设置 hub 外）
- 角色权限：楼面用餐人数翼 `dashboard.waiter_board.dining_headcount.view`；桌台详情/桌卡金额 `dashboard.waiter_board.table_detail_amounts.view`；开台与改人数 `tables.open_session`

### 业务边界

- 设置子导航见 `settings-nav.ts`：profile / staff / features / buffet / print-assistant / **system-logs（仅 local-perm + 后台管理员）**
- **系统日志**：只读本机 `web` 容器运行日志（Docker json-file `20m×5`）；时间段 + 关键字一次拉取；不看 Print Agent / 业务 `operation_logs`
- 桌位、菜单管理在 Dashboard 主导航，不在 settings 子页（`settings/menu` 已 redirect）
- `plan`（free/pro）影响功能限制（如桌位数），非完整计费系统
- 餐厅暂停（`suspended_at`）后顾客见维护页

### 当前不做

- 店主自助升级 Stripe 订阅
- `print_locale` Dashboard 三选一 UI（**DB 已用，UI 缺失**）
- 多门店连锁总部账号

### 相关代码位置

| 类型 | 路径 |
|------|------|
| 页面 | `apps/web/src/app/dashboard/settings/**`（含 `system-logs`） |
| UI | `SettingsForm.tsx`、`StaffAccountsManager.tsx`、`FeatureFlagsManager.tsx`、`BuffetSettingsManager.tsx`、`SystemLogsViewer.tsx`、打印相关 Panel |
| API | `apps/web/src/app/api/restaurant/settings/route.ts`、`features/route.ts`、`dashboard/staff/*`、`dashboard/system-logs` |
| Lib | `apps/web/src/lib/settings-nav.ts`、`system-logs/*`、`restaurant-features.ts`、`staff-account.ts` |

---

## 13. 语言与外观

### 已有功能

- **界面语言**（顾客 / 员工 / Dashboard）：pt / en / zh，浏览器端 `LanguageProvider` + `LanguageSwitcher`
- **界面外观**（明/暗）：全站一份 `ThemeProvider`（`data-theme` + `localStorage['mesa-theme']`）；顾客菜单/账单头栏与员工账户菜单共用 `ThemeToggle`
- **菜单文案**：菜品与分类 `name_pt` / `name_en` / `name_zh`（缺失时回退）
- **打印语言**：`restaurants.print_locale`（zh | en | pt），用于 ESC/POS 出票
- **代理 UI 语言**：print-agent 自有 `ui_locale`（Windows 托盘/向导）

### 业务边界

- 界面语言与打印语言**解耦**（顾客看中文菜单，小票仍可葡语）
- **屏上订单行菜名**（已点抽屉 / 账单 / 楼面已点 / 厨房看板 / 结账明细）跟界面语言，从该行快照三语字段选取；唯一函数 `resolveMenuItemLocalizedName`。纸面仍走 `menuLocalizedName` + `print_locale`。
- 界面语言与外观均为**设备本地偏好**（localStorage），与点餐/结账会话无关；代客点餐头栏不重复挂主题入口（员工从账户菜单切换）
- `country_code`（ISO-2）在设置页可编辑，与票面语言无关

### 当前不做

- 店主配置默认顾客语言或默认外观（每次靠用户切换）
- Dashboard 修改 `print_locale` 的 UI（当前仅 DB/API 侧读取，默认 `pt`）
- 自动翻译菜品（须人工维护三语字段）
- 按路由拆分多套主题状态，或跟随系统 `prefers-color-scheme`

### 相关代码位置

| 类型 | 路径 |
|------|------|
| 界面 i18n | `apps/web/src/lib/i18n/messages.ts`、`i18n/menu-page-messages.ts`、`components/providers/LanguageProvider.tsx` |
| 界面主题 | `lib/theme.ts`（storage / DOM 单一写路径）、`ThemeProvider`、`ThemeToggle`；顾客挂载于 `CustomerOrderingHeader` |
| 打印 locale | `restaurants.print_locale`；读取于 `station-ticket-enqueue.ts`、`order-receipt-enqueue.ts`、`print-agent/claim` |
| 设置 | `apps/web/src/components/dashboard/SettingsForm.tsx`（country_code；**无 print_locale 表单项**） |

---

## 14. 异常状态处理

### 已有功能

- 自动记录：折扣、退菜（item deleted）、未付关台
- 风险等级 LOW / MEDIUM / HIGH
- 店主队列：待确认 / 已确认 / 已忽略
- 筛选：日期范围、类型、状态、桌位
- 与 `operation_logs` 审计链关联

### 业务边界

- 需 `dashboard.abnormal_ops.view` 可进入并确认/忽略（`/dashboard/abnormal-operations`；餐厅 `owner_id` 与店主员工预设默认有）
- 异常记录不自动阻断营业，但形成对账与追溯义务
- 状态迁移受 `canTransitionAbnormalStatus` 约束

### 当前不做

- 异常自动告警（邮件/短信）
- 服务员端异常 inbox
- AI 风险评分

### 相关代码位置

| 类型 | 路径 |
|------|------|
| 页面 | `apps/web/src/app/dashboard/abnormal-operations/page.tsx` |
| UI | `apps/web/src/components/dashboard/AbnormalOperationsManager.tsx` |
| API | `apps/web/src/app/api/dashboard/abnormal-operations/*` |
| Lib | `apps/web/src/lib/abnormal-operations/*`、`audit/*` |

---

## 14b. 操作记录

### 已有功能

- 记录：开台、改人数、关台、强制关台、转台、并台、同行组、呼叫结账、确认收款、加菜、减菜、备餐、备餐补打、上桌；**自助餐配置**：价格规则新建/修改/删除/启停（`BUFFET_PRICE_RULE`）、日历标记增删（`BUFFET_CALENDAR`）、周五晚周末价策略（`BUFFET_FRIDAY_POLICY`）
- 写入：`scheduleRecordAudit` / `scheduleStaffRecordAudit` → `operation_logs`（异步 fail-open，不挡主流程）；自助餐配置由 `/api/dashboard/buffet` 成功写入后调度
- 查询：日期窗（默认近 7 天，可配置 7–90 天）+ `action_type` 筛选；侧栏「操作记录」；Cloud 与 on-prem 均可用
- 保留：`restaurants.operation_log_retention_days`（默认 7）；`resolveOperationLogRetentionDays` 统一驱动查询窗、日期选择与夜间 purge；现有 Vercel cron `/api/cron/nightly-close-sessions` 在 auto-close 门控之前执行 purge

### 业务边界

- 权限：`dashboard.operation_logs.view`（默认前台 + 店主，角色可配置）
- 配置：`settings.features.manage` → 功能管理「日志保留天数」（7–90，默认 7）
- 顾客发起的呼叫结账不记（仅员工）
- 顾客自助加菜不记；仅 `waiter_flow` 员工加菜记 `ORDER_APPENDED`（每批一条）
- 楼面减菜记 `ITEM_QTY_DECREMENTED`（含减到 0），不进异常队列
- 改人数：会话已开后的 buffet 保存记 `GUEST_COUNT_CHANGED`；冷开台只记 `SESSION_OPENED`
- 同行组：仅员工显式 create/rename/dissolve/add/remove；系统空组解散不记
- 自助餐：**页面上的**价格规则 / 日历 / 周五晚策略变更记日志；**数据库迁移**批量清空规则结束日不算店员操作，不写 `operation_logs`
- 与异常操作页分离：异常页仍管折扣/退菜确认队列

### 相关代码位置

| 类型 | 路径 |
|------|------|
| 页面 | `apps/web/src/app/dashboard/operation-logs/page.tsx` |
| UI | `apps/web/src/components/dashboard/OperationLogsManager.tsx` |
| API | `apps/web/src/app/api/dashboard/operation-logs/route.ts`；自助餐写：`apps/web/src/app/api/dashboard/buffet/route.ts` |
| Lib | `apps/web/src/lib/operation-logs/*`（含 `retention-days.ts`）、`lib/audit/schedule-record-audit.ts`、`lib/audit/builders/staff-operations.ts`、`lib/audit/builders/buffet-settings.ts` |

---

## 15. 模块依赖简图

```text
开台 → 点餐 → 订单 → 厨房备餐（楼面减菜）
              ↓
         分单 → 结账 → 关台 → 经营分析
              ↓
            打印（出品联 / 开台小票 / 账单 / 发票）
              ↓
         异常操作（折扣/未付关台等）
```

---

## 相关专题文档

| 领域 | 文档 |
|------|------|
| 桌位 / 分组 | [`../restaurant-tables-design.zh.md`](../restaurant-tables-design.zh.md) |
| 转台 / 并台 | [`../table-transfer-merge-plan.zh.md`](../table-transfer-merge-plan.zh.md) |
| 结账 UI | [`../checkout-dashboard-ui.zh.md`](../checkout-dashboard-ui.zh.md) |
| 恢复点单 | [`../checkout-resume-ordering.zh.md`](../checkout-resume-ordering.zh.md) |
| 按菜收款 | [`./by-item-collect-payment.zh.md`](./by-item-collect-payment.zh.md) |
| 客人按票结账 | [`../guest-individual-checkout.zh.md`](../guest-individual-checkout.zh.md) §15 |
| 关台 | [`../table-session-close.zh.md`](../table-session-close.zh.md) |
| 档口后厨 | [`./station-kitchen-screens.zh.md`](./station-kitchen-screens.zh.md) |
| 寿司轮次 | [`./sushi-round-ordering.zh.md`](./sushi-round-ordering.zh.md) |
| 打印 | [`../print-agent-flow.zh.md`](../print-agent-flow.zh.md)、[`../technical/04-printing.md`](../technical/04-printing.md) |
| 自助餐 | [`../buffet-open-table.zh.md`](../buffet-open-table.zh.md) |
| 经营分析 | [`../value-analytics-design.zh.md`](../value-analytics-design.zh.md) |
| 功能开关 | [`../restaurant-features.zh.md`](../restaurant-features.zh.md) |
| 客户注册与优惠券（定稿 · 未实现） | [`./customer-registration-coupons.zh.md`](./customer-registration-coupons.zh.md) |
| E2E 用例 | [`./e2e-order-to-checkout-test-cases.zh.md`](./e2e-order-to-checkout-test-cases.zh.md) |
