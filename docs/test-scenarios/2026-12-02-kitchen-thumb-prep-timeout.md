# 2026-12-02 厨房缩略图缩放 + 备餐超时

## 本次修改

- 列表缩略图曾走 `resolveMenuImageThumbDisplayUrl` → Storage `render/image`（**已于 2026-12-03 撤销**，改回 `resolveMenuImageDisplayUrl` 原图；见 `2026-12-03-kitchen-thumb-restore-object.md`）。本文件其余备餐超时结论仍有效。
- 加载失败只显示 emoji，**不**改回原图。
- 备餐：`POST …/prep` 与随后的 board refresh 共用 `kitchenPrepRequestSignal`（20s），超时停转圈并提示失败。
- 文件：`menu-image.ts`、`MenuItemListThumb.tsx`、`kitchen-prep-request.ts`、`KitchenScreenBoard.tsx`、`staff-board-client.ts`。

## 核心业务规则

1. 厨房/后台列表菜图不得直链原图。
2. 详情弹窗仍可用全图（一次一张）。
3. 备餐进行中超时必须结束转圈；失败档口选择可保留以便重试。
4. 本地 CLI 若无 imgproxy，缩略图 404 → emoji；店内 on-prem 有 imgproxy 时应出小图。

## 详细测试场景

### 场景 1：厨房行请求缩放图

- **前置**：Washoku `lucky-tea-mulcs62n` 厨房屏有待备行且 catalog 有 `image_url`；本机 web `:3002` feature 分支。
- **操作**：打开厨房屏，看网络请求。
- **预期**：缩略图请求为 `/storage/v1/render/image/…?width=56|160&resize=contain`；无列表用的 `object/public` 原图请求。
- **结果**：【已验证】UI 见 render URL；本地无 imgproxy → 404 → emoji。【店机 Yummy】此前只读验证同路径 width=160 约 39KB（原图 ~936KB）。

### 场景 2：勾选进托盘

- **前置**：同场景 1。
- **操作**：勾选一条待备行。
- **预期**：右侧备餐区出现该菜；不整屏卡死；无粘住转圈。
- **结果**：【已验证】托盘出现 1 道 / Preparar 按钮；无 spinner 粘住。

### 场景 3：备餐超时停转圈

- **前置**：代码层 `AbortSignal.timeout(20_000)` 包住 prep+refresh。
- **操作**：单测 `kitchen-prep-request.test.ts`；无法在本地人为挂死店内 API 时标【未验证】端到端挂死。
- **预期**：超时后 `prepInFlightKeys` 清空，界面可再点。
- **结果**：【已验证】单测 abort 分类；【未验证】人为挂死 API 的 UI 端到端。

### 场景 4：回归详情全图

- **预期**：点开菜详情仍可用 `resolveMenuImageDisplayUrl` 全图路径（非列表 thumb）。
- **结果**：【已实现】代码路径保留；【未验证】本轮未点开详情。

## 实际测试结果

| 项 | 结果 |
|---|---|
| 单测 menu-image / kitchen-prep-request | pass |
| mesa-local-uat login + kitchen/board | pass |
| UI 厨房 render URL 形状 | pass |
| UI 无 object/public 列表原图 | pass |
| UI 勾选进托盘 | pass |
| 本地 render 出图 | fail/环境（无 imgproxy）→ emoji 回退 pass |
| Yummy 店机 render 体积 | pass（只读，改前已测） |

## 风险与待确认

- 云端若未开 Storage Image Transformation，厨房缩略图会走 emoji（与本地同类）。
- 升 Yummy 包后需在 Android 大屏复测「菜多 + 备餐」是否仍卡死。
