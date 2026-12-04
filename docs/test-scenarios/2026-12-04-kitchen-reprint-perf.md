# 本次改动业务场景测试报告：后厨补打/备餐链路性能优化与交互解耦

## 1. 本次修改

- **内容**：
  1. **鉴权层并行收敛**：`staffSessionForSlug` 将 `loadAuthUserWithAdmin()` 与 `loadRestaurantRefBySlug()` 并行；`loadPrincipalForRestaurant` 将 `loadOwnedRestaurant()` 与 `loadStaffMembership()` 并行；并在 `StaffAuthContext` 透传 `user_email`，守住 `mintAuthorizedRestaurantId` 唯一铸造门禁。
  2. **非阻塞审计 + 消除 `getUserById` 回查**：`scheduleRecordAudit` 与 `scheduleStaffRecordAudit` 共用 `runBackgroundAudit` + `@vercel/functions` `waitUntil` 异步落库；`loadStaffAuditActor` 支持 `fallbackEmail`（店主/管理员直接取邮箱前缀，不再额外调 `auth.admin.getUserById`）；`/staff/kitchen/print`、`/prep`、`/serve` 移除请求关键路径上的 `await loadStaffAuditActor`。
  3. **共享备餐/补打入队重构**：`applyKitchenPrep` 与 `applyKitchenPrint` 共用 `loadKitchenStationActionContext` 一次 `Promise.all` 并行加载 `restaurants`、`orders`、`print_stations`、`menu_categories`、`menu_items`；透传已加载的上下文到 `enqueueStationTicketsForPrepSelection`，消除 `orders` 与 `restaurants` 二次查表；多桌客数通过 `resolveGuestCountsForStationTickets` 批量解析（含 `buffet_base` 时 0 次额外查询）；多桌小票通过 `insertStationTicketJobsBatch` 单次批量 `insert` 到 `print_jobs`；`/print` 与 `/prep` 输出 `Server-Timing` 响应头。
  4. **前端交互与防挂起**：`KitchenScreenBoard` 为 `postPrint` 接入 20s `kitchenPrepRequestSignal()` 超时保护，并将 `printBusyStationId` 升级为按档口独立的 `printBusyStationIds`；`KitchenStationPane` 解耦工作台与补打区锁定（重打期间工作台仍可勾选/划菜备餐，互不阻塞），并在补打按钮展示已选行数（如 `打印 · 2`）。
- **改动文件**：见分支 `perf/kitchen-print`（`.worktrees/perf-kitchen-print`）。
- **角色 / 页面 / 接口**：
  - 店主/后台管理员（`luckytea@gmail.com`）、前台员工（`qiantai1`）
  - 厨房大屏 `/{slug}/kitchen/{screenId}`（`lucky-tea-mulcs62n`「寿司前餐」）
  - `POST /api/restaurants/[slug]/staff/kitchen/print`、`prep`、`serve`
- **UAT base**：`http://localhost:3003`（干净源，`.next-uat`，隔离端口避开 `:3000`；`:3002` 早期阶段用于 API 预验与排查 PWA dev 静态块缓存）。

## 2. 核心业务规则

1. 【已实现】**先鉴权、后业务**：未通过 `staffAuthFromRequest` 的跨店/未登录请求直接 401，绝不提前读取业务表（`orders`/`print_stations`/`menu_items`）。
2. 【已实现】**重打只允许已备餐/已出餐行**：`pending` 返回 409 `item_not_prepped`，`buffet_base` 返回 400 `buffet_base_not_printable`，`done`/`voided` 拒绝，档口不匹配返回 `errors: ["station_mismatch"]`。
3. 【本次新增】**多桌原子入队**：单次勾选多桌重打/备餐共享一个唯一 `batch_id`（`prep:<uuid>`），按桌聚合成每桌 1 张票，通过单次 `print_jobs` 批量写入提交，不出现半批成功半批失败。
4. 【本次新增】**审计异步保活不阻塞主响应**：操作日志在请求返回后由 `waitUntil` 异步写入 `operation_logs`，店主使用已有 `user_email` 解析 `operator_name`。
5. 【本次新增】**前端工作台与补打区解耦**：补打请求仅锁定当前档口补打按钮及补打区复选框，不锁死工作台备餐；超时 20s 自动中止并提示失败，防止转圈卡死。

## 3. 详细测试场景

### 场景 1：补打区跨多桌复选 + 计数展示 + 批量入队打印（浏览器实点）
- **前置状态**：`lucky-tea-mulcs62n`「寿司前餐」手握档口下，`A-01`（1 道 `已出餐`）与 `A-03`（2 道 `已备餐`）处于补打区，且 `A-03` 另有 1 道 `uat-pending-2` 在工作台待备餐。
- **操作过程**：登录 `luckytea@gmail.com` 进入 `/lucky-tea-mulcs62n/kitchen/4afb6904-5b8a-4e80-b3e9-dc42ad2d3715` → 点开「已备餐/已出餐 · 3」→ 展开 `A-03 桌` 与 `A-01 桌` 各勾选 1 道 → 观察底部按钮文案 → 点击打印。
- **预期结果**：按钮显示 `打印 · 2`；点击后请求 `POST .../staff/kitchen/print` 返回 200 `{ ok: true, printed_tables: ["A-01", "A-03"] }`；弹出「已打印」提示，复选框清空，按钮恢复禁用「打印」。
- **数据验证**：`Server-Timing` 含 `auth/query/enqueue/total`；`print-jobs/recent` 出现同微秒级时间戳的两条 `station_ticket`（`A-01` 与 `A-03`）；`operation-logs` 异步写入 `KITCHEN_PREP_REPRINT`（`operator_name: "luckytea"`）。
- **异常恢复**：若 20s 超时或返回错误，解除 `printBusy` 并弹出 `打印失败，请重试`，保留勾选项供重试。

### 场景 2：补打后切回工作台备餐（共享链路与交互不阻塞回归）
- **前置状态**：场景 1 完成后仍在「手握」补打区，工作台尚有 `A-03` `uat-pending-2`。
- **操作过程**：点击「收起」返回工作台 → 勾选 `uat-pending-2` → 在备餐区点击「备餐」。
- **预期结果**：`POST .../staff/kitchen/prep` 返回 200 `{ ok: true, printed_tables: ["A-03"] }`；菜品离开工作台，底部计数从 `· 3` 升至 `· 4`；0 console/hydration 错误。
- **数据验证**：`operation-logs` 新增 `KITCHEN_PREP`；`Server-Timing` 正常记录。

### 场景 3：权限隔离与非法状态拦截（跨店 / 未登录 / 未备餐 / buffet_base / 档口不匹配）
- **前置状态**：未登录、前台员工 `qiantai1`（所属 `restaurant-mohnrib5`）、店主 `luckytea` 分别发起 `kitchen/print`。
- **操作过程**：分别发送无 cookie、跨店员工 cookie、选中 `buffet_base`（`index=0`）、选中 `pending` 行（`index=2`）、传入生鱼档口 ID 重打手握菜品。
- **预期结果**：未登录及跨店员工均为 `401 unauthorized`；`buffet_base` 为 `400 buffet_base_not_printable`；`pending` 为 `409 item_not_prepped`；档口不匹配返回 `{ ok: true, printed_tables: [], errors: ["station_mismatch"] }`。
- **数据验证**：以上失败调用均不向 `print_jobs` 写入任务。

### 场景 4：员工非店主并行鉴权回归
- **前置状态**：非店主员工 `qiantai1` 登录 `restaurant-mohnrib5`。
- **操作过程**：请求 `GET /api/restaurants/restaurant-mohnrib5/staff/waiter/board`。
- **预期结果**：`loadPrincipalForRestaurant` 并行加载 `owner` + `staff_membership` 正常通过，返回 200。

### 场景 5：单测验证（批插、0 重复查表、客数批解析、`fallbackEmail`）
- **前置状态**：运行 `station-ticket-prep-enqueue.test.ts` 与 `resolve-actor.test.ts`。
- **操作过程**：构造双桌 `buffet_base` 预加载请求与缺少 `buffet_base` 的混合订单、以及无员工行店主身份。
- **预期结果**：预加载路径不额外查 `orders`/`table_sessions` 且仅执行 1 次 `print_jobs.insert`（2 行同批）；缺失 `buffet_base` 合并为 1 次 `orders` 查询；`loadStaffAuditActor` 传 `fallbackEmail` 时 0 次调用 `auth.admin.getUserById`。

## 4. 实际测试结果

| 场景 / 检查项 | 结果 | 事实标签 |
|---|---|---|
| 场景 1：补打区跨桌复选（`打印 · 2`）→ 打印 200 → `已打印` → 清空勾选（浏览器实点 `:3003`） | pass（`Server-Timing: auth;dur=248.8, query;dur=33.5, enqueue;dur=31.4, total;dur=315.8`；0 console/hydration 错误） | 【已验证】 |
| 场景 2：补打后切回工作台备餐（浏览器实点 `:3003`） | pass（`POST .../kitchen/prep` 200，`Server-Timing: auth;dur=177.4, query;dur=78.7, enqueue;dur=21.0, total;dur=321.8`，底栏变为 `已备餐/已出餐 · 4`） | 【已验证】 |
| 场景 1 数据验证：`print_jobs` 同批次同微秒写入 + `operation_logs` 异步落库 | pass（`A-01`/`A-03` 同微秒 `created_at`；`KITCHEN_PREP_REPRINT` 含 `operator_name: "luckytea"`） | 【已验证】 |
| 场景 3：401 / 跨店隔离 / `400 buffet_base` / `409 item_not_prepped` / `station_mismatch` | pass | 【已验证】 |
| 场景 4：非店主员工 `qiantai1` 并行鉴权访问 `/waiter/board` | pass（200 OK） | 【已验证】 |
| 场景 5：单测 `station-ticket-prep-enqueue.test.ts`、`resolve-actor.test.ts` 及厨房/审计相关 52 项单测 | pass（52/52） | 【已验证】 |
| 20s 超时信号触发（弱网/服务端卡死中断 `postPrint`） | 单测覆盖 `kitchenPrepRequestSignal`；浏览器实网挂起未手动断网注入 | 【未验证】（逻辑复用已验证的 `kitchenPrepRequestSignal`） |
| 线上 Vercel ↔ Supabase 真实生产网络延迟与下游打印代理出纸耗时 | 未上生产环境 | 【未验证】 |

## 5. 风险与待确认

- 本地 UAT 过程中曾观察到 `:3002` 因历史 `mesa-pwa-shell:dev` Service Worker 对 `/_next/static/*`（dev 无 hash chunk）执行 `cacheFirst` 导致旧前端脚本缓存命中；切换到干净源 `:3003` 后验证新包 0 报错且行为完全正常。属 `next dev` SW 特性，生产构建有 content hash 不受影响。
- 本次测试所用临时测试桌 `A-03` 会话（`5823a357-1243-4a2a-9eac-48e844cdf3ba`）已通过 `POST .../close-table-session`（`close_reason: test_order`）关闭清理；本地端口 `http://localhost:3003` 按规范在未合入 `main` 前保留供随时复测。
