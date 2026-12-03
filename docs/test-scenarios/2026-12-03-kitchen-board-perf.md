# 本次改动业务场景测试报告：厨房大屏性能（刷新合并 / 时钟解耦 / 列表小图）

## 1. 本次修改

- **内容**：
  1. 厨房整板刷新合并进行中的门铃请求；相同 `id+updated_at` 不重复 `setOrders`
  2. 行模型不再每 15 秒因时钟重建；等待分钟与 cooking→ready 展示在渲染时用 sole `effectiveItemStatus`
  3. `menu_items.list_image_url` + 上传时生成列表小图；缩略井 sole `resolveMenuImageThumbDisplayUrl`（≤56 优先列表图，160/详情用全图）
- **文件**：见分支 `fix/kitchen-board-perf` diff；迁移已打本机 Docker
- **角色 / 页面**：厨师 · 厨房大屏 `lucky-tea-mulcs62n`「寿司前餐」
- **UAT base**：`http://localhost:3002`（feature · `.next-uat`）

## 2. 核心业务规则

1. 【已实现】板上有哪些菜仍以权威整板 GET 为准
2. 【本次】工作台/底栏分区按库内状态；展示「已出餐」sole `effectiveItemStatus`
3. 【本次】同屏门铃叠打合并
4. 【本次】列表井有 `list_image_url` 用小图，否则 `image_url`；禁止 `render/image`
5. 【已实现】新菜铃声仍看 pending 行键变多

## 3. 详细测试场景

### 场景 1：厨房屏打开可见待备行

- **前置**：lucky-tea 寿司前餐有 nigiri pending
- **操作**：登录 → 打开厨房屏
- **预期**：有行、可勾选、有等待分钟、有菜图
- **数据验证**：board GET 200；catalog 含 `list_image_url` 字段（可为 null）

### 场景 2：时钟推进不整板换数

- **前置**：厨房屏已打开
- **操作**：静置 ≥16s
- **预期**：无因时钟产生的周期性 board GET；页面不崩
- **数据验证**：Network

### 场景 3：备餐后板刷新与分区

- **前置**：有 pending 行
- **操作**：勾选 → Preparar
- **预期**：转圈结束；行离开工作台；底栏计数 +1；prep 200 + board 再拉

### 场景 4：列表小图回退

- **前置**：catalog `list_image_url: null`、有 `image_url`
- **操作**：看缩略图 Network
- **预期**：`object/public` 真图；`render/image` = 0

### 场景 5：铃声键单测

- **操作**：跑 `kitchen-board-lines.test.ts`
- **预期**：加菜 pending 键变多

## 4. 实际测试结果

| 场景 | 结果 | 标签 |
|---|---|---|
| 1 打开厨房 | pass：寿司前餐双档口；nigiri A-01 一行可见 | 【已验证】 |
| 2 时钟 | pass：16s 无崩、无定时 board 轮询（备餐后仅门铃/跟拉） | 【已验证】 |
| 3 备餐 | pass：Preparar → 200；工作台空；Preparado/pronto · 1 | 【已验证】 |
| 4 小图回退 | pass：`list_image_url` null；img 走 object/public；render/image=0 | 【已验证】 |
| 5 铃声键单测 | pass | 【已验证】 |
| mesa-local-uat board/screens | pass（gate uat-evidence） | 【已验证】 |

## 5. 风险与待确认

- 旧菜无 `list_image_url` 仍拉全图，直到换图或另做回填
- 首屏 board 曾出现 2 次 GET（进页 reconcile）；属既有进页拉数，非 15s 钟
