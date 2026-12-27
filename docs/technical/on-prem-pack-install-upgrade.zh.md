# 店机：发布、装机、升级、回滚

> 门店（Ubuntu + Docker，默认 `/opt/mesa`）的**唯一操作说明**。  
> 店机**不编译、不传 zip**：安装、升级、回滚用的都是 GitHub Actions 发布的同一个版本。  
> 打印 = 另机 Windows Fiscal Agent（farvoo-fatura 仓）。  
> 中央机（`app.oulin.eu` / `ops.oulin.eu`）是另一套流程：[`../../deploy/central/README.md`](../../deploy/central/README.md)。  
> **安全基线：** [`on-prem-security-baseline.zh.md`](./on-prem-security-baseline.zh.md) · **店机连接表：** [`on-prem-store-hosts.zh.md`](./on-prem-store-hosts.zh.md) · **工具清单：** [`local-perm-install-tools.zh.md`](./local-perm-install-tools.zh.md)

| 要做什么 | 怎么做 |
|----------|--------|
| 发布新版本 | 推标签 `mesa-web-v*`（§1） |
| 开新店 | 初始化机器 → 安装 → 公网 → 认领（§2） |
| 升级 | Ops 页面点「升级」（§3） |
| 回滚 | Ops 页面点「回滚」（§3.2） |

## 1. 发布新版本

在已经推到 `main` 的提交上打标签并推送（推送要用户同意）：

```bash
git tag mesa-web-v<YYYY.MM.DD>-<后缀> <commit> && git push origin mesa-web-v<YYYY.MM.DD>-<后缀>
```

`.github/workflows/on-prem-release.yml` 依次：检查提交（`scripts/check-on-prem-release.sh`）→ 构建镜像 → 验证镜像的版本号和密钥 → 签名并发布 → 像店机一样下载并验签 → 登记到 Ops。产物有两个，店机匿名即可下载：

| 产物 | 内容 |
|------|------|
| `ghcr.io/jianping2024/mesa-web:<版本>` | 网页镜像 |
| `ghcr.io/jianping2024/mesa-release:<版本>` | `manifest.json`（按 digest 指定网页镜像）、全部迁移、`deploy/on-prem` 脚本、`SHA256SUMS` 及签名 |

- 版本号 = 标签去掉 `mesa-web-`，例如 `v2026.12.26-han9`。
- **签名：** `scripts/sign-on-prem-release.sh` 用 GitHub Secrets 里的 `COSIGN_PRIVATE_KEY` 签整个发布包，没有私钥就不能发布。店机用**已装版本**里的 `release-signing.pub` 验证（只需 `openssl`）。换密钥：先用旧私钥发布一个带新公钥的版本，各店都升级后，再换成新私钥。
- `main` 的 CI（lint、类型检查）是**另一条**流程。两条都成功，才能说这个版本可以下发。
- 检查报「baseline is behind」：在迁移齐全的本机库上跑 `./deploy/on-prem/scripts/export-schema-baseline.sh`，提交后再发布。

---

## 2. 开新店

### 2.0 初始化裸机

1. 在店机上装好 Ubuntu 22.04 / 24.04（x86_64），打开终端，让它能被连上：

   ```bash
   sudo apt update && sudo apt install -y openssh-server && hostname -I
   ```

2. 在开发机上传脚本并运行（同一局域网，用上一步显示的 IP）：

   ```bash
   scp <仓库绝对路径>/deploy/on-prem/linux/init-store-machine.sh <ssh_user>@<局域网IP>:~/ && ssh -t <ssh_user>@<局域网IP> 'sudo bash ~/init-store-machine.sh'
   ```

3. 脚本停在 Tailscale 登录时，打开它显示的链接登录。这一步只能由人完成。

脚本会装好基础工具、SSH、Tailscale、Docker、`oras`，设好时区（Europe/Lisbon）和自动对时，关闭休眠；最后逐项检查，并打印一行登记信息，填进[店机表](./on-prem-store-hosts.zh.md)。可以重复运行，只补缺的。

| 参数 | 作用 |
|------|------|
| `--check` | 只检查，不改动。老店也能用 |
| `--passwordless-sudo` | 可选：这个用户以后用 `sudo` 不输密码。只用于我们自己管理的机器 |
| `--firewall` | 可选：防火墙只放行 SSH 和 80 端口 |

不要在路由器上把 `3000` / `8000` / `54329` / `6543` 映射到公网。

### 2.0b 安装

`<版本>` 填 Ops「版本」里最新的可用版本：

```bash
ssh -t <ssh_user>@<Tailscale主机名> 'oras pull ghcr.io/jianping2024/mesa-release:<版本> -o ~/mesa-<版本> && sudo bash ~/mesa-<版本>/deploy/on-prem/linux/install-mesa.sh'
```

中途失败（例如断网）就重跑同一条。已经装好的店会被拒绝：升级走 §3。安装会一并设好开机自启、每日 05:05 日切、公网监测和从 Ops 升级所需的检查任务。

---

### 2.0c 绑定公网 Cloudflare Tunnel（必做）

1. 在 Cloudflare 面板为本店新建 Tunnel + Public Hostname（Service URL 填 `http://127.0.0.1:80`，域名按 `<店名>.oulin.eu`）。
2. 复制页面右侧 **`Tunnel token`**（`eyJhIjoi...` 那一长串；**不要**直接用 Cloudflare 页面默认的 `cloudflared.exe` / `sudo cloudflared service install`，会漏 `--protocol http2` 和健康检查）。
3. 在开发机经 `ssh -t`（或已在店机终端内去掉 `ssh -t ... '...'` 外壳）执行：

```bash
ssh -t <ssh_user>@<Tailscale主机名或IP> 'sudo MESA_HOME=/opt/mesa /opt/mesa/current/deploy/on-prem/scripts/setup-cloudflared-tunnel.sh --token "<粘贴你的Token>" --origin https://<店名>.oulin.eu'
```

> 该脚本会自动安装/接管 `cloudflared` systemd 服务、启用开机自启并强制 `--protocol http2`（公网 Realtime 必选）。详细排查见 **§2.4**。

---

### 2.0d 认领门店、检查自启与验收

1. **认领门店：** 店机浏览器打开 **`http://127.0.0.1/setup`**（同域 edge 默认 **`:80`**，不要用 `:3000` 当正式入口），输入云 Ops 安装码 + 店主密码 → 跳转 `/auth/login`。
2. **Auth 多入口白名单（必查，见 §2.1）：** 把 `https://<店名>.oulin.eu/**` 追加到 `/opt/mesa/current/deploy/on-prem/.env` 的 `ADDITIONAL_REDIRECT_URLS`，然后重建 Auth：
   ```bash
   ssh -t <ssh_user>@<Tailscale主机名或IP> 'sudo /opt/mesa/bin/mesa-stack up -d --force-recreate auth'
   ```
3. **局域网与 Print Agent：** 局域网正式入口为 `http://<店内IP>/`；Print Agent「服务器地址」按 **§2.2** 填局域网 edge origin（勿 `localhost` / `:3000`）。
4. **一键检查开机自启与健康探针：**
   ```bash
   systemctl is-enabled docker ssh tailscaled mesa-on-prem.service mesa-daily-cutover.timer cloudflared
   curl -sS http://127.0.0.1:3000/api/health/live
   curl -sS http://127.0.0.1:3000/api/health/ready
   curl -sS http://127.0.0.1/api/health/live
   ```
   期望自启全为 `enabled`；live JSON 为 `{"ok":true,"status":"live","version":"<版本>"}`（与设置页脚同一字符串）；ready 为 `{"ok":true,"status":"ready"}`（不含 version）。
5. **安全基线验收：** [`on-prem-security-baseline.zh.md`](./on-prem-security-baseline.zh.md) §5（Kong 仅 loopback、正式入口无 `:3000`/`:8000`、密码策略、勿对公网暴露库口）。

**内置超管（prem only，店主影子）：** 安装脚本会 `POST /api/setup/ensure-prem-builtin-admin`。登录名 `admin`，默认密码 `centos(123)`。不改 `owner_id`、不进员工列表；认领前不可登录，认领后与店主同一套身份（`loadOwnerRestaurantForUser`）。

### 2.1 Auth 多入口白名单（必查，易漏）

配置文件（唯一手改处）：

```text
$MESA_HOME/current/deploy/on-prem/.env
# 默认：/opt/mesa/current/deploy/on-prem/.env
```

| 变量 | 作用 |
|------|------|
| `SITE_URL` | Auth 主站点 origin = 局域网 edge（例 `http://192.168.0.141`，**无**尾斜杠） |
| `ADDITIONAL_REDIRECT_URLS` | GoTrue `GOTRUE_URI_ALLOW_LIST`：凡用来打开网页并登录的 origin，都要写成 `origin/**`，逗号分隔 |
| `MESA_TUNNEL_ORIGIN` | 可选；bootstrap 时若设置会**自动**并入白名单。Tunnel **后装**时不会自动补——必须手改 `ADDITIONAL_REDIRECT_URLS` |

**默认装机**往往只有 `SITE_URL=http://<店内IP>`，**没有** `ADDITIONAL_REDIRECT_URLS` / `MESA_TUNNEL_*`。仅用 IP 打开一般够用；一旦加了公网域或局域网域名登录，缺白名单会出现回调/登录失败。

示例（按店替换 IP / 域名；**追加勿覆盖**已有项）：

```text
SITE_URL=http://192.168.0.141
ADDITIONAL_REDIRECT_URLS=http://192.168.0.141/**,http://pirata.lan/**,https://pirata.oulin.eu/**
```

说明：

- `http://<店内IP>/**`：局域网正式入口（建议始终保留）
- `http://<局域网名>/**`：可选（路由器 DNS / hosts，如 `pirata.lan`）；DNS 可后配，白名单可先写
- `https://<公网域>/**`：Cloudflare Tunnel 等公网入口；**有 Tunnel 就必须写**，不要只依赖 `SITE_URL`
- 仅写 `ADDITIONAL_REDIRECT_URLS` 即可生效；`MESA_TUNNEL_ORIGIN` 可有可无（便于对照，不替代白名单）
- 桌位码：少用不稳定的 `.local`（mDNS）；优先稳定 IP、路由器局域网名或公网域

改完后**重建 Auth**（只 `restart` 可能吃不到新 `.env`）：

```bash
sudo /opt/mesa/bin/mesa-stack up -d --force-recreate auth
# 确认：
sudo grep -E '^(SITE_URL|ADDITIONAL_REDIRECT|MESA_TUNNEL)=' /opt/mesa/current/deploy/on-prem/.env
```

初装就带 Tunnel 时，也可在 bootstrap 设 `MESA_TUNNEL_ORIGIN=https://你的域`，避免事后漏补。

局域网自测（SSH 店机）：

```bash
curl -sS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/api/health/live
curl -sS -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3000/api/health/ready
curl -sS -o /dev/null -w "%{http_code}\n" http://192.168.0.141/
# 未登录访问后台常见 307/302，说明路由通
curl -sS -o /dev/null -w "%{http_code}\n" http://192.168.0.141/dashboard/settings/staff
```

### 2.2 Print Agent「服务器地址」

打印跑在**另一台 Windows**（Fiscal Agent），不进 Docker。配置里的服务器地址 = 店内 Farvoo **正式入口 origin**（与浏览器打开后台一致），走 edge `:80`。

| 填法 | 是否推荐 | 说明 |
|------|----------|------|
| `http://192.168.0.141` | **推荐** | 店机局域网 IP；最稳，断公网仍可打 |
| `http://pirata.lan` | 可选 | 仅当路由器 DNS/hosts 已解析且 §2.1 白名单已含该 origin |
| `https://pirata.oulin.eu` | 不推荐作店内主配置 | 依赖 Tunnel/外网；断网或 Tunnel 挂则打印断 |
| `http://localhost` / `127.0.0.1` | **禁止** | Agent 在别的电脑上时指不到店机 |
| `http://…:3000` | **禁止作正式配置** | 见安全基线 §1；`:3000` 仅调试 |
| 宿主机 `:8000` / `:8443` | **禁止作正式配置** | 见安全基线 §1；仅 `127.0.0.1` 调试，LAN/Tailscale 勿直连 |

注意：

- **不要**尾斜杠也可以；与网页同源即可（例 `http://192.168.0.141`）
- Agent 与店机须同局域网（或能路由到该 IP）
- 改网页用的局域网名/公网域后：Auth 走 §2.1；Agent 仍优先保持 **IP**，避免 DNS 抖动影响出单

### 2.3 Realtime publication（看板不实时）

**原因：** `baseline_public.sql` 不带 `supabase_realtime` 成员；initial 的 `ALTER PUBLICATION` 又在 covered 里被跳过 → 店库常 **0 表**。与公网/局域网无关。

**打包/装机/升级（唯一修法）：** `apply-migrations.sh` **每次**跑 `schema/ensure_realtime_publication.sql`（幂等：`orders`/`table_sessions`/`bill_splits`/`print_jobs`）。发布检查 `scripts/check-on-prem-release.sh` 会确认其中有 `print_jobs`。  
**不要**只靠一条会被 `baseline_covered` 跳过的 migration。

**已装店应急 / 抽查：**

```bash
docker exec -it supabase-db psql -U postgres -d postgres -c "
SELECT tablename FROM pg_publication_tables
WHERE pubname='supabase_realtime' ORDER BY 1;
"
# 若缺表，升含 ensure 的包，或临时：
# ALTER PUBLICATION supabase_realtime ADD TABLE
#   public.orders, public.table_sessions, public.bill_splits, public.print_jobs;
```

员工须在列表页 `/dashboard/waiter`；详情页楼面 Realtime 按设计休眠。勿用轮询冒充修复。

**Mode B same-origin Auth Cookie（订上频道但无 CDC）：** 服务端 `SUPABASE_URL=http://kong:8000` 写入 `sb-kong-auth-token`；浏览器若用页面 origin 推导 Cookie 名会对不上 → Realtime **无 JWT** → RLS 滤掉 `postgres_changes`。唯一修法：`getSupabaseAuthCookieOptions()`（`apps/web/src/lib/supabase/url.ts`）在 same-origin 下固定与 `kong` host 对齐的 Cookie 名，且 **browser/server/middleware/route-handler** 四处都走该函数。升级后员工 **重新登录** 一次。`scripts/check-on-prem-release.sh` 检查四处都已使用。

### 2.4 局域网仍是 HTTP，公网改 HTTPS（Tunnel）要做的事

店内 edge 继续 `http://<店内IP>/`；公网用 Cloudflare Tunnel 到 `https://你的域`。**不是**整机装证书，而是加一条公网 https 入口。

**一家店一条 Tunnel**（connector 装在该店机）。初装已 apt 装好 `cloudflared`。Cloudflare 面板先 Create Tunnel + Public Hostname（Service = `http://127.0.0.1:80`），再在店机绑 token（勿把多店 hostname 挂在同一条仅连着 A 店的 Tunnel 上）。

```bash
cd /opt/mesa/current/deploy/on-prem
sudo MESA_HOME=/opt/mesa ./scripts/setup-cloudflared-tunnel.sh \
  --token '<Zero Trust 复制的 connector token>' \
  --origin https://grandefortuna.oulin.eu
# 脚本会：service install → unit 加 --protocol http2 →
#   追加 ADDITIONAL_REDIRECT_URLS → force-recreate auth
# （包已装过则可加 --skip-apt）
```

#### Cloudflare / cloudflared（必做）

**面板（Zero Trust → Networks → Tunnels → 该 Tunnel → Public Hostname）**

| 项 | 填法 |
|----|------|
| Hostname | `你的域`（如 `pirata.oulin.eu`） |
| Service | **`http://127.0.0.1:80`**（店机 Caddy edge；**禁止** `:3000`） |
| WebSockets | Cloudflare 域 **Network → WebSockets = On**（一般默认开） |

**店机 `cloudflared`：强制 `http2`（公网 Realtime 关键）**

默认 `protocol=auto` 常走 **QUIC**，到源站时容易丢掉 `Upgrade: websocket` → Agent 日志 `websocket: bad handshake` → 掉 polling。

本店常见是 **token 安装、没有 `config.yml`**。改 unit：

```bash
sudo systemctl cat cloudflared
# 看 ExecStart；常见：
# /usr/bin/cloudflared --no-autoupdate tunnel run --token-file /etc/cloudflared/token
```

编辑 `/etc/systemd/system/cloudflared.service`，在 `tunnel` 与 `run` 之间加 `--protocol http2`：

```ini
ExecStart=/usr/bin/cloudflared --no-autoupdate tunnel --protocol http2 run --token-file /etc/cloudflared/token
```

```bash
sudo systemctl daemon-reload
sudo systemctl restart cloudflared
sudo journalctl -u cloudflared -n 30 --no-pager
# 日志须出现 protocol=http2，不要 quic
```

若用 `config.yml`（少见），在文件顶层加一行 `protocol: http2` 后重启同样服务。

**不要**让 Print Agent / 深链用 `http://公网域`：Cloudflare 会 301→https，Go 跟随重定向时 **POST 变 GET** → heartbeat / routing / token 全 **405**。公网域一律 **`https://`**。

#### Tunnel 健康监测（装机/升级自带）

发行包装入 `scripts/tunnel-health.sh` + `mesa-tunnel-health.timer`（每 5 分钟增量扫 journal + 本机/公网 health）。

**公网探测域名：** 从 `.env` 的 `ADDITIONAL_REDIRECT_URLS` 取第一个 host 含 `MESA_PUBLIC_HOST_MATCH` 的 `https://…`（进程环境优先，否则读 `.env`，默认 `farvoo`；Grande Fortuna 等非 farvoo 域写 `MESA_PUBLIC_HOST_MATCH=oulin`）。**不读** `MESA_TUNNEL_ORIGIN`。找不到只记 WARN，**不退出失败**；journal + 本机探针照做。

**日志（耐久目录，不被升级覆盖）：**

| 路径 | 内容 |
|------|------|
| `/opt/mesa/logs/tunnel/latest.txt` | 最近一次人话摘要 |
| `/opt/mesa/logs/tunnel/events.jsonl` | 追加异常事件 |
| `/opt/mesa/logs/tunnel/journal.cursor` | journal 游标（去重） |

```bash
# 一次检测
sudo /opt/mesa/current/deploy/on-prem/scripts/tunnel-health.sh check

# 今天异常汇总
sudo /opt/mesa/current/deploy/on-prem/scripts/tunnel-health.sh since today

# 看最近摘要 / 原始事件
cat /opt/mesa/logs/tunnel/latest.txt
tail -50 /opt/mesa/logs/tunnel/events.jsonl

# 已装店若升级时非 root：手动启用 timer
sudo MESA_HOME=/opt/mesa /opt/mesa/current/deploy/on-prem/scripts/tunnel-health.sh install-timer
systemctl list-timers mesa-tunnel-health.timer
```

#### Farvoo 侧清单

| 步骤 | 做什么 |
|------|--------|
| 1. Auth 白名单 | `.env` 的 `ADDITIONAL_REDIRECT_URLS` **追加** `https://你的域/**`（保留 `http://IP/**`）；`mesa-stack up -d --force-recreate auth`（§2.1） |
| 2. 网页验收 | `https://你的域` 登录、看板；Realtime 无推送 → 含 Cookie 修复的包后 **重新登录**（§2.3） |
| 3. 打印助手版本 | Mode B 用 **≥ 0.3.57**（claim 带 `api_base`，避免错误 proto → `ws://`）。**Cloud（Vercel）先用 0.3.56**，勿用 ≥0.3.57 |
| 4. Agent 服务器地址 | 店内主填 **`http://<店内IP>`**（§2.2）。必须走公网时填 **`https://你的域`**（禁止 http），并 **重新配对** |
| 5. 下载 / 配对页 | 下载用相对 `/api/downloads/...`；本机 pair 的 `api=` 用浏览器 `location.origin`。勿信 Tunnel 的 `X-Forwarded-Proto=http` |
| 6. 抽查 | `curl -sI https://你的域/api/health/live`；Agent：`Realtime: connected and subscribed`；试打一张 |
| 7. Tunnel 监测 | 见上；`check` / `since today` / `latest.txt` |

**为何容易坑：** 外网 https，Tunnel→Caddy 常仍报 `X-Forwarded-Proto=http`；再叠加 QUIC 丢 WebSocket 升级头。Mode B claim 优先 Agent 的 `https://` `api_base`；cloudflared 用 **http2**。

### 2.5 Edge 访问耗时（顾客/员工「卡不卡」）

**唯一入口**是 Caddy `:80`（局域网与 `*.oulin.eu` Tunnel 都进这里）。访问日志在 **`mesa-on-prem-edge-1` stdout**（JSON，`duration` 单位 **毫秒**）；健康检查 `/api/health/live|ready` 不记；`apikey` / `token` / Cookie / Authorization 已脱敏或去掉。Docker 日志环：**每文件 20MB × 5**（与 web 同级，防撑盘）。

**不改业务代码**；只多写访问行。店内量级下对延迟可忽略。

```bash
# 最近 1 小时分位数 + 按路径 p95 + 慢请求（默认 ≥1000ms）
/opt/mesa/current/deploy/on-prem/scripts/edge-access-summary.sh

# 晚饭窗口 / 更严阈值
/opt/mesa/current/deploy/on-prem/scripts/edge-access-summary.sh --since 3h --slow-ms 500

# 原始行（可选）
docker logs --since 30m mesa-on-prem-edge-1 2>&1 | grep '"duration"' | tail
```

**怎么读：**

| 现象 | 含义 |
|------|------|
| 摘要里 p95 已很高（如 >1000ms） | 店内上游（Web/Kong/库）或入口处理慢——先查路径 Top |
| 本机摘要很快，手机仍卡 | 更像手机网 / Cloudflare 路上；对比 `curl -w '%{time_total}\n' -o /dev/null -sS https://店.oulin.eu/…` |
| 无 duration 行 | edge 未载入新 `Caddyfile`——执行 `stack.sh reload-edge` |

`edge/` 按目录挂载，`upgrade.sh` 会自动载入新配置且不断开连接；手工改了 `Caddyfile` 时执行：`cd /opt/mesa/current/deploy/on-prem && sudo -E ./scripts/stack.sh reload-edge`。

---

## 3. 升级和回滚

### 3.1 从 Ops 升级

[ops.oulin.eu/ops/upgrades](https://ops.oulin.eu/ops/upgrades) 选门店和版本，点「升级」。店机每 30 秒查一次任务，然后自动：下载版本 → 验签 → 下载镜像 → 等没有开着的桌子（「立即升级」则不等）→ 向 Ops 确认任务仍有效 → 备份 → 同步文件（保留 `.env`、认领信息和数据）→ 只跑还没跑过的迁移 → 换镜像 → 健康检查 → 回报 Ops。

- 执行升级的是店机**当前已装版本**的 `upgrade.sh`。对升级脚本的修改，要到再下一次升级才生效。
- 换镜像时网关会留住请求，正在用的页面不会断。
- 成功后只留当前版和上一版的文件和网页镜像。
- 切换前 Ops 没有确认（任务已取消、版本已停用、连不上），就不切换。
- 失败时，数据库允许就自动退回原来的版本。结果先写在店机的 `/opt/mesa/logs/fleet-task-result`，送到 Ops 后才删，断网或断电不会变成「成功」。
- **活库只跑账本里没有的迁移**（`MESA_MIGRATE_INCREMENTAL_ONLY=1`）。禁止把 `baseline_covered_migrations.txt` 整表记进活库账本：那样只记账、不执行（2026-10-21 Pirata 因此缺列）。

验收（只读）：

```bash
ssh <ssh_user>@<Tailscale主机名> 'cat /opt/mesa/config/current.json /opt/mesa/logs/LAST_UPGRADE.json; curl -s http://127.0.0.1/api/health/live'
```

健康检查通过**不等于**店能用，还要确认有人真正登录成功。

Ops 连不上店机时，在店机手动做同一件事：

```bash
ssh -t <ssh_user>@<Tailscale主机名> 'oras pull ghcr.io/jianping2024/mesa-release:<版本> -o ~/mesa-<版本> && sudo /opt/mesa/current/deploy/on-prem/scripts/upgrade.sh ~/mesa-<版本>'
```

### 3.2 回滚到上一版

在 Ops 点「回滚」。店机用本地保留的上一版切回去：不下载、不备份、**不动数据库**。能不能退由店机自己判断（`rollback.sh --check`），不能退时按钮变暗并写明原因。回滚后这家店**暂停升级**，单店、批量和分批发布都不会再下发，直到在 Ops 点「恢复升级」。

第一次升级到带这项功能的版本之后，按钮才可用。Ops 连不上店机时，在店机手动做同一件事（不会在 Ops 留下暂停标记）：

```bash
ssh -t <ssh_user>@<Tailscale主机名> 'sudo /opt/mesa/current/deploy/on-prem/scripts/rollback.sh'
```

如果新版本已经跑过上一版不认识的迁移，脚本会拒绝并列出是哪些：这时发布修复版本，或用 `restore-local.sh` 恢复备份（会丢失备份之后的数据）。`--Force` 可以越过，只在确认旧程序能用新表结构时使用。只能退一版。

---

## 4. 升级后业务验收（二维码）

网页对外 origin 跟**当前打开后台的地址**走（`getPublicWebOrigin`）：

| 怎么打开后台 | 生成的桌位/员工登录码 |
|--------------|------------------------|
| `http://192.168.x.x/` | 局域网 URL（手机同 Wi‑Fi 可扫） |
| `https://店的公网域/` | 公网 URL |
| `http://localhost/` 或 `127.0.0.1` | **仅本机**；别人扫码打不开店内机 |

给客人的码：用局域网 IP 或公网域开后台再生成；不要用 localhost。

---

## 5. 常见错误

| 错误 | 正确做法 |
|------|----------|
| 正式入口用 `:3000` | 正式用 edge `:80` → `http://<IP>/` |
| Tunnel / 局域网域名登录失败 | 查 §2.1：`.env` 补 `ADDITIONAL_REDIRECT_URLS=…/**`，`--force-recreate auth` |
| 只有 `SITE_URL`、无白名单 | 常见；纯 IP 可暂用。有公网域或 `*.lan` 登录时必须补白名单 |
| 公网已 https，登录/打印仍怪 | 查 **§2.4**（白名单 + Agent 版本 + 重新配对；勿信 `X-Forwarded-Proto=http`） |
| 公网 Realtime `bad handshake` / 掉 polling | §2.4：`cloudflared` 加 `--protocol http2`，日志确认非 quic；Service 指 `:80` |
| 公网域用 `http://` → Agent 405 | Cloudflare 301 后 POST→GET；改 `https://` 并重配 |
| Print Agent 填 localhost / `:3000` / 公网域 | 查 §2.2：店内主填 `http://<店内IP>`；公网 https 见 §2.4 |
| Cloud Agent ≥0.3.57 Realtime 不通 | 已知：claim 误用网站域名当 `supabase_url`；Cloud 暂用 **0.3.56** |
| 扫码下单成功但前台不实时 | §2.3：publication；Mixed Content → same-origin 无参 inline；WS 已 join 但无 CDC → Auth Cookie 名（`getSupabaseAuthCookieOptions`），升级后重新登录 |
| Caddy 宽匹配 `/auth/*` | 只代理 `/auth/v1/*` 等，避免抢走 Next `/auth/login` |
| 升级失败立刻 Restore | 先 curl 登录页与 `/api/health/*`；确认是否误报 |
| `/setup` 认领 `restaurants_plan_check` / `restaurant_insert_failed` | 旧包：约束已是 `basic\|pro` 但列默认仍是 `free`，认领未写 `plan`。升含 `20261020120000` + tip baseline（covered 齐、初装 pending=0）及认领写 `plan` 的包；Ops **重新签发安装码**（云端码已消耗）后再认领 |
| `/setup` `config_persist_failed` / `EACCES` … `license-state/platform.json` | 宿主机 `license-state` 被 sudo 建成 root 属主，web（uid **1001**）写不进。`sudo chown -R 1001:1001 $MESA_HOME/current/deploy/on-prem/license-state`；新装/升级脚本已 chown。云端码若已消耗 → Ops 再发码 |

---

## 5.1 清理日常经营数据（保留配置）

联调 / 试营业后若要清空开台、订单、结账、打印队列，**保留**菜单、桌位、员工、License、打印助手配对：

```bash
# 建议先备份
sudo -E MESA_HOME=/opt/mesa bash /opt/mesa/current/deploy/on-prem/scripts/backup-local.sh

sudo -E MESA_HOME=/opt/mesa bash /opt/mesa/current/deploy/on-prem/scripts/purge-operational-data.sh --i-understand-wipe-ops-data
# 只看行数、不删：加 --dry-run
```

表清单与「清 / 留」写在 `deploy/on-prem/schema/purge_operational_data.sql` 文件头注释。不可恢复；缺确认参数脚本会拒绝执行。

---

## 6. 相关路径

| 用途 | 路径 |
|------|------|
| 发布 | `.github/workflows/on-prem-release.yml` + `scripts/check-on-prem-release.sh` |
| 初始化裸机 | `deploy/on-prem/linux/init-store-machine.sh` |
| 安装 | `deploy/on-prem/linux/install-mesa.sh` |
| 升级 / 回滚 | `deploy/on-prem/scripts/upgrade.sh` / `rollback.sh`（共用 `lib/release.sh`） |
| 清经营流水 | `deploy/on-prem/scripts/purge-operational-data.sh` + `schema/purge_operational_data.sql` |
| 栈 | `$MESA_HOME/bin/mesa-stack` 或 `deploy/on-prem/scripts/stack.sh` |
| Health 实现 | `apps/web/src/lib/ops-health.ts` + `packages/shared/src/web-app-build.ts`，`/api/health/live`（含 `version`）·`ready` |
| Web 构建身份 | `MESA_WEB_VERSION` 只在 CI 构建镜像时写入（= 版本号）→ `getWebAppBuildInfo`；设置页脚同串。运行时不可覆盖，否则旧程序会挂上新版本号 |
| 网页对外 origin | `apps/web/src/lib/site-origin.ts` → `getPublicWebOrigin` |
| Auth 白名单 `.env` | `$MESA_HOME/current/deploy/on-prem/.env` → `ADDITIONAL_REDIRECT_URLS`（§2.1） |
| 公网 HTTPS / Tunnel | §2.4 |
| Print Agent 服务器地址 | 店内 edge origin，见 §2.2（推荐 `http://<店内IP>`）；公网见 §2.4 |
| Realtime publication | §2.3；ensure：`schema/ensure_realtime_publication.sql` ← `apply-migrations.sh` |
| 交接总览 | `docs/on-prem-handoff.zh.md` |
| 技术工具清单 | `docs/technical/local-perm-install-tools.zh.md` |
