# 本次改动业务场景测试报告：顾客端 GPS 定位下单/送厨流程优化与缓存修复

日期：2026-12-04  
分支：`fix/guest-geo-order-flow`  
UAT 基址：`http://localhost:3005` / `http://uat.localhost:3005`（`MESA_NEXT_DIST_DIR=.next-uat`）

## 1. 本次修改

- **内容：**
  1. **进页不拦浏览、下单/送厨时校验（外带豁免）：** 移除进页整页遮挡组件 `CustomerGeoMenuAccessGate`；菜单秒开，改为在堂食顾客点击「去下单」或寿司「确认送厨」时校验位置（`takeaway` 外带桌与员工代点 `waiter_flow` 前后端同步豁免）；已获浏览器定位授权的手机进页时后台静默预热缓存（绝不弹框）。
  2. **重构定位策略消除 28 秒死等：** 唯一入口 `getBrowserPositionForGeoFence` 请求前先预查 `permissions.query`，已拒绝 0ms 直接返回；遭遇 `PERMISSION_DENIED`（`code === 1`）立即终止，绝不重复发第二次定位请求；顾客端优先用快速粗定位（4s），在范围内 1 秒内直接放行，仅超距或失败才用高精度 GPS（5s）复核；距离严格按设定 `order_radius_meters` 判定，不算误差容差。
  3. **交互式定位引导弹窗与切回自动复检：** 新增唯一 `CustomerGeoPromptModal`，替代一闪而过的 Toast 与无按钮死屏；支持手势点击重试（未永久拒接时可重弹授权框）、按 UA 自动区分 `ios_safari` / `ios_other` / `android_chrome` / `wechat` / `other` 展示 3 步开启教程、并监听 `visibilitychange` / `pageshow` / `focus` / `Permissions API onchange` 在切回页面时自动重测并续提订单。
  4. **修复 PWA 缓存导致刷新拿旧设置：** `shell-sw.ts` 对动态顾客导航（`/{slug}/menu`、`/{slug}/bill`）改用 `networkFirst`，确保后台关闭围栏或调整范围后顾客首次刷新立即生效；后台 `SettingsForm` 取当前位置细分权限被拒提示 `geoLocateDenied`。
- **涉及文件：**
  - `apps/web/src/lib/browser-geolocation.ts`、`apps/web/src/lib/customer-geo-order.ts`、`apps/web/src/lib/customer-geo-menu-access.ts`、`apps/web/src/lib/customer-geo-platform.ts`
  - `apps/web/src/components/menu/CustomerGeoPromptModal.tsx`、`apps/web/src/components/menu/MenuPage.tsx`、`apps/web/src/components/menu/MenuOrderingController.tsx`、`apps/web/src/components/menu/sushi/SushiMenuPage.tsx`、`apps/web/src/components/menu/sushi/SushiRoundReviewDrawer.tsx`（已删除 `CustomerGeoMenuAccessGate.tsx`）
  - `apps/web/src/lib/menu-order-submit.ts`、`apps/web/src/lib/order-submit-gate.ts`、`apps/web/src/app/api/restaurants/[slug]/orders/append/route.ts`、`apps/web/src/app/api/restaurants/[slug]/table-order-round/submit-request/route.ts`
  - `apps/web/src/lib/pwa/shell-sw.ts`、`apps/web/src/components/dashboard/SettingsForm.tsx`、`apps/web/src/lib/geo-distance.ts`、`apps/web/src/lib/i18n/menu-page-messages.ts`、`apps/web/src/lib/i18n/messages.ts`
- **角色 / 页面：** 堂食顾客扫码点餐（经典/寿司）、外带顾客点餐、服务员代点、店主设置页面。

---

## 2. 核心业务规则（不变量）

1. 【本次新增】开启门店定位限制后，顾客进入 `/{slug}/menu` 始终可正常浏览菜单，不再被整页遮挡。
2. 【本次新增】仅**堂食非员工流**在提交订单（`/orders/append`）及寿司送厨（`/table-order-round/submit-request`）时强制校验定位；`takeaway` 外带桌与 `waiter_flow` 前后端均豁免。
3. 【本次新增】未开台桌即便在围栏外无定位请求下单，服务端先校验开台门禁返回 `buffet_required`（403），不会先暴露/误判为 `location_required`。
4. 【已实现】`distanceMeters` 严格按后台设定 `order_radius_meters` 比对（不算误差容差）；本地调试域名 `localhost` / `127.0.0.1` / `::1` 保持 dev bypass，非该白名单的域名（如 `uat.localhost` 与生产域名）严格拦截。
5. 【本次新增】遇到 `PERMISSION_DENIED` 立即中止，绝不二次调用 `getCurrentPosition`；服务端返回 `location_too_far` / `location_required` 时必须清空前端 90s 缓存 `warmGeoSnapshot`，防止重试继续用旧坐标死循环。
6. 【本次新增】`/{slug}/menu` 与 `/{slug}/bill` HTML 导航在 Service Worker 中必须走 `networkFirst`，保证后台改定位配置后顾客首次刷新即生效。

---

## 3. 详细测试场景

### 场景 1：堂食开定位后进页秒开菜单 + 提交付费单失败弹引导弹窗（正常流 + 异常恢复）

- **前置状态：** 餐厅 `restaurant-mohnrib5` 开启 GPS 限制（`38.720000, -9.140000`，半径 `500m`）；桌台 `A-18` 已开堂食；浏览器访问 `http://uat.localhost:3005`（非 bypass 域名），定位不可用/被拒。
- **操作过程：**
  1. 顾客打开 `A-18` 菜单页并关闭开屏引导。
  2. 添加付费菜品 `206 Chá Lemon Balm`（`€1.95`），打开购物车点击 `Enviar pedido`。
  3. 在弹出的 `CustomerGeoPromptModal` 中点击 `Verificar localizacao novamente`，观察按钮加载态与恢复，再点击 `Fechar`。
- **预期结果：**
  - 进页直接渲染完整菜单（无全屏拦截）；
  - 点击提交后按钮短暂禁用转圈（≤9s），随后弹出交互引导弹窗（不发送 `/orders/append`）；
  - 点击重试按钮可正常再次发起定位且不卡死，点关闭回到购物车。
- **数据验证：** 网络无 `POST .../orders/append` 请求，服务端无错误写入。
- **异常恢复：** 允许定位或在设置关闭围栏后可重新提交。

### 场景 2：寿司模式免费轮次点击「确认送厨」触发中文引导弹窗（操作顺序 + 多语言）

- **前置状态：** 餐厅开启围栏；桌台 `A-17` 已开堂食；前端切换语言为 `简体中文`。
- **操作过程：**
  1. 顾客在 `A-17` 菜单添加免费菜品 `504 Vinho De Casa 750ml`（`免费`）并点击 `加入本轮`。
  2. 打开 `本轮核单`，点击 `送厨 · 1 道` → `确认送厨`。
- **预期结果：**
  - 加入未送厨的桌台轮次成功（`200`）；
  - 点击 `确认送厨` 时校验定位，失败后关闭确认框并弹出中文 `CustomerGeoPromptModal`（「需要确认您在店内」/「重新定位并下单」/「关闭」），不发送 `submit-request`。
- **数据验证：** 轮次仍停留在 `collecting` 状态，未送出厨房。

### 场景 3：外带桌（`takeaway`）前后端均免定位校验（边界与跨通道）

- **前置状态：** 餐厅开启围栏；桌台 `A-20` 属于外带分组（`ordering_channel = takeaway`）。
- **操作过程：**
  1. 浏览器访问 `http://uat.localhost:3005/restaurant-mohnrib5/menu?table_id=16ec68aa-...`；
  2. 加购 `101 Blue Lagoonx` 点提交；
  3. 同步用 API 不带 `latitude/longitude` 向 `A-20` 调用 `POST .../orders/append`。
- **预期结果：** 浏览器直接发出 `orders/append` 并收到 `200`，无定位弹窗、底栏出现 `✓ Pedido enviado!`；API 不带坐标也返回 `200`。
- **数据验证：** 订单成功追加（UAT 后已通过 `decrement-item` 清理还原 `A-20` 原金额 €18）。

### 场景 4：后台关闭围栏后，顾客点餐页首次刷新即放行（本地缓存与服务端一致性）

- **前置状态：** `A-17` 上一步刚被定位拦截，本轮仍有 1 道免费菜待送厨。
- **操作过程：**
  1. 店主在 `/dashboard/r/restaurant-mohnrib5/settings` 取消勾选 `Exigir GPS do cliente para pedir` 并保存（`PATCH .../settings` 返回 `200`）。
  2. 顾客端回到 `A-17` 菜单页，执行一次页面刷新（`reload`），再次点击 `送厨 · 1 道` → `确认送厨`。
- **预期结果：** 首次刷新即拿到最新开关（SW 对菜单路由走 `networkFirst`），不再弹定位弹窗，`POST .../table-order-round/submit-request` 返回 `200` 进入 `pending_confirm`。

### 场景 5：服务端 `/orders/append` 与 `/table-order-round/submit-request` 距离与权限矩阵（安全 + 回归）

- **前置状态：** 餐厅开启围栏（`38.720000, -9.140000`，500m）；Host 为 `uat.localhost:3005`。
- **操作过程与预期：**
  1. 堂食无坐标 → `400 location_required`；
  2. 堂食超距（`38.73, -9.14`）→ `403 location_too_far`；
  3. 堂食范围内（`38.7201, -9.1401`）→ `200 ok`；
  4. 员工代点（`waiter_flow: true`）无坐标 → `200 ok`；
  5. 未开台桌 `A-17`（关闭状态下）无坐标 → `403 buffet_required`；
  6. 寿司 `submit-request` 无坐标 / 超距 / 范围内 → 分别 `400` / `403` / `200`。

### 场景 6：多用户并发、历史数据与真机原生弹窗（维度评估）

- **多用户并发：** 本次未改写 `orders/append` 幂等锁及 `table_order_round` 并发提交锁，各自维持既有一致性；`warmGeoSnapshot` 为单机内存缓存，不同手机互不干扰。
- **历史数据兼容：** 已有门店未存 `geo_order_restriction` 且有经纬度时仍沿用 `resolveActiveGeoOrderCoords` 兼容规则；仅在下单/送厨时按新流程执行。
- **真机原生权限状态流转（拒绝 → 去设置开启 → 切回自动续提）：**
  - 浏览器自动化环境无法完整模拟 iOS Safari「网站设置 / 定位服务」与 Android 系统级位置开关；切回自动复检和权限状态监听逻辑已覆盖，真机手测列为【未验证】。

---

## 4. 实际测试结果

| 项 | 标签 | 结果 |
|---|---|---|
| 单元测试（`browser-geolocation` / `customer-geo-order` / `customer-geo-menu-access` / `order-submit-gate` / `menu-order-submit` / `order-radius` / `shell-sw` / `geo-order-restriction`，共 48 项） | 【已验证】 | **pass** |
| 服务端 API 矩阵（堂食/寿司无坐标 400、超距 403、范围内 200；外带与员工代点 200；未开台 403；SW 脚本校验） | 【已验证】 | **pass** |
| UI：开启围栏后 `A-18` 进页秒开菜单 + 提交付费单弹定位引导弹窗 + 点击重试/关闭不卡死 | 【已验证】 | **pass** |
| UI：外带桌 `A-20` 无定位弹窗直接下单成功（`orders/append` 200） | 【已验证】 | **pass** |
| UI：中文界面下 `A-17` 寿司轮次送厨弹出中文定位引导弹窗 | 【已验证】 | **pass** |
| UI：后台关闭围栏后 `A-17` 首次刷新即直接送厨成功（200） | 【已验证】 | **pass** |
| UI：后台设置「使用当前位置」按钮加载与报错恢复 | 【已验证】 | **pass** |
| 真机 HTTPS 实测（iPhone Safari 拒绝 → 地址栏/系统设置开启 → 切回网页自动复检提交、Android Chrome、微信内置提示） | 【未验证】 | 待真机手测 |
| `lint` + `typecheck` + 店 id 来源检查（`gate.sh check`） | 【已验证】 | **pass** |
| 测后清理（关闭 `A-18`/`A-17`、作废 `A-20` 2 条测试菜、恢复 `restaurant-mohnrib5` 原始定位配置） | 【已验证】 | **pass** |

---

## 5. 风险与待确认

- 受苹果 iOS 与安卓浏览器安全限制，网页仍无法自动跳转系统定位设置或在用户点过永久拒绝后强行重弹原生权限框；目前通过「未锁死时支持点按钮重拉弹窗 + 记住拒绝后自动识别手机展示 3 步开启步骤 + 切回网页自动复检提交」做最大弥补，需真机实测确认各机型文案准确度。
- 上线前请避开门店开餐高峰期发版（因 SW 与版本号变更会触发 `WebAppBuildReconcile` 在线客端刷新）。
