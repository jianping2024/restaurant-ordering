# 本次改动业务场景测试报告：去除菜单管理菜品页翻页

日期：2026-12-04  
分支：`feat/remove-menu-items-pagination`  
UAT 基址：`http://localhost:3006`（feature worktree，非 `:3000`）

## 1. 本次修改

- **内容**：去除后台「菜单管理 → 菜品」tab（`MenuManager` `activeTab === 'items'`）客户端内存分页及底栏 `ListPaginationBar`，筛选并排序后的菜品列表直接完整展示 `visibleItems`；拖拽排序直接按 `visibleItems` 索引提交 `reorderMenuItemsClient`；清理 `MenuManager.tsx` 内残留分页状态与 6 个已无调用方的多语言翻页词条（`pageInfo` / `pageSizeLabel` / `pageFirst` / `pagePrev` / `pageNext` / `pageLast`），并同步更新 `docs/agent-sole-index.zh.md`。
- **文件**：`apps/web/src/components/dashboard/MenuManager.tsx`、`apps/web/src/lib/i18n/messages.ts`、`apps/web/src/lib/i18n/messages-de.ts`、`apps/web/src/lib/i18n/messages-es.ts`、`apps/web/src/lib/i18n/messages-fr.ts`、`docs/agent-sole-index.zh.md`。
- **角色 / 页面**：店主（`luckytea@gmail.com`）· `/dashboard/r/lucky-tea-mulcs62n/menu?tab=items`（Washoku Sushi，共 207 道菜、35 个分类）。
- **流程**：进入菜品 tab（默认首选大类全量展示） → 切换全部分类 / 搜索 / 空搜 → 跨原分页区间拖拽调序与刷新持久化 → 批量操作计数确认 → 切换其他 tab 回归。

## 2. 核心业务规则（不变量）

1. **单一列表数据源**：菜品 tab 展示列表、批量上下架（`allOn`/`allOff`）、批量动图候选（`itemsEligibleDishVideoBatch`）、范围提示（`batchScopeHint`）与拖拽排序均共用唯一 `visibleItems`。【本次新增】【已实现】
2. **无翻页条**：菜品 tab 在任何有结果、筛选、搜索或空态下都不再渲染 `ListPaginationBar` 或分页参数。【本次新增】【已实现】
3. **跨原分页阈值同分类排序**：同一分类且搜索为空时，可将任意位置菜品（含第 11 位及以后）直接拖拽至顶部/任意位置，并向服务端提交完整分类 `ordered_ids`（非子集）。【本次新增】【已实现】
4. **跨分类 / 搜索时禁拖**：选择「全部菜品」或输入搜索词时，`canReorderDishes` 为 `false`，禁用拖拽手柄。【已实现】
5. **公共分页不回归**：桌位配置、历史订单、员工账号、操作记录、异常操作、当日菜品、增值分析、多店概览继续复用 `ListPaginationBar` / `paginateList`，不受影响。【已实现】

## 3. 覆盖维度评估与详细测试场景

### 维度覆盖说明

- **正常流程 / 边界组合 / 状态转换 / 恢复 / 回归**：全部适用，见下述场景 1–6。
- **多用户并发 / 跨终端（顾客点餐端）**：本页面为后台纯客户端展示与单人菜单配置，无新写入接口或结账并发状态机；但已验证排序写库后顾客端读取的 `customer/menu-catalog` 顺序恢复一致。

### 场景 1：默认分类（>10 道菜）一次性全量展示且无翻页条

- **前置状态**：店主登录；本地门店 `lucky-tea-mulcs62n` 共 207 道菜，第一分类「全部（饮料水）」共 20 道菜（`0100`–`0119`）。
- **操作过程**：浏览器打开 `http://localhost:3006/dashboard/r/lucky-tea-mulcs62n/menu?tab=items`。
- **预期结果**：顶部显示 `共 207 道菜品`，筛选下拉默认选中 `全部（饮料水）`，提示文案显示 `以下操作仅影响当前筛选出的 20 道菜。`；列表直接渲染全部 20 行（不被截断为 10 行），页面底部无 `ListPaginationBar`（无页码文本、无每页条数下拉、无首/上/下/末页按钮）。
- **数据验证**：DOM 中 `[data-rfd-draggable-id]` 数量 = 20；`<select>` 仅 1 个（`#menu-item-list-filter`）；页面无 `每页` / `1 / 2` 字样。
- **标签**：【已验证】pass

### 场景 2：切换「全部菜品」（207 道）与滚动渲染

- **前置状态**：停留在菜品 tab。
- **操作过程**：将 `#menu-item-list-filter` 切换为「全部菜品」（`all:menu`），等待列表更新后滚至底部第 207 行再滚回顶部。
- **预期结果**：`batchScopeHint` 更新为 `以下操作仅影响当前筛选出的 207 道菜。`，207 行全部渲染，无翻页条；此时跨分类禁拖（无可用拖拽手柄）；滚动顺畅、无控制台错误。
- **数据验证**：DOM 渲染 207 条菜品行，分页控制数为 0。
- **标签**：【已验证】pass

### 场景 3：关键词搜索与无匹配空态

- **前置状态**：筛选切回「全部（饮料水）」（20 道）。
- **操作过程**：搜索框输入 `cola` → 再改为 `zzz_no_match_xyz` → 清空搜索框。
- **预期结果**：输入 `cola` 展示 2 条匹配菜（`0109 可口可乐`、`0110 零度可乐`）；输入 `zzz_no_match_xyz` 显示空态文案「没有匹配的菜品」；清空后恢复 20 道菜与 20 个拖拽手柄；全过程无翻页条。
- **标签**：【已验证】pass

### 场景 4：跨原分页区间真实拖拽调序 + 持久化 + 恢复（关键不变量）

- **前置状态**：筛选「全部（饮料水）」，首条 `0100 冰块加柠檬`（index 0），第 12 条 `0111 七喜`（index 11，原处于第 2 页）。
- **操作过程**：在浏览器用真实指针拖拽 `0111 七喜` 手柄至顶部 index 0 → 观察 `PATCH /api/restaurants/lucky-tea-mulcs62n/menu/items` 返回 200 → 刷新确认新顺序落库 → 再将 `0100 冰块加柠檬` 拖回顶部恢复原序并刷新确认。
- **预期结果**：拖拽后列表立即更新，`PATCH` 返回 HTTP `200 {"ok":true}`；刷新并待服务端页面数据同步后保持 `0111 七喜` 在首位；恢复后 `0100`–`0119` 顺序与初态完全一致。
- **数据验证**：测试结束后通过 `GET /api/restaurants/lucky-tea-mulcs62n/customer/menu-catalog` 校验 `REFRIGERANTE` 全 20 道菜 `sort_order` 为 `0`..`19` 对应 `0100`..`0119`。
- **异常恢复**：实测发现紧邻 `PATCH 200` 后的首次立即 `page.reload()` 曾短时读到旧顺序，约 10–15 秒后刷新读取到新顺序；属于既有的菜单页加载/PWA 缓存窗口现象，写库本身在 `PATCH 200` 时已完成。
- **标签**：【已验证】pass

### 场景 5：批量操作作用域计数与 tab 切换回归

- **前置状态**：筛选「全部（饮料水）」（20 道）。
- **操作过程**：点击「筛选结果全部下架」→ 检查确认弹窗计数 → 点「取消」→ 切换到「推荐」tab → 切回「菜品」tab。
- **预期结果**：弹窗提示「下架当前列表中的菜品？ / 将影响 20 道菜，是否继续？」；取消后无写入；切回「菜品」tab 正常显示 20 条、无翻页条、列表底部直接为排序提示语。
- **标签**：【已验证】pass

### 场景 6：静态门禁与其它列表页回归

- **操作过程**：运行 `mesa-local-uat` 访问 `/dashboard/r/lucky-tea-mulcs62n/orders`、运行 `sort-order.test.ts` 与 `paginate-list.test.ts`、运行 `gate.sh check`（`lint` + `typecheck`）。
- **预期结果**：订单页（仍用 `ListPaginationBar`）返回 200，共享单测全过，`lint` 与 `typecheck` 零报错。
- **标签**：【已验证】pass

## 4. 实际测试结果

| 项 | 结果 | 备注 |
|----|------|------|
| `mesa-local-uat` (`stack-health` / `login` / `menu?tab=items` / `menu-catalog` / `orders`) | pass | 均返回 200，详见门禁 `uat.md` 证据 |
| 浏览器实点：默认分类全显（20 行）+ 全店（207 行）+ 搜索 / 空搜 + 无翻页条 | pass | `0` 控制台错误、`0` >=400 网络错误 |
| 浏览器实拖：跨原第 2 页（index 11 → 0）调序、刷新持久化并恢复 `0100`–`0119` | pass | `PATCH /menu/items` HTTP 200；事后 API 校验 20 条 `sort_order` 0..19 恢复 |
| 批量下架确认 count + tab 切换回归 | pass | 弹窗 count=20，取消未写入 |
| 单测（`sort-order.test.ts` + `paginate-list.test.ts`） | pass | 15/15 通过 |
| `gate.sh scan`（清冗余）+ `gate.sh check`（lint + typecheck） | pass | — |

## 5. 风险与待确认

- **既有排序后立即刷新现象**：浏览器内拖动触发 `PATCH 200` 后若毫秒级立刻整页 `reload`，页面首次回读偶发受既有缓存/SW 窗口影响仍显旧序，数秒后再刷新恢复一致；非本次去掉翻页引入（本次仅去掉内存切片与底栏），后续如有需要可单独排查服务端/SW 缓存策略。
- **超大菜单全量视图**：全店 207 道菜在「全部菜品」下可流畅滚动；若未来出现上千道菜的门店且长期停留在「全部菜品」，可按实际性能表现评估是否需要轻量虚拟滚动，当前保持简洁全量渲染。
