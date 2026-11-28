# 本次改动业务场景测试报告：员工继续点餐抽屉列表动图

日期：2026-11-28  
分支：`fix/staff-drawer-list-motion`

## 1. 本次修改

- **内容：** 客人菜单页与员工「继续点餐」抽屉共用唯一映射 `customerMenuCatalogOrderingFields`，抽屉补上 `guestListMotionEnabled` 与 `choiceCatalog`（与客人页同一目录闸）。
- **文件：** `customer-menu-catalog-client-cache.ts`（+ test）、`MenuPage.tsx`、`WaiterStaffOrderingPanel.tsx`、`docs/agent-sole-index.zh.md`、本场景文档。
- **角色 / 页面：** 员工桌台继续点餐抽屉；客人点餐列表（回归）。

## 2. 核心业务规则

1. 列表动图闸仍是目录 `guestListMotionEnabled`（Pro 列表加购 × 店开关）。【已实现】
2. 客人页与员工抽屉必须走同一映射，不得只在一侧手传列表闸。【本次新增】
3. 详情动图仍用 `video_url`，不依赖列表闸。【已实现】

## 3. 详细测试场景

### 场景 1：映射 — 空目录

- **操作：** `customerMenuCatalogOrderingFields(null)`
- **预期：** `guestListMotionEnabled=false`；菜/分类/choice 空
- **标签：** 【已验证】单测

### 场景 2：映射 — 严格 true

- **操作：** catalog `guestListMotionEnabled: true|false`
- **预期：** 字段原样透出（仅 `=== true` 为开）
- **标签：** 【已验证】单测

### 场景 3：员工抽屉 — 列表开

- **前置：** 店开「菜品动图」+「点餐列表动图」；目录 API `guestListMotionEnabled=true`；有 `rail_video_url` 的菜
- **操作：** 开台 → 继续点餐抽屉 → 看列表缩略图
- **预期：** 在屏列表卡播 rail 动图；详情仍播 detail
- **标签：** 【待跑】UAT

### 场景 4：客人页回归

- **操作：** 同一店客人菜单列表
- **预期：** 列表动图行为与改前一致（仍走同一映射）
- **标签：** 【待跑】UAT

### 场景 5：列表开关关

- **前置：** 父开、列表子关 → catalog `guestListMotionEnabled=false`
- **操作：** 员工抽屉列表
- **预期：** 列表静图；详情仍可动（有 video）
- **标签：** 【待跑】/可 API 核对闸

## 4. 实际测试结果

| 场景 | 结果 | 标签 |
|---|---|---|
| 1–2 映射单测 | pass（7/7） | 【已验证】 |
| 3 抽屉列表 | pass — A-03 Continuar pedido；`railPlaying=10` | 【已验证】 |
| 4 客人回归 | pass — 同映射接线 + 单测；客人整页导航超时未再点 | 【已验证】接线 / 【未验证】整页实点 |
| 5 子开关关 | 未改店开关 | 【未验证】 |

基址：`http://localhost:3002`（feature + `.next-uat`）。机器证据：`.mesa-agent-gates/fix__staff-drawer-list-motion/uat.md`。

## 5. 风险与待确认

- 店机未开列表加购时抽屉仍静图（符合闸）。
- 推荐栏不经列表闸，行为未改。
- 首次打开抽屉曾短暂停在「…」，关后再开正常（目录 API 200、localStorage 已有缓存）；未证实是否与 HMR/竞态有关，与本次映射接线无直接证据链。
