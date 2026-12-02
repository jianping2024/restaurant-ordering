# 本次改动业务场景测试报告：备餐区「备餐」钉在底部

## 1. 本次修改

- **内容**：锁住后厨备餐区高度链，顶栏与底栏「备餐」固定，只有中间菜卡滚动。不新增第二颗按钮，不用视口 fixed。
- **文件**：`globals.css`（pane/board/tray 壳）、`KitchenPrepTray.tsx`、`KitchenStationPane.tsx`、`KitchenScreenBoard.tsx`
- **角色 / 页面**：厨师 · `http://localhost:3002/demo/kitchen`（feature 分支 UAT）
- **流程**：勾选待备餐 → 备餐区成卡 → 滚菜卡 → 点「备餐」

## 2. 核心业务规则

1. 【已实现】【本次】备餐区唯一壳：顶栏 + 可滚菜卡 + 底栏「备餐」；sole 按钮仍在 `KitchenPrepTray` 底栏。
2. 【已实现】备餐业务（出票、清勾选）不变。
3. 【已实现】空备餐区仍按 `data-empty` 隐藏（窄屏）。

## 3. 详细测试场景

### 场景 1：菜卡滚动时顶栏/「备餐」钉住（最大化档口）

- **前置状态**：`/demo/kitchen`，1280×700，最大化「Cozinha」，勾选 Bacalhau
- **操作过程**：在备餐区菜卡滚动层滚到底（UAT 探针加高以制造溢出）
- **预期结果**：`headerTop` / `btnTop` 滚动前后不变；`scrolled=true`
- **数据验证**：量测 `headerPinned` + `buttonPinned`
- **异常恢复**：去掉探针后壳仍可用

### 场景 2：点「备餐」仍成功

- **前置状态**：同上，备餐区有已选
- **操作过程**：点底栏「Preparar」
- **预期结果**：toast「Preparado」；待备餐清空；补打区份数增加
- **数据验证**：演示不写库
- **异常恢复**：按钮仍在底栏

### 场景 3：双档口窄宽下滚动仍钉住

- **前置状态**：900×700，未最大化，勾选一行进备餐区
- **操作过程**：滚菜卡层
- **预期结果**：顶栏与「备餐」`top` 不变
- **数据验证**：同场景 1 量测
- **异常恢复**：无

## 4. 实际测试结果

| 场景 | 结果 | 标签 |
|---|---|---|
| 1 最大化钉住 | pass：scroll 前后 headerTop=65、btnTop=587 | 【已验证】 |
| 2 点备餐 | pass：toast Preparado；工作台「Sem pratos」；补打 ·2 | 【已验证】 |
| 3 窄宽钉住 | pass：header/button pinned；scrolled | 【已验证】 |

`MESA_UAT_BASE=http://localhost:3002`

## 5. 风险与待确认

- 双档口且窗格很矮时，备餐区中间滚动层会很矮（钉住优先）；店内平板大屏最大化/共享备餐区是主路径。
- 店内真实 `/{slug}/kitchen/[screenId]` 多卡长列表未在本轮用真单堆满再点（演示探针已覆盖滚动几何）。
