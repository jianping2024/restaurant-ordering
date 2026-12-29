# AGENTS.md

Guidance for AI coding agents in this repository.

## Priority (conflicts)

1. Safety and data protection  
2. Tenant isolation and RLS  
3. User-requested scope  
4. Behavior-change structure — `.cursor/rules/analysis-before-code.mdc` + skill `mesa-analyze-before-code` + `.cursor/rules/best-practice-not-patches.mdc` (best-practice end-state only; never lead with补丁). Wins over “minimal patch” / “copy nearby layout” when those leave a second representation of the same step/label/mapping  
5. Token-saving (search limits, concise output)  
6. Style / formatting  

Do not broaden the task unless the user asks.

**This file:** stack, commands, repo map, domain invariants, DB how-to, which checks, safety.  
**Not this file:** analyze-first, end-state/reuse gates, branching, commit permission → `analysis-before-code.mdc` + `best-practice-not-patches.mdc` + `.cursor/skills/mesa-analyze-before-code/`. Doc nav → `project-rules.mdc`.

## Stack

- Next.js 14 App Router, React 18, TypeScript strict, Tailwind; Supabase (Auth/DB/RLS); Fiscal/print Agent in **farvoo-fatura**; Vercel; CI Node 20 + **npm** (`package-lock.json`; no yarn/pnpm/bun unless asked).

## Commands

| Action | Command |
|--------|---------|
| Web (local Docker Supabase) | `npm run dev` → `0.0.0.0:3000` |
| Web (cloud) | `npm run cloud` |
| Web (stage) | `npm run stage` |
| Ops | `npm run dev:ops` → `:3001` |
| Lint | `npm run lint`（或 `-w @mesa/web` / `@mesa/ops`） |
| Typecheck | `npm run typecheck`（或 `typecheck:web` / `typecheck:ops`） |
| Build web / ops | `npm run build` / `npm run build:ops`（**push** 门禁，不是 commit） |
| Agent gates | `bash scripts/agent-gates/gate.sh scan\|uat\|check\|build\|status` |
| Migrations | [`docs/db-migration-runbook.zh.md`](./docs/db-migration-runbook.zh.md) — per environment; ask before each cloud push |
| Release / upgrade / install a store or central | skill `mesa-pack-upgrade` |

Print / Fiscal Agent：源码与发布在 **farvoo-fatura**（`fiscal-agent-v*`），不在本仓。

## Layout

- `apps/web` — tenant product (`@/*` → `src/*`)
- `apps/ops` — platform ops
- `packages/shared` — `@mesa/shared`
- Print / Fiscal Agent — **farvoo-fatura** repo（本仓不再含 `apps/print-agent`）
- `supabase/migrations` — append only; do not edit applied history
- `docs/` — product/design/technical truth

## Coding invariants

- Prefer nearby **idiom/style**; do **not** copy a parallel data/copy shape when analysis requires one end-state representation. Do not add private mint helpers that only wrap/forward into a public twin — one function per capability. Runtime auth is `can`/`requirePermission` only — never add a parallel role/mode whitelist beside capability. Middleware session bypass lives only in `middleware-session-policy.ts` (matcher + early-return).
- **No API polling except named realtime fallback** — see `.cursor/rules/no-polling-except-fallback.mdc` (lifecycle one-shots OK; interval fetch of read models forbidden).
- Scope to requested behavior; `@/*` imports; no service keys on the client; restaurant-scoped queries/APIs.
- UI: `src/components/ui` + brand tokens.
- Tables: `table_id` = UUID; `display_name` = label; print payloads need both; no legacy `table_number`; receipts never show table UUIDs.
- **Domain-specific `sole X` invariants** (guest bill, staff checkout, menu/guest catalog, dish cards, recommended rail, kitchen prep tray/header, dashboard lists/analytics, storefront, media storage, guest Realtime client, browser UUID) live in [`docs/agent-sole-index.zh.md`](./docs/agent-sole-index.zh.md) — **read only the matching domain section before editing that domain.**

## Database

- Schema: read `docs/ai-schema.md` first. Open migrations only for exact SQL/RLS/indexes/defaults. Update `ai-schema.md` when schema changes.
- **Local before push:** before `git push` that includes `supabase/migrations/**`, or before cloud `supabase db push`, apply pending migrations on local Docker first (`db push --local --include-all` / `migration up --local --include-all`). Never leave local tip behind cloud/files — `.cursor/rules/local-db-before-push.mdc` + `docs/db-migration-runbook.zh.md`.

## Checks

**Shared gate (Claude Code · Codex · Cursor):** sole runner `bash scripts/agent-gates/gate.sh` — detail in [`scripts/agent-gates/README.md`](./scripts/agent-gates/README.md). Hooks: `.claude/settings.json` + `.codex/hooks.json` + **Cursor** `.cursor/hooks.json`（`mesa-gate-shell.sh` / `mesa-gate-browser.sh`）call the same script.

- **Commit gate (hard):** before any product `git commit`: scoped **lint + typecheck** must **pass** — `npm run lint -w @mesa/web|@mesa/ops` + `npm run typecheck -w @mesa/web|@mesa/ops` (or `gate.sh check`). Do **not** require `npm run build` at commit time. `next dev` / UAT ≠ lint/typecheck.
- **Push gate:** production **build paused** before `git push`（太慢）— do **not** require `gate.sh build` / `next build` to push. Commit gate already covers lint+typecheck.
- **Store release:** CI builds the image; `bash scripts/check-on-prem-release.sh` must pass on that commit first — see `.cursor/rules/on-prem-pack.mdc`.
- Fiscal Agent：变更与 tag 在 farvoo-fatura 仓；本仓不跑 Go agent 门禁。
- Migration/RLS: verify tenant isolation; not only happy paths. No broad web unit suite — add targeted tests when justified. Fix narrow failures; do not loop full-project builds on every commit.
- **清冗余 before UAT (hard):** after implement, **before** starting product UAT: scan this task’s surface for dead exports / parallel live forms / forward-only wrappers and remove confirmed finds — see `.cursor/rules/redundancy-cleanup-before-uat.mdc`. Do not start UAT with known redundancy left “以后再清”.
- **UAT machine evidence (hard):** `uat.md` needs `## 测试项` + `## 证据`; append via `gate.sh uat-evidence -- <cmd>` (`exit=0`); narrative-only pass is rejected. Web/ops/packages → evidence must include `mesa-local-uat`.
- **Hook order:** browser MCP blocked on uncommitted product WIP until `gate.sh scan` (report under `.mesa-agent-gates/<branch>/scan.md`); `git commit` blocked until `scan` + `uat` + `check` match the tree fingerprint; `git push` does **not** require a build marker. Any edit invalidates markers.
- **Functional delivery gate:** behavior/UI/API changes need localhost product UAT **pass** (`mesa-local-product-test`) before commit/merge/done — see `.cursor/rules/uat-before-delivery.mdc`. Lint/unit/build alone is not product UAT.
- **Sole index:** product “sole X” retrospectives live in [`docs/agent-sole-index.zh.md`](./docs/agent-sole-index.zh.md) by domain — read the matching section before editing that domain.

## Boundaries

- **Git shipping:** local branch → local merge to `main` → push only when the user asks. Do not open GitHub PRs, enable auto-merge, or push/merge `origin/main` from Cloud/Background Agents unless explicitly asked in-thread. See `.cursor/rules/git-local-merge-push.mdc`.
- Never commit secrets (`.env.local`, keys, JWTs, pairing codes, customer data). Never print env/tokens/cookies in replies.
- New timestamped migrations only; do not weaken RLS, service-role, staff auth, print JWT, rate limits.
- Careful: checkout, billing, transfer/merge, auto-close, print claim. No hard-delete of live tables/ops records unless product requires it.
- No dependency / lockfile changes unless user approves. No destructive commands (`rm -rf`, db reset, force push, etc.) without explicit approval. Never `supabase db reset` without explicit permission in-thread.
- Localhost product UAT (`mesa-local-product-test` / `local-product-testing.mdc`): standing auth for documented accounts, product API writes, and browser MCP on localhost (`user-chrome-devtools` / `cursor-ide-browser`) — no per-step confirm; `.cursor/permissions.json` allowlists browser MCP; only DB wipe still needs ask.
- Stop and ask when requirements/schema/behavior are unclear.

## Token discipline

- Plan 2–4 search/edit bullets before tools. Search before broad reads. Default inspect **3–5** files; if more, stop and explain why / ask. Concise replies; no full-file dumps, pasted code, huge logs, or nonessential progress chatter. Minimal diff **when end-state allows** — not “add onto a duplicated shape and dedupe later.”

## Retrospectives

If the user catches copy-then-dedupe or the same agent mistake twice, **prefer adding an executable rule to `scripts/agent-gates/check-ui-components.mjs` (or a targeted check in `gate.sh check`) over growing prose docs**. Only add **one line** to the matching domain section of [`docs/agent-sole-index.zh.md`](./docs/agent-sole-index.zh.md) when the rule cannot be checked mechanically — **do not** grow this file’s body with product sole rules.

**Before editing a product domain:** read only that domain’s section in `docs/agent-sole-index.zh.md` (guest-bill / staff-checkout / menu-guest / kitchen-floor / dashboard / print-onprem / platform / process).

**Process reminders (stay here):** commit never without `gate.sh check`; UAT needs machine evidence (`gate.sh uat` + `## 证据`); Cursor uses `.cursor/hooks.json` → same `gate.sh` as Claude/Codex; never stash/restore foreign WIP; land deletes this-task worktree/branch; evidence not fortune-telling — see `.cursor/rules/evidence-based-conclusions.mdc` and `accurate-zh-wording.mdc`.
