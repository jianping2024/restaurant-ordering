# 中央服务器（ThinkCentre M715q）部署与运维说明

这套配置把 **自托管数据库（Supabase） + `apps/ops` + `apps/web`** 一起跑在中央主机（`beifen-thinkcentre-m715q`，`/opt/mesa-central`）上，直接复用仓库里现成的 `deploy/on-prem/vendor/supabase-docker`，不重复维护两套数据库配置。

## 当前线上分工（云端 vs 中央机已分离）

| 环境 | 承载平台 | 域名 | 数据库 | 职责 |
|------|----------|------|--------|------|
| **云端（SaaS 云店）** | Vercel（`mesa-web` / `mesa-ops`） | `https://capp.oulin.eu`（云店）<br>`https://cops.oulin.eu`（云端 Ops） | 云端 Supabase（`spgnhkaqtsbytvletpdm`） | 独立承载云店业务（含预订、外卖、邮件直连 Resend） |
| **中央机（总部 / 本地店）** | 自托管 Docker（`beifen-thinkcentre-m715q`） | `https://app.oulin.eu`（中央 web）<br>`https://ops.oulin.eu`（本地店 Ops） | 中央机自托管 Supabase | 连锁老板看板 `/chain`、本地店授权续租、数据同步接收、本地店邮件转发 |
| **本地店机（on-prem）** | 门店 Ubuntu + Docker（`/opt/mesa`） | `https://<店名>.oulin.eu` | 店机本地 Supabase | 门店日常点餐、出单、结账、打印（全本地闭环） |

> 两套数据库（云端 Supabase vs 中央/店机 Supabase）完全隔离，新增 `supabase/migrations/*.sql` 时两边需各自同步升级。

### 中央机关机影响说明

- **云店（`capp.oulin.eu` / `cops.oulin.eu`）**：完全不受影响（独立运行在 Vercel + 云端 Supabase）。
- **本地店机（on-prem）**：短时间关机照常营业；但以下依赖总部的功能会暂停：
  - 发邮件会失败（本地店机默认经中央 Ops `/api/platform/email/send` 转发）；
  - 连锁看板数据同步（`chain-sync`）、新机 `/setup` 认领、远程续费/改套餐暂停；
  - 长期关机超过离线宽限期（默认 7 天，按店 1～365 天可配）会自动暂停营业（代码内有临时豁免 `LICENSE_OFFLINE_GRACE_WAIVER_UNTIL` 至 `2026-12-31T23:59:59.999Z`）。
- **中央机自身入口（`app.oulin.eu` / `ops.oulin.eu`）**：关机期间不可访问。

---

## 部署与基础配置

### 1. 准备环境变量文件
```bash
cp deploy/central/.env.example deploy/central/.env
chmod 600 deploy/central/.env
```
打开 `deploy/central/.env`，重点填好这几项：
- **域名**：`app.oulin.eu` 和 `ops.oulin.eu`（`NEXT_PUBLIC_BASE_URL`、`SUPABASE_PUBLIC_URL`、`SITE_URL`、`API_EXTERNAL_URL`、`ADDITIONAL_REDIRECT_URLS`）
- **最关键的一把钥匙（公章）**：`MESA_LICENSE_LEASE_SECRET` —— 必须和已认领的本地店信任的签发密钥一致，这样各本地店才认中央机签的授权票。
- **Supabase 自托管密钥**：`POSTGRES_PASSWORD`、`JWT_SECRET`、`ANON_KEY`、`SERVICE_ROLE_KEY`、`SECRET_KEY_BASE`、`VAULT_ENC_KEY`、`PG_META_CRYPTO_KEY`（可用随机密钥生成工具生成）。
- **欧邻小程序取数（可选）**：`CHAIN_PARTNER_SECRET`，至少 32 位随机数（如 `openssl rand -hex 32`），与 oulin API 的同名变量一致。只在中央机配置；不配时 `/api/partner/*` 返回 404。
- **会员总密钥（可选）**：`MESA_CUSTOMER_MASTER_KEY`，用 `openssl rand -hex 32` 生成，与云端 `mesa-web`（Vercel）填同一个值，并离线备份；丢失或更换后所有会员卡失效。不配时只是不能发会员卡，其他功能照常。会员验证码邮件每天上限 `MESA_AUTH_EMAIL_DAILY_LIMIT`：中央机默认 30，云端默认 20。
- **发信配置**：`RESEND_API_KEY`、`EMAIL_FROM`（用于给本地店转发邮件）。

### 2. 启动三件套（Supabase + Web + Ops）
请在 `pack-central.sh` 打出的安装包里执行：包内的 `VERSION` 会写进 web 和 ops 镜像，已打开的页面靠它发现新版并自动刷新；缺少它时 `stack.sh` 会直接报错。
```bash
./deploy/central/scripts/stack.sh up
./deploy/central/scripts/stack.sh ps
```
确认以下服务都是 `healthy / Up`：
- `db` / `kong` / `auth` / `rest`
- `web`（本地 `:3000`）
- `ops`（本地 `:3001`）
- `edge`（本地 `:80`）

### 3. 跑齐数据库表结构（Migrations）
在导入数据或日常升级后，把仓库里的 `supabase/migrations` 跑进中央库，确保表结构与当前代码一致。

### 4. Cloudflare Tunnel（公网入口 + 自动 HTTPS）
在 Cloudflare Zero Trust → Tunnels 里为 `beifen-thinkcentre-m715q` 配置两条 Public Hostname：
- `ops.oulin.eu` → `http://127.0.0.1:3001`（本地店 Ops + 打卡/同步/邮件转发接口）
- `app.oulin.eu` → `http://127.0.0.1:80`（中央 Web + 连锁老板看板 `/chain` + Supabase 同源入口）

*(安全建议：在 Cloudflare Access 里可以给 `ops.oulin.eu/ops/*` 加一道邮箱验证码门禁，只放行你自己的邮箱；注意**不要**挡住 `/api/platform/*`，因为本地店程序要调这个接口打卡、交账和发邮件。)*

### 5. 开启自动备份 & 来电自启
- **开机自启**：`mesa-central.service` 开机时执行 `stack.sh start`，只启动已构建好的镜像，不联网、不重新构建；只有 `install-central.sh` / `stack.sh up` 才会构建。
- **来电自启**：小主机重启按 `F1` 进 BIOS → Power → `After Power Loss` 设为 `Power On`。
- **每天凌晨 04:00 自动备份**：执行 `crontab -e` 加入一行：
  ```cron
  0 4 * * * /你的仓库路径/deploy/central/scripts/backup-central.sh >> /var/log/mesa-central-backup.log 2>&1
  ```
  如果在 `.env` 里填了 `RESTIC_REPOSITORY`（例如 Cloudflare R2），脚本会自动同步一份到异地。

---

## 历史记录：从旧云端导出/导入脚本

初始搭建中央库时曾使用 `./deploy/central/scripts/migrate-from-cloud.sh`（`export` / `import`）迁移数据。现已完成拆分，云店继续留在 Vercel + 云端 Supabase，中央机仅负责总部与本地店服务；该脚本仅保留作历史迁移/灾备参考。
