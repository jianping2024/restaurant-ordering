# 本次改动业务场景测试报告 — Jost 本地字体（CI 去 Google）

## 1. 本次修改

- **内容**：产品正文字体 `--font-jost` 改为仓库内 OFL Jost 可变字重 + `next/font/local`；删除未使用的 Geist 字体文件。构建/CI 不再向 Google 拉字体。
- **文件**：`apps/web/src/app/layout.tsx`、`apps/web/src/app/fonts/jost/*`、`apps/web/src/lib/product-ui-font.test.ts`、`globals.css` 注释、设计/sole 文档。
- **角色 / 页面**：所有使用 `font-body` 的页面（登录、服务员看板等）。
- **流程**：无业务状态机变化；仅字体加载路径变化。

## 2. 核心业务规则

1. 【本次新增】唯一产品 Latin 面仍是 `--font-jost`，唯一写入点仍是 `layout.tsx`。
2. 【本次新增】加载方式必须是本地文件（`next/font/local` + `fonts/jost/`），禁止 `from "next/font/google"`。
3. 【已实现】`font-heading` / `.mesa-money` / `.mesa-status-vertical` 继续消费同一 `--font-jost`。
4. 【已实现】`next/font/local` 不得把 `adjustFontFallback` 写成 Google 风格的 `true`。

## 3. 详细测试场景

### 场景 1：登录页字体来自本站

- **前置状态**：feature web `http://localhost:3002`，本地 Supabase 可用。
- **操作过程**：打开 `/auth/login`，在浏览器查看计算样式与 `@font-face`。
- **预期结果**：`--font-jost` 有值；`@font-face` 的 `src` 指向 `/_next/static/media/*.woff2`；无 `fonts.googleapis.com` / `fonts.gstatic.com` 请求。
- **数据验证**：无业务数据变更。
- **异常恢复**：刷新后仍本地加载。

### 场景 2：登录后看板与开台层

- **前置状态**：同场景 1。
- **操作过程**：用 `luckytea@gmail.com` / `123456` 登录 → 进入 Washoku 服务员看板 → 点空桌 A-03 打开开台层 → 取消。
- **预期结果**：看板可加载；开台层可见；正文仍走本地 Jost。
- **数据验证**：取消开台后无新会话写入。
- **异常恢复**：取消后回到桌台列表。

### 场景 3：生产构建不依赖 Google

- **前置状态**：本分支工作区。
- **操作过程**：`npm run build -w @mesa/web`。
- **预期结果**：编译成功；构建日志无 Google 字体 URL。
- **数据验证**：不适用。
- **异常恢复**：不适用。

### 场景 4：回归 — 产品字体 sole 测试

- **前置状态**：同分支。
- **操作过程**：`node --import tsx --test apps/web/src/lib/product-ui-font.test.ts`。
- **预期结果**：断言 `next/font/local` + vendored 路径通过；禁止 google import。
- **数据验证**：不适用。
- **异常恢复**：不适用。

## 4. 实际测试结果

| 场景 | 结果 |
|---|---|
| 1 登录页本地字体 | 【已验证】pass |
| 2 登录→看板→开台层 | 【已验证】pass（已取消开台） |
| 3 production build | 【已验证】pass |
| 4 product-ui-font.test | 【已验证】pass |
| stack-health / login API | 【已验证】pass（ops softMissing） |

## 5. 风险与待确认

- 本次只 vendored **latin** 可变字重；中文仍走系统 CJK 栈（与改前一致）。
- 未在 CI runner 上复跑；本地 build 与页面证据已覆盖「不访问 Google」路径。
- 旁路 dirty：`.cursor/permissions.json`、`.cursor/rules/git-local-merge-push.mdc` 未纳入本任务（未改动）。
