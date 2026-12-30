# 本次改动业务场景测试报告：预订排桌与时间轴

日期：2026-12-30  
分支：`feat/reservation-table-assignment`  
测试店铺：`lucky-tea-mulcs62n`（Washoku Sushi，Buffet 店，端口 `http://127.0.0.1:3002`）

## 业务场景与验证结果

| 场景 | 角色/入口 | 操作顺序 | 预期结果 | 实际结果 |
| :--- | :--- | :--- | :--- | :--- |
| 1. 预订列表读模型 | 店主 `luckytea` · API | `GET /api/restaurants/lucky-tea-mulcs62n/reservations` | 返回 `tables`、`is_buffet_store: true`、`default_duration_minutes: 180`、`buffet_time_slots`、`hours` | **PASS**（`200`） |
| 2. 单桌排位 | 店主 `luckytea` · API | 为 `19:30`（4人）订单排单桌 `A-03` | `assigned_tables` 返回 `[A-03]`，写入 `reservation_tables` | **PASS**（`200`） |
| 3. 重叠撞桌拦截 | 店主 `luckytea` · API | 为 `20:00`（6人）订单尝试排同一张 `A-03` | 原子 RPC 拦住并返回 `409 reservation_table_conflict`（无客人隐私） | **PASS**（`409`） |
| 4. 多桌拼桌 | 店主 `luckytea` · API | 为 `20:00`（6人）订单排 `A-04 + A-05` | 返回 `200`，`assigned_tables` 含两张桌 | **PASS**（`200`） |
| 5. 拒绝自动释放桌位 | 店主 `luckytea` · API | `PATCH` 将 `20:00` 订单改为 `declined`，再给 `19:30` 订单追加 `A-04` | 拒绝后 `assigned_tables` 为 `[]`；已拒绝订单拒绝排桌（`409 reservation_declined`）；`A-04` 可被 `19:30` 订单正常使用 | **PASS** |
| 6. Buffet 设置向后兼容 | 店主 `luckytea` · API | `PUT /reservations/settings` 不传 `defaultDurationMinutes` | 不报 400，保留默认 `180` | **PASS**（`200`） |
| 7. 服务员看板无回归 | 店主 `luckytea` · API | `GET /staff/waiter/board` | 返回 `upcomingReservationByTableId`（无隐私、失败降级为空）且开台/桌台列表正常 | **PASS**（`200`） |
| 8. 预订列表与排桌弹窗 | 店主 `luckytea` · 浏览器 | 打开 `/reservations`，查看 `UAT Table A` 卡片并点「改桌」 | 显示 `A-03 + A-04` 徽标、预计至 `23:00`、`Buffet 店：默认吃到时段结束`、推荐单桌与堂食桌网格 | **PASS** |
| 9. 当日排桌时间轴 | 店主 `luckytea` · 浏览器 | 切到「排桌时间轴」标签 | 渲染 `A-03`/`A-04` 桌行及 `19:30 4 p UAT Table A` 时间块（`left: 70.8333%; width: 29.1667%`） | **PASS**（注：dev `.next-uat` 曾因 HMR 导致 CSS 404，DOM 与定位类名正确） |
| 10. Buffet 设置页隐藏时长 | 店主 `luckytea` · 浏览器 | 打开 `/settings/reservations` | 显示「当前为 Buffet 店：排桌默认吃到该时段结束，无需另外设置时长。」且不显示默认时长输入框 | **PASS** |

## 关键不变量状态

- **数据库防双订（`assign_reservation_tables` + `pg_advisory_xact_lock` + `tstzrange`）**：【已验证】
- **Buffet 吃到时段结束 & 周日 `weekdays: 0/7` 兼容**：【已验证】
- **堂食默认 180 分钟（3 小时）**：【已验证】（单元测试覆盖）
- **拒绝订单自动放桌 & 已拒绝禁止排桌**：【已验证】
- **服务员看板无隐私角标 & 失败降级为空**：【已验证】
- **清理测试数据**：已删除两条 UAT 临时预订（`df818a16-83b8-4658-8fdc-831f834d01fe`、`1c384ffa-8617-402d-9588-5e7eb0dbf541`），并已停止 `:3002` 测试服务。
