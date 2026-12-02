# 本次改动业务场景测试报告 — 店内 Docker 跳过 lint/类型检查

## 1. 本次修改

- **内容**：`DOCKER_BUILD=1` 时跳过 Next 的 eslint 与 TypeScript 检查；打包脚本 fail-closed；文档/sole 纠正「店内 next build 才是真正 typecheck」的错误说法。
- **文件**：`apps/web/next.config.mjs`、`deploy/on-prem/scripts/pack-release.sh`、`.cursor/rules/on-prem-pack.mdc`、`docs/technical/on-prem-pack-install-upgrade.zh.md`、`docs/agent-sole-index.zh.md`
- **角色 / 页面**：店机升级编 web；无顾客/员工页面行为变化。

## 2. 核心业务规则

1. 发布前类型与 lint 只在打包机 `npm run build -w @mesa/web` 验证。【本次明确】
2. 店内 Docker 只编译 standalone，不再跑 lint/tsc。【本次新增】
3. 缺跳过配置则 `pack-release.sh` 打包失败。【本次新增】

## 3. 详细测试场景

### 场景 1：打包机完整 build 仍必过

- **前置**：本分支含 web/config 改动。
- **操作**：`npm run build -w @mesa/web`（无 `DOCKER_BUILD`）。
- **预期**：仍执行类型检查并成功（本地门禁未跳过）。
- **结果**：【已验证】2026-12-02 `npm run build -w @mesa/web` 通过（无 `DOCKER_BUILD`，仍跑类型检查）。

### 场景 2：打包门禁拒绝缺跳过配置的包

- **前置**：`next.config.mjs` 含 `DOCKER_BUILD` + `ignoreDuringBuilds` + `ignoreBuildErrors`。
- **操作**：`./deploy/on-prem/scripts/pack-release.sh`
- **预期**：通过该门禁并产出 zip。
- **结果**：【已验证】产出 `dist/mesa-on-prem-fde4be2d-20261202T1532Z.zip`；解压核对 `next.config.mjs` 含三项跳过配置。

### 场景 3：店内升级不再卡在类型检查 SIGSEGV

- **前置**：Yummy 升含本改动的包。
- **操作**：`upgrade.sh` → Docker `next build`。
- **预期**：日志出现跳过类型/eslint；编完出镜像；health 版本变为新 pack。
- **结果**：【未验证】待 Will 升店后确认。

## 4. 实际测试结果

见交付回复；店内场景标【未验证】直至 upgrade 成功。

## 5. 风险与待确认

- 若有人绕过打包机 build 直接把脏源码打进店内，店机将不再拦 TS 错——门禁仍是打包前 `npm run build`。
