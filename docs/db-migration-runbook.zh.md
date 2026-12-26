# 数据库迁移执行手册

新增 `supabase/migrations/*.sql` 后，按本手册让每个环境的库都跟上。

## 有哪些库

| 环境 | 怎么更新 | 谁来触发 |
|------|----------|----------|
| **本机开发** | `supabase db push --local --include-all` | agent / 开发者 |
| **门店**（每店一个库） | 升级时自动跑（`apply-migrations.sh`） | 用户在 Ops 点升级 |
| **中央机** | `install-central.sh` 自动跑 | 用户在中央机安装 |
| **云端**（`capp.oulin.eu`，Supabase `spgnhkaqtsbytvletpdm`，仍有店在用） | `supabase db push --linked` | agent，**每次先问用户** |

staging 已停用。推 `main` 会让 Vercel 更新云端**网页**，但**不会**更新云端数据库：有新迁移时要告诉用户，并问要不要推。

## 约定

- 只新增带时间戳的文件，**不改已经执行过的文件**。
- 同一次改动更新 `docs/ai-schema.md`。
- 顺序：本机 → 其他环境。`git push` 含迁移前，本机必须已执行（`.cursor/rules/local-db-before-push.mdc`）。
- 发布门店版本前，`deploy/on-prem/schema` 的基线要包含全部迁移；落后时跑 `./deploy/on-prem/scripts/export-schema-baseline.sh`。`scripts/check-on-prem-release.sh` 会检查。
- 新函数写 `REVOKE ALL … FROM PUBLIC, anon, authenticated`，再按需授权。

## 本机

```bash
supabase status                                   # 未启动则 supabase start
supabase db push --local --include-all --yes
supabase migration list --local | tail -5         # 两列应一致
```

`supabase db reset` 会清空数据，必须用户当场同意。

## 云端（用户同意之后）

```bash
supabase link --project-ref spgnhkaqtsbytvletpdm --yes
supabase db push --linked --include-all --dry-run # 先看会执行哪些
supabase db push --linked --include-all --yes
supabase migration list --linked | tail -5
```

再打开 `https://capp.oulin.eu/api/health/ready` 确认正常。

## 常见问题

| 现象 | 处理 |
|------|------|
| `IPv6 is not supported...` | 先 `supabase link`，再 `db push`；或升级 CLI |
| 新迁移的时间戳早于已执行的 | 加 `--include-all`（上面的命令已带） |
| 与远端历史冲突 | 不改旧文件；新建迁移修复，必要时人工核对 `supabase_migrations.schema_migrations` |
| 门店升级报 `migrate-precheck` | 数据不符合要求，库未改动。按日志清理数据后重新下发 |
