# 本次改动业务场景测试报告：全站发版顺路对版本（不清缓存）

## 1. 本次修改

- **内容**：业务请求响应顺路带 `x-mesa-web-version`；页面发现与自身版本不一致时，先清 PWA 壳缓存再整页刷新一次。不设定时轮询。
- **文件**：`web-app-build.ts`、`web-app-build-reconcile.ts`、`WebAppBuildReconcile.tsx`、`middleware.ts`、`middleware-session-policy.ts`、sole/设计文档、本场景
- **角色 / 页面**：全站（厨房/楼面/设置等凡根布局挂载处）
- **流程**：店机升包 → 长开页发出已有业务请求或回前台 → 自动对齐新版

## 2. 核心业务规则

1. 【本次新增】唯一版本头：`x-mesa-web-version` = `getWebAppBuildInfo().version`（middleware 盖戳）。
2. 【本次新增】唯一门闩仍是 `WebAppBuildReconcile`：health 或顺路头不一致 → `clearPwaShellCaches` → 只 reload 一次。
3. 【已实现】空 version / health 失败 → 不刷（本地 dev）。
4. 【已实现】禁止定时轮询版本。

## 3. 详细测试场景

### 场景 1：API 顺路带头

- **前置**：feature web `:3002`，`MESA_WEB_VERSION=piggyback-uat-20261202`
- **操作**：`GET /api/health/live`；浏览器内 `fetch` 楼面 board
- **预期**：响应头有 `x-mesa-web-version`，与 body/环境一致
- **数据验证**：头值 === `piggyback-uat-20261202`

### 场景 2：版本一致不刷

- **前置**：打开登录 → 进楼面
- **操作**：进页、浏览器内再拉 board
- **预期**：无 reload 循环；`sessionStorage` attempt 为空
- **异常恢复**：无

### 场景 3：不一致先清壳再刷（单测）

- **前置**：`applyWebAppBuildReloadDecision('old','new')`
- **操作**：注入 clearCaches + reloadImpl
- **预期**：各调用一次；同对第二次不再刷
- **异常恢复**：防死循环 token

## 4. 实际测试结果

| 场景 | 结果 | 标签 |
|---|---|---|
| 1 API 带头 | pass：health + board + `/auth/login` 均 `x-mesa-web-version: piggyback-uat-20261202` | 【已验证】 |
| 2 一致不刷 | pass：登录进楼面；attempt=null；board header 对齐 | 【已验证】 |
| 3 单测清壳再刷 | pass：unit `web-app-build-reconcile.test.ts` | 【已验证】 |

`MESA_UAT_BASE=http://localhost:3002`

## 5. 风险与待确认

- 完全零请求且从不切前台的挂机屏，仍要等一次业务请求或回前台（故意不做轮询）。
- 升包须 bump `MESA_WEB_VERSION`（on-prem upgrade 已写）。
- 本包需打到店机后，旧平板才会带上「顺路对版本 + 清壳再刷」逻辑。
