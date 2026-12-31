# Mesa on-prem（门店纯本地 · Web 栈）

> 门店 = 原生 Ubuntu 22.04 / 24.04 + Docker。打印在另一台 Windows 上（farvoo-fatura 仓），不进本目录。  
> Mode A（`compose.mode-a.yaml`）仅开发机捷径。

**发布、装机、升级、回滚的唯一说明：** [`docs/technical/on-prem-pack-install-upgrade.zh.md`](../../docs/technical/on-prem-pack-install-upgrade.zh.md)  
**安全基线：** [`docs/technical/on-prem-security-baseline.zh.md`](../../docs/technical/on-prem-security-baseline.zh.md)  
**局域网 HTTPS 直连方案（`<店名>.lan.oulin.eu`，设计中 / Grande 试点）：** [`docs/technical/on-prem-lan-https.zh.md`](../../docs/technical/on-prem-lan-https.zh.md)

正式入口：`http://<店内IP>/`（edge `:80`）。桌位二维码用局域网 IP 或公网域打开后台再生成，勿用 localhost。

**Web 运行日志：** `compose.yaml` 中 `web` 使用 json-file `max-size=20m` / `max-file=5`（约 100MB 环形）；排查请直接在宿主机用 `docker compose logs web`。

**Auth 多入口白名单（易漏）：** 见上文档 **§2.1**。配置 `$MESA_HOME/current/deploy/on-prem/.env` 的 `ADDITIONAL_REDIRECT_URLS`（`http://<IP>/**` + 可选局域网名 + 公网 `https://域/**`）；改完 `mesa-stack up -d --force-recreate auth`。仅有 `SITE_URL`、后装 Tunnel 时务必补白名单。

**Print Agent 服务器地址：** 见上文档 **§2.2**。推荐 `http://<店内IP>`（edge，无 `:3000`）；勿 `localhost`；勿把公网域当店内主配置。

- 卸载：`linux/uninstall-mesa.sh`（默认保留数据）
- 开机拉栈：`mesa-on-prem.service`（`install-mesa.sh` 安装）
- 日切：`mesa-daily-cutover.timer`（Lisbon 05:05 → `scripts/daily-cutover.sh`：`nightly-close-sessions?policy=always` → 本机 backup → `record-host-load-peak.sh compare`（非致命；唯一高峰纪录 `$MESA_HOME/logs/host-load-peak-record.json`，破纪录才覆盖）；`systemctl start` 可立刻关台）
- 主机 load 高峰纪录（唯一）：`scripts/record-host-load-peak.sh`（`show` / `compare` / `seed-retained`；指标仅 `ldavg-1`）
- Tunnel 监测：`mesa-tunnel-health.timer`（每 5 分钟 → `scripts/tunnel-health.sh watch`；日志 `$MESA_HOME/logs/tunnel/`；异常排查见 [`docs/technical/tunnel-health-troubleshooting.zh.md`](../../docs/technical/tunnel-health-troubleshooting.zh.md)）

## Mode B

内部一律用 `./scripts/stack.sh`。

### 环境变量（Mode B）

| 变量 | 含义 |
|------|------|
| `SUPABASE_PUBLIC_URL` | 浏览器/Tunnel 同域入口（edge，默认 `http://127.0.0.1`，**不是** 宿主机 `:8000`） |
| `SUPABASE_URL`（compose 注入） | 容器内 `http://kong:8000`（仅服务端；宿主机 Kong 口仅 `127.0.0.1`，见 vendor `docker-compose.yml`） |
| `NEXT_PUBLIC_MESA_SUPABASE_SAME_ORIGIN` | `1` 时浏览器用 `window.location.origin` |
| `SITE_URL` | Auth 站点 URL = 局域网 edge origin（无尾斜杠） |
| `ADDITIONAL_REDIRECT_URLS` | Auth 回调白名单：`origin/**` 逗号分隔；须含店内 IP，有 Tunnel/局域网名则一并写入（见 §2.1） |
| `MESA_TUNNEL_ORIGIN` | 可选；仅 bootstrap 时自动并入白名单。后装 Tunnel 须手改 `ADDITIONAL_REDIRECT_URLS` |
| `MESA_ON_PREM=1` | 开启 `/setup` 等本机安装行为 |
| `MESA_EDGE_PORT` | 同域网关端口，默认 `80` |

## 备份与恢复（⑥）

```bash
export MESA_HOME=/opt/mesa
./scripts/backup-local.sh
./scripts/restore-local.sh [--Force] backups/<stamp>
```

- 无 `config/backup.env`（见 `config/backup.env.example`）时：**只本地成功**，上传标记 `skipped`。
- 配置 `RESTIC_REPOSITORY` + `RESTIC_PASSWORD`（及 S3 凭证）后自动 restic 上传；失败为 `pending_retry`，**不挡营业**。
- 店机用 cron / systemd timer 调度（Ubuntu）；**已删除** Windows `MesaOnPremBackup` 计划任务路径。

## Mode A（仅开发）

```bash
supabase start
./scripts/generate-env.mode-a.sh
docker compose -f compose.mode-a.yaml up --build -d web
```

## 打印

Windows `MesaPrintAgent`「服务器地址」= 店内 Mesa 正式入口（与后台同源）。详见 [`docs/technical/on-prem-pack-install-upgrade.zh.md`](../../docs/technical/on-prem-pack-install-upgrade.zh.md) **§2.2**。

- **推荐：** `http://<店内IP>`（edge `:80`，无 `:3000`）
- **可选：** 已解析的局域网名（如 `http://pirata.lan`）
- **禁止：** `localhost` / `127.0.0.1`（Agent 在另一台机时）
- **勿作店内主配置：** 公网 Tunnel 域（断外网/Tunnel 则打印断）

Agent 的源码和发布在 farvoo-fatura 仓。

## 目录

| 路径 | 说明 |
|------|------|
| `linux/init-store-machine.sh` | 初始化裸机（也可 `--check` 老店） |
| `linux/install-mesa.sh` | 首次安装 |
| `scripts/upgrade.sh` / `rollback.sh` | 升级 / 回滚，共用 `scripts/lib/release.sh` |
| `edge/Caddyfile` | 同域网关：`/` → web，`/auth/v1|/rest/v1|/realtime/v1|…` → Kong（勿用宽 `/auth/*`）；JSON 访问耗时日志见 §2.5 |
| `scripts/edge-access-summary.sh` | 从 edge docker logs 汇总 p50/p95/慢请求（店机排障） |
| `compose.yaml` + `scripts/stack.sh` | Mode B |
| `compose.mode-a.yaml` | Mode A |
| `vendor/supabase-docker/` | 官方自托管 Compose |
| `schema/baseline_public.sql` | Mode B schema baseline |
