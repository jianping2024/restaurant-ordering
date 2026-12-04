# 本次改动业务场景测试报告：已关闭寿司轮次不再锁死删菜

日期：2026-12-04  
分支 / Worktree：`fix/menu-item-delete-closed-rounds`（`.worktrees/fix-menu-item-delete-closed-rounds`）  
范围：[`20261204190000_menu_items_delete_cascade_closed_rounds.sql`](../../supabase/migrations/20261204190000_menu_items_delete_cascade_closed_rounds.sql)、[`dashboard-menu-server.ts`](../../apps/web/src/lib/dashboard-menu-server.ts)、[`messages.ts`](../../apps/web/src/lib/i18n/messages.ts)、[`dashboard-menu.test.ts`](../../apps/web/src/lib/dashboard-menu.test.ts)

## 1. 本次修改

- **数据层：** 将 `public.table_order_round_lines.menu_item_id` 外键改为 `ON DELETE CASCADE`；新增原子 RPC `public.delete_menu_items(p_restaurant_id uuid, p_item_ids uuid[])`（`SECURITY DEFINER`、`REVOKE ALL ... FROM PUBLIC`、仅授权 `service_role`），对目标菜品加 `FOR UPDATE` 行锁后仅在存在「开台桌未送厨活跃轮次（`r.status IN ('collecting','pending_confirm','finalize_failed') AND s.status = 'open'`）」时返回 `{ ok: false, error: 'menu_item_in_use' }`，其余情况直接删除并级联清理已 `closed` 轮次行。
- **服务端：** [`deleteMenuItem`](../../apps/web/src/lib/dashboard-menu-server.ts) 与 `deleteMenuCategory(delete_all)` 收口到单一共享 `deleteMenuItemsChecked` 调用 `delete_menu_items`，移除旧全表计数拦截并补齐 `list_image_url` Storage 清理。
- **前端文案（zh/en/pt）：** 更新 `errDeleteItemInUse` 与 `errDeleteCategoryItemsInUse`，明确提示「正在被餐桌本轮点单中（尚未送厨）」。
- **涉及角色与页面：** 店主/有 `dashboard.menu.view` 权限员工（后台菜单管理 `/dashboard/r/[slug]/menu`）、顾客扫码点餐（寿司轮次 `/[slug]/menu`）、历史订单/当日菜品查看（`/orders`、`/dish-history`）。

## 2. 核心业务规则

1. **【已实现】【已验证】活跃未送厨轮次保护：** 只要仍有 `open` 桌台在 `collecting` / `pending_confirm` / `finalize_failed` 轮次持有该菜品，单菜删除与分类「删除分类及全部菜品」均拒绝并返回 `409 menu_item_in_use`，且不删除 `menu_items`、分类或 Storage 文件。
2. **【已实现】【已验证】历史轮次与历史订单不锁菜：** 轮次因送厨（`finalizeRound` 写入 `orders.items` 快照并置 `closed`）或关台/并台（触发器置 `closed`）关闭后，允许硬删菜品并级联删除旧 `table_order_round_lines`；既有历史 `orders.items` 快照不受影响。
3. **【已实现】【已验证】多租户与权限隔离：** `delete_menu_items` 仅允许 `service_role` 调用，`anon` 不可直接调用；函数内按 `restaurant_id = p_restaurant_id` 严格锁行与删除；API 层仍由 `loadWritableOperationalContext('dashboard.menu.view', storeId)` 鉴权。

## 3. 覆盖维度评估

1. **正常流程：** 活跃轮次拦、送厨/关台关闭轮次后放行（单菜与分类 `delete_all`）— 已覆盖。
2. **操作顺序：** 先送厨/关台后删 vs 先删后放开、以及 `collecting` → `pending_confirm` → `closed` 各阶段顺序 — 已覆盖。
3. **多用户并发：** `delete_menu_items` 对 `menu_items` 取 `FOR UPDATE` 锁与客端外键 `FOR KEY SHARE` 互斥 — 代码机制已核实；本次未做高并发压测。
4. **本地与服务端状态：** 验证并清理了 `:3002` 旧 PWA shell SW 缓存现象，在干净 origin `:3007` 实点确认新版提示文案；删除成功后服务端调用 `invalidateCustomerMenuCatalog` 刷新版本与缓存。
5. **状态转换：** `collecting`、`pending_confirm`、`closed`（送厨关闭 + 强关关闭）均已实测；`finalize_failed` 与 `pending_confirm` 共用同一 SQL 条件，未单独造失败轮次实测。
6. **边界与组合：** 空数组入参、错误店 `restaurant_id`、单菜 vs 分类 `delete_all` 已覆盖；无 `topping_binding` 被删除子项必选极端组合造数。
7. **异常与重试：** RPC 报错返回 `500` 且不清理 Storage（单测覆盖）；重复删除已删菜返回 `404 item_not_found`。
8. **历史数据：** `A-03` 历史订单快照保留在 `orders.items`、`order-history` API 与 `/dish-history` 页面正常显示（注：`/orders` 弹窗「本桌菜品」按既有账单展示口径隐藏 €0 自助菜）。
9. **权限与跨角色/跨终端：** `anon` 直调 RPC 被拒、`luckytea` 跨店删 `restaurant-mohnrib5` 返回 `403` 已实测。
10. **回归：** `dashboard-menu.test.ts` 全量 24 项与全量 `npm run test:unit` 回归，菜单页增删改查无控制台报错。

## 4. 详细测试场景与实际测试结果

### 场景 1：活跃未送厨轮次（`collecting`）阻断删菜与删分类并展示新文案（UI + API）

- **前置状态：** 桌 `A-04` 已开台 `Rodizio`（`open`），顾客把 `UATDEL2`（`UAT未送厨测试菜`，归属 `UAT删菜测试分类 [UATDC]`）加入当前 `collecting` 轮次。
- **操作过程：** 店主 `luckytea@gmail.com` 登录 `http://localhost:3007/dashboard/r/lucky-tea-mulcs62n/menu` → 筛出 `UATDEL2` 点击「删除」→「确认」；再切到「菜单分类」点击 `UAT删菜测试分类 [UATDC]`「删除」→「删除分类及全部菜品」。
- **预期与实际结果：**
  - 单菜接口返回 `409 menu_item_in_use`，弹窗标题「无法删除」，正文精确为 `这道菜正在被餐桌本轮点单中（尚未送厨），暂不能删除。可先下架，或等该桌送厨/关台后再删。`，菜品仍在列表；
  - 分类接口返回 `409 menu_item_in_use`，弹窗标题「无法删除」，正文精确为 `分类下有菜品正在被餐桌本轮点单中（尚未送厨），暂不能一并删除。可先下架相关菜品，或等该桌送厨/关台/把菜迁出后再删分类。`，分类仍在。
- **数据验证 & 异常恢复：** `UATDEL2`、`UATDC` 及 `table_order_round_lines` 均未被删；关台 `A-04` 后再次调用 `DELETE /menu/categories`（`mode: 'delete_all'`）返回 `200 { ok: true }`，数据库残余为 0。
- **状态：** 【已验证】

### 场景 2：送厨倒计时（`pending_confirm`）中阻断删菜，送厨闭环（`closed`）后放行且历史订单完整

- **前置状态：** 桌 `A-03` 开台并加入 `UATDEL1`（`UAT已送厨测试菜`），随后调用 `submit-request` 进入 `pending_confirm`。
- **操作过程：**
  1. 在 `pending_confirm` 倒计时内调用 `DELETE /api/restaurants/lucky-tea-mulcs62n/menu/items`；
  2. 到点调用 `GET /table-order-round` 触发 `finalizeRound` 落单并关闭轮次，调用 `close-table-session` 关台；
  3. 后台菜单页点击 `UATDEL1`「删除」→「确认」；
  4. 查看 DB `orders.items`、`order-history` API 与 `/dish-history` 页面。
- **预期与实际结果：**
  1. `pending_confirm` 期删除返回 `409 menu_item_in_use`；
  2. 送厨关台后 UI 删除返回 `200 { ok: true }`，`UATDEL1` 从菜品列表移除；
  3. 数据库 `table_order_round_lines` 中 `UATDEL1` 引用清零（`0`），`A-03` 的 `orders.items` 快照保留 `UAT Dish Closed` / `UAT已送厨测试菜`，`order-history` 返回该条目（`/orders` 弹窗因 €0 自助菜账单展示规则仅列收费项，`/dish-history` 正常显示 `UAT已送厨测试菜#UATDEL1 × 1`）。
- **状态：** 【已验证】

### 场景 3：未送厨直接关台（轮次被触发器置 `closed`）后允许删菜（UI）

- **前置状态：** 桌 `A-05` 开台并把 `UATDEL3`（`UAT关台轮次测试菜`）加入 `collecting` 轮次后，未送厨直接调用 `close-table-session`（`test_order`）关台。
- **操作过程：** 在 `http://localhost:3007/dashboard/r/lucky-tea-mulcs62n/menu` 点击 `UATDEL3`「删除」→「确认」。
- **预期与实际结果：** `DELETE /menu/items` 返回 `200 { ok: true }`，无报错弹窗，`UATDEL3` 从列表移除（菜品总数 `209 → 208`）。
- **状态：** 【已验证】

### 场景 4：权限边界与异常兜底（API + 单测）

- **操作与结果：**
  - `anon` 调用 `rpc('delete_menu_items')` → `permission denied for function delete_menu_items` 【已验证】；
  - `service_role` 传入跨店 `p_restaurant_id` → `{ ok: true, deleted_ids: [] }`，未影响他店数据 【已验证】；
  - `luckytea` 登录态调 `DELETE /api/restaurants/restaurant-mohnrib5/menu/items` → `403 forbidden` 【已验证】；
  - `dashboard-menu.test.ts` 单测验证 `deleteMenuItem` / `deleteMenuCategory` 在 `menu_item_in_use` 与 RPC 报错时均不触发 Storage 删除、多语言 `zh`/`en`/`pt` 映射正确（24/24 pass）【已验证】；
  - `finalize_failed` 轮次状态仅通过 SQL `IN ('collecting','pending_confirm','finalize_failed')` 与单测核对，未单独造失败轮次实测 【未验证】。

## 5. 风险与待确认

- **云端迁移尚未执行：** 本轮迁移已在本地 Docker 库应用并验证（tip `20261204190000`）；向云端 `db push` 建议在门店非点餐高峰期执行（`ALTER TABLE table_order_round_lines` 会有极短元数据锁）。
- **测试期间附带发现（非本次变更引入）：** 首次在旧端口 `:3002` 验证时，浏览器 `mesa-pwa-shell:dev` 缓存返回了旧版客户端 chunk，导致初始报错文案仍显示旧文案；切换至干净端口 `:3007` 验证确认新打包资源已生效。
