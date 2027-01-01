# 餐馆 Google 订座方案（点餐系统内置）

> **订座原则（唯一准绳）**：**人数、时段、可联系、可沟通，预订实时出现在店里的桌面看板。**  
> 系统只负责「让店里第一时间看到有人要订座，并能马上联系到客人」；座位由店里沟通后按实际安排，系统不算桌位、不自动确认。

**2026-12-18 方向调整**：订座不再放在欧邻，整套做进点餐系统（`restaurant-ordering`）。订座页、预订数据、看板提示都在点餐系统里，每家店跑在自己的部署上（云端门店在云端，店机门店在店机自己的公网域名下）。开通走 ops 的 Pro 功能包。旧版欧邻方案见本文件的 git 历史（原文件名 `google-reservation-oulin-plan.zh.md`）。欧邻按旧方案做好的实现已撤掉不用，客人页前端和时段计算从它的归档分支搬，见 §12。

---

## 1. 范围

| 做 | 不做（本期） |
|:---|:---|
| 客人免登录选人数 + 日期时段，留姓名、电话、邮箱（选填）、备注 | 容量池 / 桌位计算 / 防超卖锁 |
| 预订**实时**出现在点餐系统桌面看板：后台「预订」页 + 醒目提示（必有） | 邮件、短信、手机推送通知（点餐系统目前都没有，见 §4、§10） |
| 有预订权限的员工查看、拨号 / WhatsApp 联系客人、标记已确认 / 已婉拒 | 自动确认、复推、定时任务、客人自助改约 / 取消、`.ics`、餐前提醒、爽约统计 |
| ops 勾选开通（Pro 功能包）；开通后角色权限里才出现订座权限 | 开台关联预订、预订占桌 |
| 订座参数由我们用管理员账号设置，商家员工默认不能改 | 欧邻参与订座（只入驻欧邻、没用点餐系统的店没有订座功能） |
| Google 商家资料的菜单 / 网站 / 评价几行怎么放（§11） | Reserve with Google 原生订座（§10） |

**整体流程**：

1. **ops 开通**：在 ops 门店页的 Pro 面板勾选「订座」功能包（门店须 Pro 有效，§5.1）。
2. **我们设置**：用该店的管理员账号在门店后台「设置 → 订座」设好参数（§5.2）。商家员工默认没有这项权限。
3. **给链接**：我们从「设置 → 订座」复制本店订座链接发给客户，客户自己配置到 Google 商家账号（§2）或 IG、官网等其他平台。
4. **客人提交**：预订写进本店自己的数据库，同一刻经 Realtime 推到店里开着的后台，出现醒目提示，「预订」页多出这一条（§4、§7.1）。
5. **员工处理**：预订权限默认关闭，店里申请后由我们在角色权限里开（§6 第 4 条）。有权限的员工查看、拨号 / WhatsApp 联系客人，标记已确认或已婉拒。

---

## 2. 入口与部署位置

- **订座页是点餐系统里的一个客人页面**，与扫码菜单同级，路径暂定 `/{slug}/reserve`（开工时定）。每家店跑在自己的部署上：
  - **云端门店**：点餐系统云端域名。
  - **店机门店**：店机自己的公网域名，统一 `<店名>.oulin.eu`：Pirata `https://pirata.oulin.eu`、Grande Fortuna `https://grandefortuna.oulin.eu`、Yummy `https://yummy.oulin.eu`（以店机清单 `docs/technical/on-prem-store-hosts.zh.md` 为准；2026-12-18 三个域名 DNS 均可解析）。
- **预订只存在本店自己的数据库一份**。云端门店和店机门店同一套代码、同一条路径，不做跨系统同步、不做云端暂存。
- **挂到 Google 的链接** = 本店域名 + 订座页路径，例如 `https://grandefortuna.oulin.eu/{slug}/reserve`。**我们提供链接，客户自己配置**：在 Google Business Profile → Bookings → Add a link 粘贴（已拍板）。
- **在 Google 地图上的样子**（2026-12-16 网页版实测，对照店 Dans le Noir ? Lisboa）：店铺详情信息列表里多一行「订座 / Find a table」，下面小字是链接域名，点开在浏览器里打开订座页。**不会**出现搜索列表里的「Reserve a table」按钮，也**不会**出现 Google 内选人数和时段的界面，那是原生合作方（DISH、TheFork、CoverManager 等）才有的，见 §10。门店若已接这类平台，原生按钮在上方，我们的链接只是下面这一行（对照店 Dragon Kitchen Portugal）。
- **手机 App 实测**（2026-12-18，Washoku Sushi）：原生订座在 Google 内先选人数、日期、时间；门店同时接了 DIG-IN 和 DISH，Google 会弹出「Continue with」让客人选平台。我们的链接不在这个流程里，客人点信息列表里的「订座」那一行，直接用浏览器打开我们的页面。
- **风险**：店机关机或断网时，店机门店的订座链接打不开。店机晚上关机，夜里来的订座就收不到。交付时要和店里确认店机常开。

---

## 3. 客人端（`/{slug}/reserve`，免登录）

> 静态效果图：[`design/mockups/2026-12-18-google-reservation-guest-page.static.html`](./design/mockups/2026-12-18-google-reservation-guest-page.static.html)（顶部可切换填写 / 提交成功 / 暂停接单；营业时间、号码为示例数据）。版式沿用；店铺卡片的数据来源改为点餐系统（下面第 2 条），WhatsApp 按钮去掉，效果图里的「暂停接单」字样按 §5.3 改为「暂停在线订座」。

1. **不可订时不报 404**：门店没开通订座（ops 没勾，或 Pro 已过期）、或店里暂停了在线订座（§5.3）时，显示友好页「本店暂停在线订座，请致电餐厅」+ 店名、电话按钮、每周营业时间。
2. **店铺卡片 + 联系按钮**（三个页面状态都有）：
   - 店名、封面、logo、地址、营业时间复用客人菜单页店铺横幅的数据（`buildCustomerStorefrontBandModel`，营业时间来自 `restaurant-business-hours`）。
   - **电话**：`tel:`，号码来自 `restaurants.phone`，没填就不显示。
   - **WhatsApp 按钮本期不加**（已拍板：有必要才加）：点餐系统没有店铺 WhatsApp 号字段（已核实：`restaurants` 只有 `phone`）。订座流程是店里联系客人，WhatsApp 用的是客人留的号码（§7.1），不需要店的 WhatsApp 号；客人想问可以按电话按钮。以后确实需要再给 `restaurants` 加字段（§10）。
   - 没填电话时不显示按钮行，订座本身不受影响。
3. **订座选择：人数 / 日期 / 时间压成顶部一行**（参照 Google 原生订座和 TheFork），一进页面就有默认值，首屏能看到联系方式表单：
   - 顶部三个按钮：`2 位 ▾`、`今天 12/18 ▾`、`19:30 ▾`。默认人数 2；默认日期为最近一个可订日；默认时间为当天最接近 19:30 的可订时段。
   - **人数**：底部面板，− / + 步进器，也可直接输入，范围为门店起订人数 `minPartySize`～99，默认人数取 2 与起订人数中较大者；起订人数大于 1 时页面注明「本店在线订座 N 位起」。**不设拦截上限**：人数 ≥ `largePartyHintSize` 时只提示「大桌请求同样可以提交，餐厅会联系您确认座位安排」，照样能提交。
   - **日期**：底部面板，上面是快捷按钮「今天 / 明天 / 本周六 / 本周日」，下面是月历，可往后翻 `bookingWindowDays` 天。休息日、店里关闭在线订座的日期、已过去的日子、当天已无可订时段的日子划线置灰。选完面板自动关闭；原来选的时间在新日期仍可订就保留，否则改选最接近 19:30 的时段。
   - **时间**：三个按钮下面是当天时段的横向滑条，选中的一档滚到中间；点「时间」按钮也可在底部面板看全部时段。时段按**所选那一天**的 `restaurants.business_hours` 生成（复用 `restaurant-business-hours.ts` 的 `restaurantDayWindows`）：每个营业段从开门起每 `slotIntervalMinutes` 一档，最后一档为打烊前 `lastSlotBeforeCloseMinutes`；分两段营业的店分两组（横条里用分隔线隔开）。当天已过的时段不显示。时区固定按 `restaurants.timezone`，不用客户端时区。下方提示「想订的时间不在列表里，请写在备注里」。
   - 不写死「午餐 / 晚餐」分组，也不写死固定天数的日期横条。
4. **联系方式表单**：姓名（必填）、电话（必填，默认 `+351`，提示「请留可接电话 / WhatsApp 的号码」，按「+ 国家码 + 数字」校验，不新增依赖）、邮箱（选填）、备注（选填）；底部隐私说明。提交栏固定在底部，上方显示摘要（如「2 位 · 12月20日 周六 19:30」）；未选时间时按钮不可点。提交带 `client_request_id`（sole mint `mintBrowserUuid`），重复点击不会生成两条。
5. **提交后**：显示「已收到您的订座请求，餐厅会通过电话或 WhatsApp 联系您确认座位」，列出人数、时间、客人留的电话，以及「再提交一个请求」。**全程不出现「已预订 / 已确认」字样**。
6. **语言与主题**：沿用客人页现有的语言切换（pt / en / zh）和主题切换（`AppearanceChromeGroup`），不另做一套。

---

## 4. 通知：预订实时出现在桌面看板

- **必有的渠道只有一个：看板实时提示**。客人提交写库的那一刻，正开着后台的员工就会看到。
- **用 Supabase Realtime 订阅（数据库变动推送），复用现有那一套，不新写**：
  1. 新表 `reservations` 加入 `supabase_realtime` publication。云端走迁移；**店机门店的初始数据库不带 publication 成员**，要把 `reservations` 加进 `deploy/on-prem/schema/ensure_realtime_publication.sql` 的表清单，否则店机看板收不到推送。
  2. 按本仓约定，按 `restaurant_id` 过滤的订阅要给表设 `REPLICA IDENTITY FULL`（`docs/ai-schema.md` Realtime 一节）。
  3. 看板端用现有的 `useRestaurantRealtimeRefresh`（楼面看板、厨房屏都在用）：收到变动只当「门铃」，再调一次接口读最新预订；断线自动重连，重连后补读一次；切回页面时再核对一次。**不轮询**（`.cursor/rules/no-polling-except-fallback.mdc`）。
  4. **权限**：推送会带整行数据（含客人电话），所以 `reservations` 的 SELECT 策略用现有的 `staff_has_restaurant_permission(restaurant_id, ['dashboard.reservations.view'])`，和楼面看板同一个做法（`docs/ai-schema.md` RLS 一节）。没有预订权限的员工收不到推送。
- **订阅只在页面开着时生效**（现有约定：页面不在前台时停掉订阅）。订阅挂在后台公共布局一处，任何后台页（含楼面看板）开着就能收到，见 §7.1。
- **风险**：店里没人开着后台时，新预订要等有人打开后台才看到；点餐系统目前没有手机推送、邮件、短信（已核实：仓库里没有 Web Push，也没有任何发邮件 / 短信的服务）。交付时建议店里电脑常开后台或楼面看板。这些渠道放在 §10「以后」。

---

## 5. 开通与设置

### 5.1 开通：ops 勾选 Pro 功能包

照现有 Pro 功能包（增值分析、异常操作、菜品动图）的做法，不另做一套：

- **加功能包键**：`packages/shared/src/premium-tier.ts` 的 `PREMIUM_KEYS` 加 `online_reservation`（照现有 `value_analytics`、`menu_dish_video` 的小写下划线写法；与「在线订座」叫法一致，§5.3）。ops 门店页 Pro 面板的勾选框是按 `PREMIUM_KEYS` 循环生成的（`apps/ops/src/app/ops/(console)/restaurants/[id]/RestaurantProPanel.tsx`），加了键就自动多一个勾选框，面板不用改。
- **价格表加一行**：每个功能包在 `pro_feature_products` 里要有一行，ops「Pro 设置」页按 `PREMIUM_KEYS` 逐项读价格（`apps/ops/src/app/api/ops/settings/pro/route.ts`）。`pro_feature_products` 和 `restaurant_pro_feature_grants` 两张表的 `feature_key` 都有 CHECK 约束，新迁移要把两个约束都放宽，并插入价格行。参照之前加「列表动图」的迁移 `supabase/migrations/20261030195000_menu_dish_list_video_product.sql`。初始价格（已拍板）：月价 `price_month_eur` 10 欧，年价 `price_year_eur` 120 欧。之后都可在 ops Pro 设置里改。
- **可用规则**：门店 Pro 有效 **并且** ops 勾了订座（`apps/web/src/lib/premium/access.ts` 的 `resolvePremiumGate` / `assertPremiumGate`）。
- **店机门店**：ops 勾选后，店员下次登录或进后台时，店机向云端 check-in，整张功能包授权表随 `featureKeys` 落到店机（`docs/test-scenarios/2026-10-31-onprem-pro-feature-grants-sync.md`）。不是 ops 一勾就立刻生效。
- **没开通时**：
  - 角色权限里看不到订座的勾选项（registry 里给订座权限挂 `premiumKey`，`apps/web/src/lib/permissions/permission-premium-visibility.ts`）；
  - 后台导航按现有 `NAV_PREMIUM_KEY` 做法显示锁定入口，指向升级页（`apps/web/src/lib/dashboard-top-nav.ts`，与增值分析一致）；
  - 订座相关接口拒绝；
  - 客人打开订座链接看到「暂不接受订座」的友好页。

### 5.2 设置：我们用管理员账号设，商家员工默认不能改

- **放在门店后台「设置」里新增「订座」一节**，用新权限 `settings.reservations.manage`（同样挂 `premiumKey`）。
- **谁来设**：每家店的管理员账号（`restaurants.owner_id`，一店一个，是我们自己的账号）。员工角色模板默认不给这项权限，所以商家改不了。
- **为什么不放 ops**：店机门店的数据库在店里，ops 写不进去；放在门店后台，云端门店和店机门店都在同一处设置。
- **参数**（存 `restaurants.reservation_settings`，见 §6）：时段间隔、最后一档离打烊多久、可提前多少天订、最少起订人数、几人以上提示大桌、不接受在线订座的日期（整天；只停网上，已收到的订座保留）。营业时间不另存，读 `restaurants.business_hours`；时区读 `restaurants.timezone`。
- **订座链接**：这一节顶部显示本店订座链接 + 「复制」按钮，我们从这里复制发给客户（§2）。
- 暂停 / 恢复在线订座不在这里，单独做成角色权限项（§5.3）。

### 5.3 暂停在线订座（单独的角色权限项）

- **叫法（已拍板方向，用户可再改）**：不用「暂停接单」——「接单」容易和点单、外卖混淆，「暂停」又和平台的「餐厅已暂停营业」撞词（已核实：现有「暂停」文案只用于平台停店）。改叫**「在线订座」**，把对象说清楚：
  - 状态：「在线订座：开放中 / 已暂停」
  - 按钮：「暂停在线订座」/「恢复在线订座」
  - 角色权限项：「开关在线订座」
  - 客人页：「本店暂停在线订座，请致电餐厅」
  - 「在线」两个字也说明了只停网上的订座链接，店里照样可以接电话订座。
- **在哪里操作**：「预订」页顶部显示在线订座状态和开关按钮，有权限的员工才看到按钮（§7.1）。
- **权限**：`dashboard.reservations.online.manage`（requires `dashboard.reservations.view`），默认关闭，申请后开（§6 第 4 条）。
- **存哪里**：单独一列 `restaurants.reservation_online_paused`（§6），不和 `reservation_settings` 混在一个 jsonb 里——两处由不同权限、不同接口写，分开存不会互相覆盖。

---

## 6. 数据模型（点餐系统 `supabase/migrations` 新增，同步更新 `docs/ai-schema.md`）

1. **`restaurants.reservation_settings`**（jsonb not null，写法参照 `guest_order_stop`；只由 `settings.reservations.manage` 写）：
   - `slotIntervalMinutes`（默认 30）、`lastSlotBeforeCloseMinutes`（默认 60）、`bookingWindowDays`（默认 90）
   - `minPartySize`（默认 1，范围 1～20；低于它的提交由服务端拒绝 `reservation_party_below_min`）
   - `largePartyHintSize`（默认 9，**只提示不拦截**）
   - `closedDates`（默认空；门店当地日期，最远 365 天，读写时去掉已过去的日期；只在 `reservationSlotGroups` 判断，客人页和提交校验共用）
   - **`restaurants.reservation_online_paused`**（boolean not null default false）：在线订座暂停开关，单独一列，只由 `dashboard.reservations.online.manage` 写（§5.3）。
2. **`reservations`**
   - `id` uuid PK、`restaurant_id` uuid FK `restaurants`
   - `reservation_date`（date，门店当地日期）、`slot_time`（`HH:mm`）、`party_size`（1～99）
   - `guest_name`、`guest_phone`（`+` 国家码数字）、`guest_email?`、`guest_locale`（pt | en | zh）、`guest_note?`
   - `status`（`new` | `confirmed` | `declined`）、`merchant_note?`、`handled_by_user_id?`（FK `auth.users`）、`handled_at?`
   - `source?`（链接上的来源参数，如 `google`，便于以后看哪个平台来的）
   - `client_request_id`（同店唯一，防重复提交）、`created_at`、`updated_at`
   - 索引：`(restaurant_id, reservation_date)`、`(restaurant_id, status, created_at)`、`(restaurant_id, guest_phone, reservation_date)`（限流用）
   - **RLS**：SELECT 只给 `staff_has_restaurant_permission(restaurant_id, ['dashboard.reservations.view'])`；客户端不能直接 INSERT / UPDATE，写入只走服务端接口（先做权限、限流、Pro 校验）；anon 无任何权限。
   - **Realtime**：加入 publication（云端迁移 + 店机 `ensure_realtime_publication.sql`），`REPLICA IDENTITY FULL`。
3. **Pro 功能包**：`PREMIUM_KEYS` 加 `online_reservation`；`pro_feature_products` 加价格行（月价 10 欧、年价 120 欧）；两张表的 `feature_key` CHECK 放宽（§5.1）。
4. **权限**：`apps/web/src/lib/permissions/registry.ts` 新增四项，都挂 `premiumKey: 'online_reservation'`；角色编辑页节点在 `apps/web/src/lib/permissions/permission-page-tree.ts`：
   - `dashboard.reservations.view`：看「预订」入口、醒目提示、预订页（含客人电话），拨号 / WhatsApp 联系客人；
   - `dashboard.reservations.manage`（requires view）：标记已确认 / 已婉拒，写商家备注；
   - `dashboard.reservations.online.manage`（requires view）：开关在线订座（§5.3）；
   - `settings.reservations.manage`：改订座参数（§5.2）。
   - **默认全部关闭（已拍板）**：四项都不进 `packages/shared/src/role-permission-templates.ts` 的任何角色模板。店里要用时向我们申请，我们用管理员账号在「角色权限」里给对应角色勾上。
   - 只用 `can` / `requirePermission` 判定，不按角色另写白名单。

---

## 7. 接口与页面（点餐系统 `apps/web`）

| 归属 | 位置 | 说明 |
|:---|:---|:---|
| 客人 | 页面 `app/[slug]/reserve` | 服务端直接读门店资料、营业时间、订座参数和是否可订，不另开读取接口 |
| 客人 | `POST /api/restaurants/[slug]/customer/reservations` | 提交预订：Pro 校验 + 暂停校验 + 限流 + 幂等。路径已被现有 session bypass 正则 `^/api/restaurants/[^/]+/(?:customer\|staff)` 覆盖（`apps/web/src/lib/supabase/middleware-session-policy.ts`），不用新增 bypass |
| 员工 | 后台页面 `/dashboard/r/[slug]/reservations` | 「预订」页（§7.1） |
| 员工 | 读取接口（路径按现有 `/api/restaurant/*` 习惯，开工时定） | 列表 + 未处理数；`dashboard.reservations.view` + Pro 校验 |
| 员工 | 修改接口 | 改状态 / 商家备注；`dashboard.reservations.manage` + Pro 校验 |
| 员工 | 开关接口 | 暂停 / 恢复在线订座；`dashboard.reservations.online.manage` + Pro 校验 |
| 设置 | 修改接口 | 订座参数；`settings.reservations.manage` + Pro 校验 |

所有员工接口只操作已授权门店的数据（`AuthorizedRestaurantId`），客人 PII 只对本店有预订权限的员工可见。

### 7.1 后台「预订」页与醒目提示

- **入口**：后台导航新增「预订」，旁边显示未处理（`new`）数徽标。徽标沿用顶栏现有结账徽标的做法，不另做一套：原 `checkoutBadge` 布尔已改为按种类计数（`dashboard-feature-registry.ts` 的 `badge: DashboardNavBadgeKind` + 顶栏 `badgeCounts`）。
- **醒目提示（提示条）**：就是之前说的「显著提示」。有未处理预订时，后台页面顶部显示一条横幅「有 N 条新预订待确认」+「去处理」按钮，点了进「预订」页；新预订到达时横幅刷新并短暂高亮。样式参照后台布局里现有的打印助手到期横幅（`PrintAgentCredentialExpiryAlert`，`variant="bar"`）。
  - **出现在哪里（已核实布局）**：挂在后台公共布局 `apps/web/src/app/dashboard/r/[slug]/layout.tsx`。这个布局包着所有后台页，**包括楼面看板**（`dashboard/r/[slug]/waiter` 嵌在它下面），所以开着任何后台页都能看到。厨房屏（`/[slug]/kitchen`）不在这个布局里，不显示。
  - **订阅只挂一处**：Realtime 订阅和未处理数放在布局里的一个 Provider，参照同一布局里现有的 `CheckoutRequestsProvider`（呼叫结账也是全后台都能收到）。横幅、导航徽标、「预订」页都读这一份，不各自订阅。
  - 门店没开通、或员工没有 `dashboard.reservations.view` 时，入口、徽标、横幅都不出现。
- **在线订座开关**：「预订」页顶部显示「在线订座：开放中 / 已暂停」；有 `dashboard.reservations.online.manage` 的员工才看到「暂停在线订座 / 恢复在线订座」按钮（§5.3）。
- **预订页**：按日期分组，未处理置顶；每条显示人数、日期时段、客人姓名、电话、邮箱、备注、状态、商家备注、处理人和时间。
- **联系客人**：拨号 `tel:`；WhatsApp `https://wa.me/{数字}?text=…`，按客人语言（pt / en / zh）预填确认或沟通话术。
- **标记**：已确认 / 已婉拒 + 一条商家备注（例如「改到 20:00」），记处理人和时间。
- 列表如果要日期筛选，按现有约定用 `useDashboardListQuery` + 两个 `@mesa/ui` `DatePicker`，不另写一套。

---

## 8. 底线（不可删）

1. **防刷**：
   - 已核实：点餐系统目前没有人机校验（没有 Turnstile / 验证码）。
   - **本期只做限流（已拍板）**：同号同店同日 ≤ 2 条，再按 IP 限流（写法参照现有 `apps/web/src/lib/auth/login-rate-limit.ts`）。否则假单会刷爆看板。
   - 出现刷单再接 Cloudflare Turnstile（§10）。
2. **隐私（GDPR）**：表单写明数据用途并链接隐私政策；预订 PII 保留 90 天后脱敏（保留人数、时段、来源）。**不用定时任务**：每次该店有新提交时，在同一事务里顺手脱敏本店超过 90 天的记录。店机门店的每日备份会带上当时还没脱敏的预订，按现有备份保留期滚动淘汰。 **（会员第 1 期起作废：改为店员手动清除，见 [`customer-registration-coupons.zh.md`](./product/customer-registration-coupons.zh.md) §4.2）**
3. **租户隔离**：RLS（§6）+ 接口只按已授权门店查询；Realtime 推送受同一条 SELECT 策略约束。
4. **交付验收**：现场用客人页提交一条测试预订，确认店里开着的后台**实时**弹出提示、「预订」页能看到；云端门店和店机门店各验一次。店机门店另外确认 ops 勾选后功能包已落到店机（店员重新登录一次）。

---

## 9. 待确认（开工前）

1. **订座页路径**：暂定 `/{slug}/reserve`，开工时定。
2. **醒目提示**：按 §7.1 挂在后台公共布局（所有后台页含楼面看板，不含厨房屏），用户有异议再改。

已拍板（2026-12-18）：

1. **订座链接**：我们提供链接，客户自己配置到 Google 商家账号（§2）。
2. **WhatsApp 按钮**：有必要才加；本期不加，理由见 §3 第 2 条。
3. **人机校验**：本期只做限流，出现刷单再接 Turnstile（§8）。
4. **预订相关权限默认全部关闭**，店里申请后由我们开（§6 第 4 条）。
5. **暂停在线订座**：单独做成角色权限项，叫法改为「在线订座」，避免和点单 / 外卖、平台停店混淆（§5.3）。
6. **功能包**：键名 `online_reservation`，月价 10 欧、年价 120 欧（§5.1）。
7. **店机公网域名**：统一 `<店名>.oulin.eu`，现有三家（含 Pirata）都已支持；已写进店机清单。

已拍板（沿用）：

- Washoku Sushi 现有的 DISH / DIG IN 原生订座**不处理**，与我们的链接并存（§2）。
- 公开只读菜单页：路由 `/{slug}/m`；顶部显示套餐价，单点菜显示原价，套餐内的菜不显示单价；显示全天菜品并标注时段（§11.2）。

---

## 10. 以后（不在本期）

- **更多通知渠道**：手机推送（Web Push）、邮件、短信。点餐系统目前都没有，要新接服务，届时再定是否收费、谁能开。
- **人机校验**：出现刷单再接 Cloudflare Turnstile。不用加 npm 依赖，但要在 Cloudflare 后台把每个店机域名加进允许域名，店机也要能访问 Cloudflare 做校验。
- **店铺 WhatsApp 按钮**：确有需要时给 `restaurants` 加 WhatsApp 号字段，客人页显示 `wa.me` 按钮。
- **Reserve with Google 原生订座**（在 Google 内直接选人数和时段）：需要申请成为 Actions Center 合作伙伴（填意向表，官方称上线流程通常 12～16 周，且不保证通过），每天推商户 / 服务 / 空位 Feed，并实现预订服务器接口。Google 允许「需商家确认」的预订，但要求提供实时可订时段。本方案的人数 + 时段 + 待店里确认语义与它兼容，届时在同一张 `reservations` 表上加适配层即可。
- **开台关联预订、预订占桌、按预订提前排桌**：开台仍走点餐系统现有入口。

---

## 11. Google 商家资料的其他几行（菜单 / 网站 / 评价）

Google 店铺详情里的「订座」「菜单」「网站」三行，都是店主在 Google Business Profile 后台填的链接（店主也可把我们加为商家资料管理员，由我们代填）。「评价」「人均价格」是 Google 用户自己写和报告的，不是链接。

### 11.1 每行填什么

| Google 上那一行 | 点餐系统云端门店 | 点餐系统店机门店 | 没用点餐系统的店 |
|:---|:---|:---|:---|
| **订座** | 本店订座页 `/{slug}/reserve`（云端域名） | 本店订座页（店机公网域名） | 不提供 |
| **菜单** | 公开只读菜单页 `/{slug}/m`（§11.2，云端域名） | 同左（店机公网域名） | 店里已有的菜单（网站 / PDF / IG），没有就不填 |
| **网站** | 店自己的网站；没有就填欧邻店铺页（如有） | 同左 | 同左 |

订座和菜单都在本店自己的域名下，每类数据只有一份来源。

### 11.2 公开只读菜单页（`/{slug}/m`）

- **现状（已核实）**：没有公开菜单页。`/{slug}/menu` 要求桌台会话，没有就 `notFound()`；`/preview/storefront-menu` 只用 `buildCustomerStorefrontPreviewModel` 的写死假数据，不是真实门店数据。
- **菜单只在点餐系统维护一份**：菜名三语、照片、价格、时段、上下架都在点餐系统。
- **页面组成**：沿用现有客人菜单组件 `CustomerStorefrontBand`、`CustomerMenuCategoryNav`、`MenuItemCard`，目录过滤沿用 `resolveCustomerMenuCatalogView`，菜名沿用 `resolveMenuItemLocalizedName`，图片沿用 `resolveMenuImageThumbDisplayUrl`。去掉加号、购物车、下单、地理围栏，不需要开台。
- **路由（已拍板）**：新建独立只读路由 `/{slug}/m`。不让 `/{slug}/menu` 在没有桌台时切换成只读模式，避免一个页面混两种模式。
- **价格（已拍板）**：自助餐店的菜价随桌台套餐而变，所以顶部显示套餐价格，单点菜显示原价，套餐内的菜不显示单价。
- **时段（已拍板）**：显示全天菜品，有时段限制的菜标注供应时段；不按「此刻」过滤。理由：从 Google 点进来的客人多是提前看菜单准备订座。
  - **数据（已核实）**：时段限制存在 `menu_items.blocked_availability`（黑名单，`[{calendar_kind: weekday|weekend|holiday, time_slot_id}]`，空 = 全时段供应）；自助餐套餐可在 `menu_item_buffet_prices.blocked_availability` 覆盖。
  - **不过滤**：`resolveCustomerMenuCatalogView` 传 `menuAvailability: null`，`isMenuItemServedInAvailability` 遇到空上下文直接返回「供应」（已核实）。不在页面里另写一套时段过滤。
  - **标注**：`blocked_availability` 为空的菜不标；非空的菜由黑名单反推「供应时段 × 工作日 / 周末 / 节假日」，时段名读 `buffet_time_slots`。反推逻辑放在 `lib/menu-time-slot.ts` 现有时段工具旁，不另写一份。
  - 公开页没有套餐上下文，套餐级覆盖不参与标注，只按菜品本身的黑名单。
- **店机门店**：店机有自己的公网域名（§2），同样可以提供公开菜单页；店机关机或断网时打不开。
- 公开菜单页是否也做成 Pro 功能包、和订座一起开通，开工时再定。

### 11.3 评价（可选，后做）

- 评价是 Google 用户写的，所有店铺都有，与是否挂链接无关；我们只能引导客人去写。
- 可在门店设置里加一个「Google 评价链接」（店主在 Google 商家后台生成），显示在结账完成页的反馈区或订座提交成功页。
- **Google 政策红线**：
  - 不能用折扣、赠品换评价；
  - 不能只引导满意的客人（例如先内部打分，高分才显示 Google 链接）。链接必须对所有客人一视同仁地显示。

---

## 12. 实现来源：欧邻归档分支

- **背景**：欧邻按旧方案做完了一版订座（ADR-046）。2026-12-18 拍板**撤掉不推**：已从欧邻本地 `main` 撤下，`main` 与远端一致。代码保留在欧邻仓库的**本地**分支 `archive/reservations-adr046`（提交 `3920b6d`），没有推到远端，只在这台机器的 `oulin` 仓库里有。
- **只搬代码，不照搬它的做法**：它是按旧方案写的（数据在欧邻、开通要求邮箱、商家自己设置、邮件 / 推送 / 短信、Turnstile），这些以本文为准。

| 搬什么 | 欧邻文件（在归档分支上） | 怎么改 |
|:---|:---|:---|
| 客人订座页 | `apps/web/src/components/reservations/booking-form.tsx`、`booking-pickers.tsx`、`booking-request-page.tsx`、`booking-paused.tsx` | 多语言从 next-intl 换成点餐系统的文案表；按钮、输入框换成 `@mesa/ui` 和品牌色；lucide 图标换成点餐系统自己的 SVG；去掉 Turnstile（本期只做限流，§8）；去掉 WhatsApp 按钮（§3）；店铺卡片改读点餐系统门店资料（§3） |
| 时段计算 | `packages/validation/src/reservation.ts` 里的纯函数 `bookingDateRange`、`bookingSlots`、`closestBookingSlot`、`addBookingDays`、`bookingWeekday` | 原样搬；输入从欧邻 `Listing.hours` 格式改成点餐系统 `restaurants.business_hours`（`restaurant-business-hours.ts`），时区用 `restaurants.timezone` |
| 表单校验规则 | 同一文件里的 zod schema（人数 1～99、E.164 电话、`composeGuestPhone` 等） | 点餐系统没装 zod，**不新增依赖**，改写成普通校验函数，规则照搬 |
| 三语文案 | `packages/messages/src/{zh-CN,en,pt-PT}.json` 里订座相关的条目（每种约 127 条） | 只取客人页和预订页用得到的，放进点餐系统文案表；「暂停接单」改成「在线订座」的叫法（§5.3） |
| 「预订」页底子 | `apps/web/src/components/reservations/reservations-inbox.tsx` | 权限改用 `can` / `requirePermission`，数据和实时改用本文 §4、§7.1 的做法 |
| 业务规则（只参考） | `apps/api/src/reservations/reservations.service.ts` | 后端不搬代码，用 Next 接口 + Supabase 重写；同号同店 24 小时 ≤ 2 条、90 天脱敏、状态流转照搬规则 |

- **不搬**：通知（`booking-notifier.ts`、`booking-push-card.tsx`、Web Push）、平台开通配置（`booking-config-admin.service.ts`）、商家设置卡片（`booking-settings-card.tsx`）、Prisma 迁移。
- **未核实**：当初做这版的会话有没有把迁移 `20261218120000_booking_requests` 跑到欧邻的本地库或线上库。
