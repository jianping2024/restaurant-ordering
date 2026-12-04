# 本次改动业务场景测试报告：店面默认封面动效

## 1. 本次修改

- **修改内容**：为未上传自定义封面时展示的默认封面图（`/storefront/default-cover.jpg`）添加纯 CSS GPU 合成呼吸动效（「缓推漫游 `mesa-storefront-ken-burns` + 暖金微光扫过 `mesa-storefront-gloss-sweep`」），并在 `prefers-reduced-motion: reduce` 下自动静止降级。
- **涉及文件**：
  - `apps/web/src/lib/restaurant-storefront-image.ts`（新增单一动效判定函数 `storefrontDefaultCoverMotionClass`）
  - `apps/web/src/app/globals.css`（新增 `.mesa-storefront-default-cover` 动效与无障碍降级规则）
  - `apps/web/src/components/menu/CustomerStorefrontBand.tsx`（顾客端店面横幅容器挂载）
  - `apps/web/src/components/dashboard/RestaurantStorefrontSettingsSection.tsx`（后台设置页封面预览容器补齐 `relative block` 并挂载）
  - `apps/web/src/lib/restaurant-storefront-image.test.ts`（补充 `storefrontDefaultCoverMotionClass` 单元测试）
- **涉及角色与终端**：店长/管理员（后台餐厅设置页桌面端）、堂食顾客（扫码点餐页手机窄屏 & 桌面宽屏，明/暗主题）。

## 2. 核心业务规则（不变量）

1. **唯一默认图触发**：仅当封面解析结果为 `DEFAULT_STOREFRONT_COVER_URL`（`/storefront/default-cover.jpg`）时挂载 `.mesa-storefront-default-cover`；商家自行上传的封面图及 Logo 永不挂载该类，保持静态不裁切招牌/文字。【已实现】【已验证】
2. **单一真源判定**：两处渲染面均调用 `storefrontDefaultCoverMotionClass(displayUrl)`，无独立 `isDefaultCover` 字段或组件内重复字符串比较。【已实现】【已验证】
3. **不破坏既有布局与交互**：设置页上传/清除流程、顾客页 `-mt-10` 叠层卡片覆盖、视口横向不溢出（`scrollWidth <= innerWidth`）及背景梯度遮罩保持原样。【已实现】【已验证】
4. **无障碍降级**：系统开启 `prefers-reduced-motion: reduce` 时，图片关键帧 `animationName` 为 `none`、扫光伪元素 `display: none`。【已实现】【已验证】

## 3. 详细测试场景

### 覆盖维度评估

- **正常流程**：覆盖默认图显示、上传自定义图切换静态、清除恢复默认动效，覆盖后台与顾客端双端。
- **操作顺序**：覆盖「先看顾客端默认态 → 后台上传覆盖 → 顾客端立即切静态 → 后台清除 → 顾客端恢复默认动效」。
- **多用户并发 / 本地与服务端状态**：本次不涉及并发写库竞争或草稿合并，封面状态仍沿用既有 `POST /api/restaurants/[slug]/storefront-image` 与 `restaurants.cover_url` 实时落库结果。
- **状态转换**：覆盖 `cover_url = null` ↔ `cover_url = /storage/...` 双向切换时的样式类同步切换。
- **边界与组合**：覆盖手机端 `390x844` 与桌面端 `1280x800` 横纵比差异、明/暗主题切换（`light` / `dark`）、`prefers-reduced-motion: reduce` 开关。
- **异常与重试**：本次未改动上传/删除 API 与错误处理；仍检查无控制台报错及 `storefront-image` 上传/清除返回 `200`。
- **历史数据 / 权限与跨角色 / 回归**：未设置封面的既有门店自动获得默认动效；已设置自定义封面的门店及示例预览页（使用 `/landing/proof/p3.jpg`）保持静态无回归。

### 可复现场景

**场景 1：未上传封面时，后台设置预览与顾客店面横幅同步展示默认封面动效**
- **前置状态**：门店 `lucky-tea-mulcs62n` 的 `restaurants.cover_url` 为空（默认封面），且存在营业时间/介绍/店名使店面信息带展示。
- **操作过程**：
  1. 店长账号 `luckytea@gmail.com` 在桌面端登录 `http://localhost:3002/auth/login` 并打开 `/dashboard/r/lucky-tea-mulcs62n/settings`。
  2. 顾客终端分别在 `390x844` 与 `1280x800` 下打开 `/lucky-tea-mulcs62n/menu?table_id=1153ab6f-5f3d-48f2-bdab-68cccb4c57ae`，并切换明/暗主题。
- **预期结果**：两处封面均显示 `/storefront/default-cover.jpg`，容器含 `.mesa-storefront-default-cover`（`position: relative; overflow: hidden; isolation: isolate`），`img` 运行 `mesa-storefront-ken-burns`（18s），`::after` 运行 `mesa-storefront-gloss-sweep`（9s），卡片 `-mt-10` 叠层无错位，页面无横向滚动条。
- **数据验证**：间隔 1.2s 前后读取 `transform` 与 `opacity`，确认 `matrix` 与透明度实际推进；桌面与手机端 `scrollWidth <= innerWidth`。
- **异常恢复**：若用户系统开启减少动态效果，动效自动停用并保持静态底图。

**场景 2：上传自定义封面后动效停止，清除后立即恢复默认动效**
- **前置状态**：承接场景 1，设置页当前展示默认封面。
- **操作过程**：
  1. 店长在设置页「封面图」上传 `custom-cover.jpg`（触发 `POST /api/restaurants/lucky-tea-mulcs62n/storefront-image`）。
  2. 在顾客端重新打开/刷新 `/lucky-tea-mulcs62n/menu?table_id=1153ab6f-5f3d-48f2-bdab-68cccb4c57ae` 查看封面。
  3. 店长回到设置页点击封面旁「清除」按钮，再刷新顾客端菜单页确认。
- **预期结果**：上传后预览与顾客端均显示 `/storage/...` 实拍图且移除 `.mesa-storefront-default-cover`；点击「清除」后两端均回退为 `/storefront/default-cover.jpg` 并重新挂载 `.mesa-storefront-default-cover`。
- **数据验证**：上传与清除接口均返回 HTTP `200`（`url` 为新路径 / `null`），门店最终恢复到默认封面态。
- **异常恢复**：上传接口失败时沿用既有错误提示，不误切 URL。

**场景 3：系统开启减少动态效果（`prefers-reduced-motion: reduce`）降级**
- **前置状态**：浏览器处于 `prefers-reduced-motion: reduce` 媒体特性，访问顾客端（手机/桌面）及后台设置页默认封面。
- **操作过程**：开启媒体特性模拟后检查 `getComputedStyle(img)` 与 `getComputedStyle(container, '::after')`。
- **预期结果**：`img` 的 `animationName` 与 `transform` 均为 `none`，`::after` 为 `display: none`，画面完全静止且无白边/裁切异常。
- **数据验证**：三组视口/页面检查结果均命中降级规则。

## 4. 实际测试结果

- 单元测试 `node --import tsx --test src/lib/restaurant-storefront-image.test.ts`（3/3 用例通过）：【已验证】
- 浏览器真实点击 UAT（`browser` 子代理操作 `http://localhost:3002`：登录 → 设置页默认封面检查 → 上传 `custom-cover.jpg` → 顾客端自定义封面静态校验 → 设置页点「清除」→ 顾客端手机/桌面及明暗主题恢复默认动效校验，无控制台报错）：【已验证】
- 无头 Chrome CDP 计算样式与动态帧验证（`verify-css-animations.mjs` 实测 `guestMobile 390x844` / `guestDesktop 1280x800` / `settingsDesktop 1280x800` 的 `animationName`、1.2s 位移/透明度变化、`scrollWidth <= innerWidth` 及 `prefers-reduced-motion: reduce` 降级）：【已验证】

## 5. 风险与待确认

- 无阻断性问题；测试过程已将门店 `lucky-tea-mulcs62n` 恢复为测试前的默认封面状态。
- 本次未执行 `git commit` / 合入 `main`，待确认交付方式后再按流程收尾。
