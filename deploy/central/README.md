# 中央服务器（ThinkCentre M715q）部署与 22 号搬家清单

这套配置把 **自托管数据库（Supabase） + `apps/ops` + `apps/web`** 一起跑在你的小主机上，直接复用仓库里现成的 `deploy/on-prem/vendor/supabase-docker`，不重复维护两套数据库配置。

---

## 一、22 号之前：把小主机“空房子”跑起来

### 1. 准备环境变量文件
```bash
cp deploy/central/.env.example deploy/central/.env
chmod 600 deploy/central/.env
```
打开 `deploy/central/.env`，重点填好这几项：
- **你的域名**：默认已填好 `app.oulin.eu` 和 `ops.oulin.eu`（`NEXT_PUBLIC_BASE_URL`、`SUPABASE_PUBLIC_URL`、`SITE_URL`、`API_EXTERNAL_URL`、`ADDITIONAL_REDIRECT_URLS`）
- **最关键的一把钥匙（公章）**：`MESA_LICENSE_LEASE_SECRET` —— **必须和原来云端 Ops 用的一模一样**，这样 `pirata`、`grande`、`yummy` 三家本地店才认新总部签的授权票。
- **Supabase 自托管密钥**：`POSTGRES_PASSWORD`、`JWT_SECRET`、`ANON_KEY`、`SERVICE_ROLE_KEY`、`SECRET_KEY_BASE`、`VAULT_ENC_KEY`、`PG_META_CRYPTO_KEY`（可用随机密钥生成工具生成）。

### 2. 启动三件套（Supabase + Web + Ops）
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
在导入数据之前，先把仓库里的 `supabase/migrations` 全量跑进中央库，确保表结构和云端一致。

### 4. 接通 Cloudflare Tunnel（公网大门 + 自动 HTTPS）
在 Cloudflare Zero Trust → Tunnels 里为 `beifen-thinkcentre-m715q` 配两条 Public Hostname：
- `ops.oulin.eu` → `http://127.0.0.1:3001`（平台 Ops + 本地店打卡/同步接口）
- `app.oulin.eu` → `http://127.0.0.1:80`（云店 + 连锁老板看板 `/chain` + Supabase 同源入口）

*(安全建议：在 Cloudflare Access 里可以给 `ops.oulin.eu/ops/*` 加一道邮箱验证码门禁，只放行你自己的邮箱；注意**不要**挡住 `/api/platform/*`，因为本地店程序要调这个接口打卡和交账。)*

### 5. 开启自动备份 & 来电自启
- **来电自启**：小主机重启按 `F1` 进 BIOS → Power → `After Power Loss` 设为 `Power On`。
- **每天凌晨 04:00 自动备份**：执行 `crontab -e` 加入一行：
  ```cron
  0 4 * * * /你的仓库路径/deploy/central/scripts/backup-central.sh >> /var/log/mesa-central-backup.log 2>&1
  ```
  如果在 `.env` 里填了 `RESTIC_REPOSITORY`（例如 Cloudflare R2），脚本会自动同步一份到异地。

---

## 二、22 号当天：10 分钟一键搬家

1. **从旧云端导出 5 家店完整数据（含登录账号密码）**：
   ```bash
   CLOUD_DB_URL="postgresql://postgres:<旧云端密码>@db.<项目ref>.supabase.co:5432/postgres" \
     ./deploy/central/scripts/migrate-from-cloud.sh export
   ```
2. **灌进小主机中央数据库**：
   ```bash
   ./deploy/central/scripts/migrate-from-cloud.sh import ./deploy/central/backups/cloud-export-xxxx.sql
   ```
3. **先自己验货**：
   - 通过 Tailscale 或临时域名打开 `http://100.125.77.98:3001/ops/login`（或新域名）登录 Ops；
   - 确认 5 家店（`pirata`、`grande`、`yummy` + 2 家云店）以及授权到期日都在。
4. **切域名**：确认无误后，把正式域名指到 Cloudflare Tunnel，旧云端留着观察一周即可彻底退役。
