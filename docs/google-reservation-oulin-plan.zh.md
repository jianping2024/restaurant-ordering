# 餐馆 Google 订座与欧邻打通方案（精简版）

> **订座原则（唯一准绳）**：**人数、时段、可联系、可沟通、通知到老板。**  
> 系统只负责「让老板及时知道有人要订座，并能马上联系到客人」；座位由老板沟通后按实际安排，系统不算桌位、不自动确认。

---

## 1. 范围

| 做 | 不做（本期） |
|:---|:---|
| 客人选人数 + 日期时段 + 留联系方式 + 备注 | 容量池 / 桌位计算 / 防超卖锁 |
| 提交即通知老板：**默认邮件 + PWA 推送**，短信需后台勾选（无定时任务） | 自动确认、复推、定时任务、WhatsApp API |
| 老板一键 WhatsApp / 拨号，标记处理结果 | 客人自助改约 / 取消链接、`.ics`、餐前提醒 |
| 平台开通、老板暂停接单 | 爽约统计、Phase 2 点餐系统联动 |
| Google 商家资料的菜单 / 网站 / 评价几行怎么放（见 §11） | Reserve with Google 原生适配层（见 §10） |

---

## 2. 入口与中枢位置

- **入口**：老板在 Google Business Profile → Bookings → Add a link，粘贴欧邻短链 `https://<欧邻域名>/r/{slug}/reserve`。同一链接也可放欧邻店铺页、IG、官网。
- **在 Google 地图上的样子**（2026-12-16 网页版实测，对照店 Dans le Noir ? Lisboa）：店铺详情信息列表里多一行「订座 / Find a table」，下面小字是链接域名（即欧邻域名），点开在浏览器里打开预订页。**不会**出现搜索列表里的「Reserve a table」按钮，也**不会**出现 Google 内选人数和时段的界面，那是原生合作方（DISH、TheFork、CoverManager 等）才有的，见 §10。门店若已接这类平台，原生按钮在上方，我们的链接只是下面这一行（对照店 Dragon Kitchen Portugal）。
- **手机 App 实测**（2026-12-18，Washoku Sushi）：原生订座在 Google 内先选人数、日期、时间；门店同时接了 DIG-IN 和 DISH 两家，所以 Google 会弹出「Continue with」让客人选平台。我们的链接不在这个流程里，客人点信息列表里的「订座」那一行，直接用浏览器打开我们的页面，中间没有选平台这一步。
- **中枢放在欧邻（`oulin`）云端**：没用点餐系统的餐厅也能用；欧邻已有邮件 / Bird 短信 / PWA / 小程序；部分点餐门店是 `on_prem`，不适合承接公网入口。

---

## 3. 客人端（`/r/{slug}/reserve`，免登录）

> 静态效果图：[`design/mockups/2026-12-18-google-reservation-guest-page.static.html`](./design/mockups/2026-12-18-google-reservation-guest-page.static.html)（顶部可切换填写 / 提交成功 / 暂停接单；营业时间、号码为示例数据）。

1. **不可订时不报 404**：门店未开通、卡片下架或老板暂停接单时，显示友好页（店名、联系快捷按钮、每周营业时间）。
2. **店铺卡片 + 联系快捷按钮**（三个页面状态都有）：店名、类型、地址，下面并排「电话」「WhatsApp」两个按钮，**按店铺实际有的显示，不强制老板补**：
   - **电话**：`tel:`。号码只来自欧邻现有的「接听电话」规则：帖子勾了 `contactSnapshot.acceptCalls`，且作者 `User.phone` 已短信验证（`apps/api/src/listings/listing-view.ts` 的 `callablePhone`）。不满足就不显示。
   - **WhatsApp**：`https://wa.me/{digits}?text=…`，预填一句咨询订座的话术，按页面语言（pt / en / zh）。号码只来自 `contactSnapshot.channelType = 'whatsapp'` 时的 `channelValue`（已是不带 + 的 E.164 数字）。老板选的是微信，就不显示。
   - 两个都没有时不显示按钮行。订座本身不受影响，客人在表单里留电话，由老板联系客人。
   - 已核实：欧邻联系方式唯一来源是 `Listing.contactSnapshot`（`packages/validation/src/contact-snapshot.ts`），`channelType` 只能在 `wechat` / `whatsapp` 二选一；店铺资料里**没有**对外的 email 字段。本期不改这个结构。
3. **订座选择：人数 / 日期 / 时间压成顶部一行**（参照 Google 原生订座和 TheFork 的格式），一进页面就有默认值，首屏能看到联系方式表单：
   - 顶部一行三个按钮：`2 位 ▾`、`今天 12/18 ▾`、`19:30 ▾`。默认人数 2；默认日期为最近一个可订日；默认时间为当天最接近 19:30 的可订时段。
   - **人数**：点开底部面板，− / + 步进器，也可直接输入，范围 1～99。**不设拦截上限**：人数 ≥ `largePartyHintSize` 时只提示「大桌请求同样可以提交，餐厅会联系您确认座位安排」，照样能提交。大桌最需要老板亲自确认，不应挡在门外。
   - **日期**：点开底部面板，上面是快捷按钮「今天 / 明天 / 本周六 / 本周日」，下面是月历，可往后翻 `bookingWindowDays` 天。休息日、已过去的日子、当天已无可订时段的日子划线置灰，不可选。选完面板自动关闭；原来选的时间在新日期仍可订就保留，否则改选最接近 19:30 的时段。
   - **时间**：三个按钮下面是当天时段的横向滑条，选中的一档滚到中间；点「时间」按钮也可在底部面板里看全部时段。时段按**所选那一天**的 `Listing.hours` 生成：每个营业段从开门起每 `slotIntervalMinutes` 一档，最后一档为打烊前 `lastSlotBeforeCloseMinutes`；分两段营业的店分两组（横条里用分隔线隔开）。当天已过的时段不显示。时区固定按门店 `timezone`，不用客户端时区。下方提示「想订的时间不在列表里，请写在备注里」。
   - 不写死「午餐 / 晚餐」分组，也不写死固定天数的日期横条：每家店营业时间不同，有的周末不间断营业。
4. **联系方式表单**：姓名、电话（必填，默认 `+351`，提示「请留可接电话 / WhatsApp 的号码」）、邮箱（选填）、备注（选填）；底部隐私说明 + Turnstile 人机校验（欧邻已接入：`apps/api/src/auth/turnstile/turnstile-verifier.ts` + web 端 `NEXT_PUBLIC_TURNSTILE_SITE_KEY`，直接复用）。提交栏固定在底部，上方显示摘要（如「2 位 · 12月20日 周六 19:30」）；未选时间时按钮不可点。
5. **提交后**：显示「已收到您的订座请求，餐厅会通过电话或 WhatsApp 联系您确认座位」，列出人数、时间、客人留的电话，以及「再提交一个请求」。**全程不出现「已预订 / 已确认」字样**。联系餐厅用顶部店铺卡片的快捷按钮，页面里不再放第二组。

---

## 4. 通知老板（提交即发，无定时任务）

- **通知接收人（已拍板）**：第一版只通知一人，即店铺作者 `Listing.authorId`（见 §6 第 4 条）。
- **开通前提：接收人必须有已验证邮箱（已拍板）**：
  - 已核实：欧邻发布店铺只要求昵称 + 已验证手机（`apps/api/src/auth/publish-gate.ts`），不要求邮箱，`User.email` 可为空。邮箱注册（点确认链接后验证）、Google 登录、Microsoft 登录（个人账号或域名已验证）会带邮箱；**微信登录（小程序 / 扫码）没有邮箱**。已有账号补邮箱的唯一途径是网页版「账号安全」绑定 Google / Microsoft（`apps/web/src/components/account/account-security.tsx`），原来没有邮箱的会写入对方邮箱并算已验证；没有「填邮箱 + 点链接验证」或改邮箱的功能。
  - 做法：开通时要求老板账号有已验证邮箱，没有的现场在「账号安全」绑定 Google 或 Microsoft。**不新增**绑定邮箱功能。
  - 平台后台开通接口做硬校验：作者 `User.email` 为空或 `emailVerifiedAt` 为空时拒绝开通，提示「请先让老板在账号安全里绑定 Google / Microsoft」。
- 客人提交成功的同一次请求里，向接收人**并行**发出：

  | 渠道 | 默认 | 发到哪 | 开关 |
  |:---|:---|:---|:---|
  | **邮件** | **开** | 接收人的 `User.email`（需已验证 `emailVerifiedAt`） | 始终发 |
  | **PWA Web Push** | **开** | 接收人已订阅的设备 | 默认开启；设备要先订阅：老板在手机上点「开启预订通知」 |
  | **短信** | 关 | 接收人的 `User.phone`，走欧邻现有 Bird 短信（`apps/api/src/sms`） | **欧邻平台后台（`apps/admin`）勾选 `smsEnabled` 才发**，商家端不能改；受单店 `smsDailyLimit` 约束，超限当天不再发短信 |

- **PWA 推送**用 `web-push`（**已批准新增依赖**），后端生成 VAPID 密钥对；`apps/web/public/sw.js` 补 `push` 和 `notificationclick` 监听。

- **邮件**：走欧邻现有邮件模块（Resend，`apps/api/src/email`），模板加在 `email-templates.ts`。新增 `EmailKind.RESERVATION_REQUEST` 和独立的 `EmailBudget.RESERVATION`，不占注册 / 重置密码的发送额度。
  - **必须绕开现有的单邮箱限频**：`email-send-guard.ts` 的 `EMAIL_CAPS` 是按收件邮箱、跨所有邮件类型计数的（60 秒冷却、每小时 3 封、每天 5 封）。不改的话，老板一天第 6 个预订请求就收不到邮件，60 秒内两个请求第二封也会被拦。
  - 做法：`RESERVATION_REQUEST` 加入 `CAP_EXEMPT`；同时 `checkCaps` 只统计账号类邮件（注册 / 重置密码），不统计预订邮件。否则预订邮件多了，老板当天反而收不到重置密码邮件。预订邮件改由单店上限 `emailDailyLimit` 管。
  - **上限默认值**：单店每天 50 封；平台每天 `RESERVATION` 总预算 2000 封（与现有 SIGNUP 1500、RESET 500 同量级）。
- **短信上限**：单店每天默认 20 条。欧邻短信全局预算 `SMS_DAILY_BUDGET_TOTAL`（默认 1000）是和登录验证码共用的，预订短信也从里面扣；单店上限保证不会被一家店刷光，影响别人收验证码。
- **超过上限时**：该渠道当天不再发，其他渠道照发；预订照常保存，在老板后台列表里一定看得到。邮件内容可以完整：人数、日期时段、客人姓名、电话、邮箱、备注、后台订单链接，加一键 WhatsApp（`wa.me`）和拨号链接。
- **所有渠道都在返回响应前完成**：欧邻 API 跑在 Vercel serverless 上（`apps/api/src/vercel.ts`），响应返回后的后台工作会被冻结，所以用 `Promise.allSettled` 加超时等发送结果，或用 `waitUntil`。任一路失败不影响客人提交成功，失败记日志。
- **语言按接收人设置**（邮件和短信共用）：唯一来源是欧邻已有的 `User.localePreference`（默认 `zh-CN`，注册时写入）。解析复用现有 `resolveEmailLocale`（zh-CN / en / pt-PT，未知按 zh-CN），不在 `BookingConfig` 另加语言字段。
  - **后台可改**：平台后台开通门店、添加接收人时可设置该账号的语言；商家在自己的账号设置里也可改。目前没有找到编辑这个字段的界面，需要新增。
- **短信内容**（开启时）：人数、日期时段、客人姓名和电话、后台订单短链。
  - 中文示例：`【欧邻订座】8人 12/20 19:30 Maria +351912345678 详情 <短链>`
  - **长度上限 2 段**：含中文的短信按 UCS-2 计费，单条 70 字符、分段每段 67 字符；纯葡语 / 英语单条 160 字符、分段每段 153 字符（葡语模板要避开 ã / õ / ê 等不在 GSM-7 字符集里的字母，否则整条会按 UCS-2 计费）。备注不进短信，只在邮件和后台看；客人姓名过长时截断。
- **没有复推、没有升级**：一次发完就是全部。
- **iOS**：PWA 推送需要「添加到主屏幕」后从桌面打开再开通知。
- **开通 SOP**：现场发一封测试邮件，确认老板收到（并检查没进垃圾箱）；现场在老板手机上开启 PWA 通知并点测试响铃；勾选了短信的门店再收一条测试短信。都通过才算交付。

---

## 5. 老板端（欧邻 Web / PWA）

- 预订列表：按日期分组，新请求置顶并显示红点。
- 每条一键操作：
  - **WhatsApp**：`https://wa.me/{E164}?text=…`，按客人语言（pt / en / zh）预填确认或沟通话术
  - **拨号**：`tel:{guestPhone}`
- 沟通后标记状态：`NEW`（新请求）→ `CONFIRMED`（已联系 / 已确认）或 `DECLINED`（已婉拒）。可写一条商家备注，例如「改到 20:00」。
- 门店设置：暂停接单开关、时段间隔、最后一档离打烊多久、可提前多少天订、几人以上提示大桌（字段见 §6）。

---

## 6. 数据模型（欧邻 `prisma/schema.prisma` 新增）

1. **`BookingConfig`**（1:1 `Listing`；**由平台后台创建**，存在即表示已开通）
   - `listingId` (unique)、`slug` (unique，永久固定)
   - `accepting` (bool，老板暂停开关)、`timezone` (默认 `Europe/Lisbon`)
   - `slotIntervalMinutes` (默认 30)、`lastSlotBeforeCloseMinutes` (默认 60，每个营业段最后一档离打烊的分钟数)、`bookingWindowDays` (默认 90，可往后订多少天)
   - `largePartyHintSize` (默认 9，人数 ≥ 此值时提示「餐厅会联系确认座位安排」，**只提示不拦截**；人数校验范围固定 1～99)
   - `emailDailyLimit`（默认 `50`，单店每日预订邮件上限）
   - `smsEnabled`（默认 `false`，**仅欧邻平台后台可勾选**）、`smsDailyLimit`（默认 `20`，单店每日通知短信上限，仅 `smsEnabled` 时生效，也只由平台后台修改）
   - 营业时间直接读 `Listing.hours`，不另存
2. **`Reservation`**
   - `bookingConfigId`、`date`（门店当地日期）、`slotTime`（`HH:mm`）、`partySize`
   - `guestName`、`guestPhone`（E.164）、`guestEmail?`、`guestLocale`、`guestNote?`
   - `status`（`NEW` | `CONFIRMED` | `DECLINED`）、`merchantNote?`、`handledByUserId?`、`handledAt?`
   - `source`（`GOOGLE_LINK` | `OULIN_WEB` | `OULIN_MINI`）
   - 索引：`(bookingConfigId, date)`、`(status, createdAt)`、`(guestPhone, bookingConfigId)`
3. **`PushSubscription`**：`userId`、`endpoint` (unique)、`p256dh`、`auth`、`lastUsedAt`；推送返回 404 / 410 时删除。
4. **通知接收人**：
   - **现状（已核实）**：欧邻没有「用户 ↔ listing」成员 / 认领表（`Listing` 之后那个模型是活动报名 `FestivalInterest`，不相关）。店铺归属的唯一来源是 `Listing.authorId`，写权限判定在 `apps/api/src/listings/listing-owner.ts`（`authorId !== userId` 即拒绝）。`UserRole` 是平台角色（USER / MODERATOR / ADMIN / SUPER_ADMIN），不是商家角色。目前没有转移作者的功能。
   - **第一版（已拍板）**：只通知 `Listing.authorId` 一人，不新建表。
   - **需要多人时**：新增**通用**的 `ListingMember(listingId, userId, role)`，作为欧邻唯一的店铺成员表，订座只读它；不建订座专用的 `BookingStaff`，免得以后别的功能再造一套。
   - **风险**：如果 BUSINESS 卡片是平台代发的，`authorId` 就不是老板本人。开通时要么请老板自己发布卡片，要么新增「平台把作者转给老板」的后台操作。

---

## 7. API（NestJS `apps/api/src/reservations`）

| 归属 | 方法与路径 | 说明 |
|:---|:---|:---|
| Admin | `POST /api/v1/admin/listings/:listingId/booking-config` | 开通、分配 slug；勾选短信 `smsEnabled`、设邮件 / 短信单店上限。作者无已验证邮箱时拒绝开通（见 §4） |
| Public | `GET /api/v1/public/reserve/:slug` | 店铺信息、联系快捷方式（按 §3 第 2 条规则，可能为空）、营业时间与订座参数（可选日期时段） |
| Public | `POST /api/v1/public/reserve/:slug` | 提交请求（Turnstile + 限流） |
| Merchant | `GET /api/v1/merchant/reservations` | 列表 |
| Merchant | `PATCH /api/v1/merchant/reservations/:id` | 改状态 / 写备注 |
| Merchant | `PATCH /api/v1/merchant/booking-config/:listingId` | 暂停开关、时段间隔、最后一档离打烊、可提前天数、大桌提示人数（不含短信与发送上限） |
| Push | `POST` / `DELETE /api/v1/push/subscriptions`，`POST /api/v1/push/test` | 订阅、注销、测试响铃 |

权限：商家接口只返回自己有权限的门店的数据；客人 PII 只对该店通知接收人可见。

---

## 8. 底线（不可删）

1. **防刷**：Turnstile + 按 IP / 手机号 / 门店限流（如同号同店同日 ≤ 2 条）。否则假单会刷爆老板的通知。
2. **隐私（GDPR）**：表单写明数据用途并链接隐私政策；预订 PII 保留 90 天后脱敏（保留人数、时段、来源）。**不用定时任务**：每次该店有新提交时，在同一事务里顺手脱敏本店超过 90 天的记录。
3. **通知送达**：按 §4 的开通 SOP，测试邮件（及已开启的 PWA / 短信）实测收到，才算交付。

---

## 9. 待确认（开工前）

1. ~~欧邻是否已有成员模型~~ **已查清并拍板**：没有成员表；第一版只通知店铺作者一人（见 §6 第 4 条）。
2. 通知接收人必须有已验证的 `User.email`；勾选短信的门店还需 `User.phone`。**已拍板**：没有已验证邮箱的老板（如微信登录）开通时绑定 Google / Microsoft，后台开通接口硬校验，不新增绑定邮箱功能（见 §4）；默认邮件 + PWA；短信由欧邻平台后台勾选，商家端不能改；上限默认值单店每天邮件 50、短信 20，平台预订邮件每天 2000（见 §4）。
3. ~~新依赖~~ **已拍板**：同意新增 `web-push`；Turnstile 欧邻已接入，直接复用（见 §3）。
4. ~~短链与 `next-intl` 是否冲突~~ **已查清**：
   - 现状：`apps/web/src/i18n/routing.ts` 设了 `localePrefix: 'always'`，所有页面都在 `app/[locale]/` 下，`proxy.ts` 的 matcher 只匹配 `/`、`/(zh-CN|pt-PT|en)/:path*`、`/api/v1/:path*`。所以现在访问不带语言前缀的 `/r/{slug}/reserve` 会 **404**。
   - 做法：页面放在 `app/[locale]/r/[slug]/reserve/page.tsx`，`proxy.ts` 的 matcher 加 `'/r/:path*'`。next-intl 中间件会把不带前缀的 `/r/...` 按浏览器语言（`Accept-Language` / cookie，`localeDetection` 默认开启）重定向到 `/{locale}/r/...`。贴进 Google 的仍是短链 `https://<欧邻域名>/r/{slug}/reserve`，不用另写路由处理器。
   - 改掉之前「不 302、直接渲染」的建议：直接渲染要在 `[locale]` 外另建一套布局和多语言加载，等于两套页面树；用一次重定向更简单。
   - 未实测：上面的重定向行为按 next-intl 文档推断，开发时要实际验证一次。
5. ~~Washoku Sushi 现有的 DISH / DIG IN 原生订座~~ **已拍板：不处理**，与我们的链接并存。原生按钮仍归 DISH / DIG IN，我们的链接是信息列表里的「订座」一行（见 §2）。
6. ~~公开只读菜单页的价格与路由~~ **已拍板**：路由 `/{slug}/m`；顶部显示套餐价，单点菜显示原价，套餐内的菜不显示单价（见 §11.2）。时段：显示全天菜品并标注时段。

---

## 10. 以后（不在本期）

- **Reserve with Google 原生订座**（在 Google 内直接选人数和时段）：需要申请成为 Actions Center 合作伙伴（填意向表，官方称上线流程通常 12～16 周，且不保证通过），每天推商户 / 服务 / 空位 Feed，并实现预订服务器接口。Google 允许「需商家确认」的预订，但要求提供实时可订时段。本方案的人数 + 时段 + 待老板确认语义与它兼容，届时在同一张 `Reservation` 表上加适配层即可。如需推进，可在本期开发时并行提交意向表。
- **点餐系统联动**：有需求时，再做单向展示「今日已确认预订」；开台仍走点餐系统现有入口。

---

## 11. Google 商家资料的其他几行（菜单 / 网站 / 评价）

Google 店铺详情里的「订座」「菜单」「网站」三行，都是店主在 Google Business Profile 后台填的链接（店主也可把我们加为商家资料管理员，由我们代填）。「评价」「人均价格」是 Google 用户自己写和报告的，不是链接。

### 11.1 每行填什么

| Google 上那一行 | 用点餐系统的云端门店 | 用点餐系统的本地部署（`on_prem`）门店 | 只入驻欧邻的门店 |
|:---|:---|:---|:---|
| **订座** | 欧邻 `/r/{slug}/reserve` | 同左 | 同左 |
| **菜单** | 点餐系统**公开只读菜单页**（§11.2） | 门店电脑不在公网，链接不到：先填店里已有的菜单链接，或不填 | 店里已有的菜单（网站 / PDF / IG），没有就不填 |
| **网站** | 店自己的网站；没有就填欧邻店铺页 | 同左 | 同左 |

一家用点餐系统的云端门店，订座行显示欧邻域名，菜单行显示点餐系统域名。两个域名不同，但每类数据只有一份来源。

### 11.2 公开只读菜单页（`restaurant-ordering`）

- **现状（已核实）**：没有公开菜单页。`/{slug}/menu` 要求桌台会话，没有就 `notFound()`；`/preview/storefront-menu` 只用 `buildCustomerStorefrontPreviewModel` 的写死假数据，不是真实门店数据。
- **菜单只在点餐系统维护一份**：菜名三语、照片、价格、时段、上下架都在点餐系统。欧邻**不做**菜单编辑器，否则会出现第二份菜单。
- **页面组成**：沿用现有客人菜单组件 `CustomerStorefrontBand`、`CustomerMenuCategoryNav`、`MenuItemCard`，目录过滤沿用 `resolveCustomerMenuCatalogView`，菜名沿用 `resolveMenuItemLocalizedName`，图片沿用 `resolveMenuImageThumbDisplayUrl`。去掉加号、购物车、下单、地理围栏，不需要开台。
- **路由（已拍板）**：新建独立只读路由 `/{slug}/m`。不让 `/{slug}/menu` 在没有桌台时切换成只读模式，避免一个页面混两种模式。
- **价格（已拍板）**：自助餐店的菜价随桌台套餐而变，所以顶部显示套餐价格，单点菜显示原价，套餐内的菜不显示单价。
- **时段（已拍板）**：显示全天菜品，有时段限制的菜标注供应时段；不按「此刻」过滤。理由：从 Google 点进来的客人多是提前看菜单准备订座。
  - **数据（已核实）**：时段限制存在 `menu_items.blocked_availability`（黑名单，`[{calendar_kind: weekday|weekend|holiday, time_slot_id}]`，空 = 全时段供应）；自助餐套餐可在 `menu_item_buffet_prices.blocked_availability` 覆盖。
  - **不过滤**：`resolveCustomerMenuCatalogView` 传 `menuAvailability: null`，`isMenuItemServedInAvailability` 遇到空上下文直接返回「供应」（已核实）。不在页面里另写一套时段过滤。
  - **标注**：`blocked_availability` 为空的菜不标；非空的菜由黑名单反推「供应时段 × 工作日 / 周末 / 节假日」，时段名读 `buffet_time_slots`。反推逻辑放在 `lib/menu-time-slot.ts` 现有时段工具旁，不另写一份。
  - 公开页没有套餐上下文，套餐级覆盖（`menu_item_buffet_prices.blocked_availability`）不参与标注，只按菜品本身的黑名单。
- **`on_prem` 门店**：门店电脑不在公网，本期不提供公开菜单；如需要，以后再评估同步到云端。

### 11.3 评价（可选，后做）

- 评价是 Google 用户写的，所有店铺都有，与是否挂链接无关；我们只能引导客人去写。
- 可在门店设置里加一个「Google 评价链接」（店主在 Google 商家后台生成），显示在结账完成页的反馈区或订座提交成功页。
- **Google 政策红线**：
  - 不能用折扣、赠品换评价；
  - 不能只引导满意的客人（例如先内部打分，高分才显示 Google 链接）。链接必须对所有客人一视同仁地显示。
