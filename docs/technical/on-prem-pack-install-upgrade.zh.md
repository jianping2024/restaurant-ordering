# On-prem：打升级包 / 初装包与装机升级流程

> 门店 Mode B / **local-perm**（Ubuntu 默认 `/opt/mesa`）的**唯一操作说明**。  
> 店机 = **原生 Ubuntu + Docker Engine**（Windows/WSL 全栈安装已作废）。  
> 打印 = 另机 Windows `MesaPrintAgent`（不在本包）。  
> 打包脚本：`deploy/on-prem/scripts/pack-release.sh`；升级：`deploy/on-prem/scripts/upgrade.sh`。  
> 初装细节补充见包内 `README-UBUNTU.zh.txt`（源：`deploy/on-prem/linux/README-INSTALL.zh.txt`）。  
> **技术工具清单：** [`local-perm-install-tools.zh.md`](./local-perm-install-tools.zh.md)。  
> **安全基线（端口 / RLS / 密码 / 限流 IP · 新机勾选）：** [`on-prem-security-baseline.zh.md`](./on-prem-security-baseline.zh.md) — **唯一**安全终态说明，勿在他处平行改写。  
> **多店 Tailscale / SSH 目标（scp 前必查）：** [`on-prem-store-hosts.zh.md`](./on-prem-store-hosts.zh.md) — **唯一**店机连接表；勿默认某一店。

## 1. 开发机：打发行包（初装与升级用同一 zip）

初装包和升级包是**同一种 stamped zip**（内含 `apps/web`、`deploy/on-prem`、migrations、`manifest.json`）。差别只在目标机上跑「安装」还是「升级」。

在**仓库根目录**（已 checkout 要发布的 `main` 提交）：

```bash
chmod +x deploy/on-prem/scripts/pack-release.sh
./deploy/on-prem/scripts/pack-release.sh
```

打包门禁（脚本会硬失败）：**`baseline_covered_migrations.txt` 必须覆盖仓库全部 `supabase/migrations/*.sql`（初装 pending=0）**——落后则先对本机 tip 绿库跑 `./deploy/on-prem/scripts/export-schema-baseline.sh`；`ensure_realtime_publication` 接线且含 `print_jobs`；`apps/web/Dockerfile` BuildKit npm cache；禁止 `menuImageSameOriginEnabled(process.env)`；Mode B Auth Cookie 四处必须 `getSupabaseAuthCookieOptions`（§2.3 / §3.1）；`NEXT_PUBLIC_PRINT_AGENT_GITHUB_REPO` **不得**非空默认（on-prem 靠空值隐藏下载卡）；**不得**再 `COPY apps/print-agent/VERSION`（店内推荐版 = Fiscal Agent，env 钉死或 GitHub `fiscal-agent-v*`）。

产物：

| 文件 | 用途 |
|------|------|
| `dist/mesa-on-prem-<git短sha>-<UTC>.zip` | **唯一正式包名**（交给客户 / 升级） |
| `dist/mesa-on-prem-LATEST-NAME.txt` | 记录上述正式文件名 |
| `dist/mesa-on-prem-latest.zip` | 便利拷贝，**易被覆盖，勿当唯一依据** |

解压后目录名 = zip 去掉 `.zip`；根目录有 `PACK-ID.txt`、`install-ubuntu.sh`、`manifest.json`。

店内解压落盘约定（本项目现场）：

```text
/home/remoteadmin/mesa-on-prem-<ver>/
```

拷贝示例：

```bash
scp dist/mesa-on-prem-<ver>.zip remoteadmin@<店内IP>:/home/remoteadmin/
ssh remoteadmin@<店内IP>
cd /home/remoteadmin
unzip -o mesa-on-prem-<ver>.zip
# → /home/remoteadmin/mesa-on-prem-<ver>/
```

---

## 2. 目标机：首次安装

### 2.0 新裸机初始化（远程访问 + 基础工具 + Docker）

> **一台全新的 Ubuntu 22.04/24.04 店机，只要在本地终端顺序敲完这一节，后面就能和其他店一样走 `scp` + 一行 `ssh -t` 远程装机/升级。**

1. **基础工具 + SSH（局域网和 Tailscale 都能连，不锁死 `tailscale0`）：**

   ```bash
   sudo apt update
   sudo apt install -y openssh-server curl openssl unzip rsync ca-certificates
   sudo systemctl enable --now ssh
   ```

2. **Tailscale（远程运维通道，直接带 `--ssh` 免去后台点 `Set up SSH`）：**

   ```bash
   curl -fsSL https://tailscale.com/install.sh | sh
   sudo tailscale up --ssh
   ```

   执行后会弹出一个授权链接，在浏览器点开登录并加入网络即可。完成后 Tailscale 后台这台机下面会直接出现绿色 **`SSH`** 标签（不用再手动点 `Set up SSH`）。  
   （与上面的 `openssh-server` 不冲突：走 Tailscale 时免密码/密钥很顺手，在店内局域网时仍可走常规 SSH。）

3. **（可选，运维省事）给当前用户开免密 `sudo`（省掉每次升级输密码）：**

   ```bash
   echo "$USER ALL=(ALL) NOPASSWD: ALL" | sudo tee "/etc/sudoers.d/90-nopasswd-$USER" >/dev/null
   sudo chmod 0440 "/etc/sudoers.d/90-nopasswd-$USER"
   sudo visudo -cf "/etc/sudoers.d/90-nopasswd-$USER"
   ```

   > 用 `visudo -cf` 校验语法，避免写坏 sudoers；确认输出 `parsed OK` 才算成功。  
   > **安全提醒：** 这会让该账号不用输密码就能拿管理员权限，只适合**你们自己专属管理的店机**，别把该账号密码交给店员或外人。

4. **（可选）主机防火墙 `ufw`：**

   ```bash
   sudo ufw allow 80/tcp
   sudo ufw allow 22/tcp
   sudo ufw enable
   ```

   > 开 `ufw enable` 前确认人还在店机显示器前，或 SSH 已经测通；**不要**只放行 `tailscale0`，否则店内局域网 SSH 会连不上。  
   > **不要**在路由器把 `3000` / `8000` / `54329` / `6543` 映射到公网（详见 [`on-prem-security-baseline.zh.md`](./on-prem-security-baseline.zh.md) §1）。

5. **Docker Engine + Compose v2（若机器还没装）：**

   ```bash
   # 先检查是否已装：
   docker --version && docker compose version

   # 没装则用官方脚本一键安装并把当前用户加进 docker 组：
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker "$USER"
   sudo systemctl enable --now docker
   ```

   （`usermod` 后重新登录一次终端生效；也可以直接用 `sudo` 跑后续命令。）

6. **记录新店信息并登记到店机表：**

   ```bash
   echo "user: $(whoami)"
   echo "lan:  $(hostname -I)"
   tailscale status
   ```

   把 **店名、Tailscale 主机名、Tailscale IPv4、SSH 用户名、公网域名（`<店名>.oulin.eu`）** 加到 [`on-prem-store-hosts.zh.md`](./on-prem-store-hosts.zh.md)（密码**不要**写进仓库）。

7. **从开发机测通 `scp` / `ssh`：**

   ```bash
   ssh <ssh_user>@<Tailscale主机名> 'echo ok'
   ```

   测通后即可走下面常规安装流程（也可直接用 [`on-prem-store-hosts.zh.md`](./on-prem-store-hosts.zh.md) 的一行命令模式传包安装）。

---

### 2.0b 传包并安装 Farvoo 主程序

前置：已完成 §2.0（Ubuntu 22.04/24.04、Docker Engine + Compose v2、sudo、已能 SSH/scp）。

```bash
# 1. 开发机把包 scp 到店机 ~/（一律用绝对路径；按 on-prem-store-hosts.zh.md 选目标；主机名解析失败则用 Tailscale IPv4）
scp /Users/chenjianping/Documents/restaurant-ordering/dist/mesa-on-prem-<ver>.zip <ssh_user>@<Tailscale主机名或IP>:~/

# 2. 一行 SSH 命令解压并首次安装（默认 /opt/mesa；首次若需当场编 web 加 --build-web）
ssh -t <ssh_user>@<Tailscale主机名或IP> 'unzip -o ~/mesa-on-prem-<ver>.zip -d ~ && cd ~/mesa-on-prem-<ver> && chmod +x install-ubuntu.sh && sudo ./install-ubuntu.sh'
# 指定其他目录：sudo ./install-ubuntu.sh --mesa-home /opt/mesa
```

> 首次安装会自动：`apt` 安装 `cloudflared`（不含 token）、启用开机自启 `mesa-on-prem.service` 与 `mesa-daily-cutover.timer`（每日 05:05 日切）。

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
   期望自启全为 `enabled`；live JSON 为 `{"ok":true,"status":"live","version":"<pack VER>"}`（`version` 来自 `MESA_WEB_VERSION` / `getWebAppBuildInfo`，与设置页脚同一字符串）；ready 为 `{"ok":true,"status":"ready"}`（不含 version）。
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
ADDITIONAL_REDIRECT_URLS=http://192.168.0.141/**,http://pirata.lan/**,https://pirata.farvoo.com/**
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

打印跑在**另一台 Windows**（`MesaPrintAgent`），不进 Docker。配置里的服务器地址 = 店内 Farvoo **正式入口 origin**（与浏览器打开后台一致），走 edge `:80`。

| 填法 | 是否推荐 | 说明 |
|------|----------|------|
| `http://192.168.0.141` | **推荐** | 店机局域网 IP；最稳，断公网仍可打 |
| `http://pirata.lan` | 可选 | 仅当路由器 DNS/hosts 已解析且 §2.1 白名单已含该 origin |
| `https://pirata.farvoo.com` | 不推荐作店内主配置 | 依赖 Tunnel/外网；断网或 Tunnel 挂则打印断 |
| `http://localhost` / `127.0.0.1` | **禁止** | Agent 在别的电脑上时指不到店机 |
| `http://…:3000` | **禁止作正式配置** | 见安全基线 §1；`:3000` 仅调试 |
| 宿主机 `:8000` / `:8443` | **禁止作正式配置** | 见安全基线 §1；仅 `127.0.0.1` 调试，LAN/Tailscale 勿直连 |

注意：

- **不要**尾斜杠也可以；与网页同源即可（例 `http://192.168.0.141`）
- Agent 与店机须同局域网（或能路由到该 IP）
- 改网页用的局域网名/公网域后：Auth 走 §2.1；Agent 仍优先保持 **IP**，避免 DNS 抖动影响出单

### 2.3 Realtime publication（看板不实时）

**原因：** `baseline_public.sql` 不带 `supabase_realtime` 成员；initial 的 `ALTER PUBLICATION` 又在 covered 里被跳过 → 店库常 **0 表**。与公网/局域网无关。

**打包/装机/升级（唯一修法）：** `apply-migrations.sh` **每次**跑 `schema/ensure_realtime_publication.sql`（幂等：`orders`/`table_sessions`/`bill_splits`/`print_jobs`）。`pack-release.sh` 缺文件、未调用、或 ensure 未含 `print_jobs` 则打包失败。  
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

**Mode B same-origin Auth Cookie（订上频道但无 CDC）：** 服务端 `SUPABASE_URL=http://kong:8000` 写入 `sb-kong-auth-token`；浏览器若用页面 origin 推导 Cookie 名会对不上 → Realtime **无 JWT** → RLS 滤掉 `postgres_changes`。唯一修法：`getSupabaseAuthCookieOptions()`（`apps/web/src/lib/supabase/url.ts`）在 same-origin 下固定与 `kong` host 对齐的 Cookie 名，且 **browser/server/middleware/route-handler** 四处都走该函数。升级后员工 **重新登录** 一次。`pack-release` 门禁校验四处接线。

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
| Hostname | `你的域`（如 `pirata.farvoo.com`） |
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

**唯一入口**是 Caddy `:80`（局域网与 `*.farvoo.com` Tunnel 都进这里）。访问日志在 **`mesa-on-prem-edge-1` stdout**（JSON，`duration` 单位 **毫秒**）；健康检查 `/api/health/live|ready` 不记；`apikey` / `token` / Cookie / Authorization 已脱敏或去掉。Docker 日志环：**每文件 20MB × 5**（与 web 同级，防撑盘）。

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
| 本机摘要很快，手机仍卡 | 更像手机网 / Cloudflare 路上；对比 `curl -w '%{time_total}\n' -o /dev/null -sS https://店.farvoo.com/…` |
| 无 duration 行 | 包未含新 `Caddyfile`，或 edge 未载入——执行 `stack.sh reload-edge` |

`edge/` 按目录挂载，`upgrade.sh` 会自动载入新配置且不断开连接；手工改了 `Caddyfile` 时执行：`cd /opt/mesa/current/deploy/on-prem && sudo -E ./scripts/stack.sh reload-edge`。

---

## 3. 目标机：升级（已有 `/opt/mesa`）

**必须**设置 `MESA_HOME`，否则 `upgrade.sh` 不会把包内 `apps/web` 同步进 `/opt/mesa/current`，`--build web` 编的仍是旧源码。

**不要**对含 `NEXT_PUBLIC_*` / 前端逻辑变更的包使用 `--SkipBuild`。

```bash
export MESA_HOME=/opt/mesa
cd /opt/mesa/current/deploy/on-prem
sudo -E ./scripts/upgrade.sh /home/remoteadmin/mesa-on-prem-<ver>
```

脚本顺序：备份 → stage → 同步（保留 `.env`）→ 增量 migration + **Realtime ensure（§2.3）** → rebuild web → health → `current.json`。

**活库升级迁移规则（硬）：** `MESA_MIGRATE_INCREMENTAL_ONLY=1` 时 **只**对 `mesa_schema_migrations` 里还没有的 `supabase/migrations/*.sql` 执行 SQL 再记账。**禁止**在升级路径把 `baseline_covered_migrations.txt` 整表戳进账本（那只会记账不跑 SQL；2026-10-21 Pirata：`station_print_*` / `time_slot_id` 账本已写、列不存在）。`baseline_covered` 仅在**初装**刚载入 tip `baseline_public.sql` 之后用于 pending=0。

成功标志：终端 `Upgrade OK → …`；且：

```bash
curl -sf http://127.0.0.1:3000/api/health/live >/dev/null \
  && curl -sf http://127.0.0.1:3000/api/health/ready >/dev/null \
  && echo OK
curl -sI http://127.0.0.1/auth/login | head -5
sudo /opt/mesa/bin/mesa-stack ps
```

若 health 失败但 `/`、`/auth/login` 已是 200：先以页面为准排查；旧包曾因缺少 `/api/health/*` 误报失败（现已补路由，新包应过探针）。

回滚：`sudo ./scripts/rollback.sh`（**已跑迁移则拒绝** → 用 `restore-local.sh`）。

升级成功后，`upgrade.sh` 自动清理 `releases/`，只留当前版和上一版（回滚要用）。升级失败、或重装同一个版本时不清理。主目录里的 zip 和解压文件夹不在清理范围内。

### 3.1 Web 镜像构建为何慢、缓存在哪

升级默认会 `stack up --build web`。耗时几乎全在 Docker 里的 **`npm ci` + `next build`**（店机常见十几分钟）。构建日志里的 `npm warn deprecated …` / 「old versions may be purchased…」只是弃用提示，**不是付费、不是失败**。

**店内 Docker 不跑 lint/类型检查（硬）：** 打包机已用 `npm run build -w @mesa/web` 验过同一提交。`DOCKER_BUILD=1` 时 `next.config.mjs` 跳过 eslint 与 TypeScript 检查，店机只编译 standalone 镜像。禁止再把「店内 next build 当真正的 typecheck」——Yummy 2026-12-02 在内存充足时于 “Linting and checking validity of types” 阶段 `SIGSEGV`，与业务 TS 报错无关。若日志出现 `signal: SIGSEGV` 且已 `Compiled successfully`，先确认包内是否已带上述跳过配置，不要先当成内存不足。

**Docker 层缓存（不是 `/home/remoteadmin`）**

| 位置 | 是什么 |
|------|--------|
| `/home/remoteadmin/mesa-on-prem-…` | 仅解压的升级包源码 |
| `/opt/mesa/current/` | 运行中的 Farvoo 树 |
| `/var/lib/docker/` | **镜像层与 BuildKit 缓存**（清 home **不会**清这里） |

`apps/web/Dockerfile` 的 `deps` 阶段：仅当根/`apps/web`/`packages/*` 的 `package.json` 与 `package-lock.json` **未变**，且**上一次 `npm ci` 成功写完层**时，才会显示 `CACHED` 并跳过安装。若上次 `npm ci` **`ETIMEDOUT` 失败**，该层不会留下 → 重试必须再全量装一遍（与是否动过 home 无关）。

**加速手段（写在 Dockerfile，不要在店机 shell 里敲）**

`apps/web/Dockerfile` deps 已用 `RUN --mount=type=cache,target=/root/.npm npm ci`（BuildKit）。lock 变了或上次 `npm ci` 失败时，重复下载会快很多。店机勿在 shell 敲 `RUN …`。需 Docker BuildKit（较新默认开启）。

**网络**：构建中 `npm error network read ETIMEDOUT` 是店机访问 `registry.npmjs.org` 中断。可先 `curl -I https://registry.npmjs.org/` 与 `docker run --rm node:20-bookworm-slim npm ping`；通则直接重跑同一条 `upgrade.sh`。中长期可再考虑预构建 web 镜像随包下发（见交接/后续优化），避免门店现场编译。

**打印助手安装包下载（on-prem 隐藏）**：下载卡唯一门闩是 `getPrintAgentDownloadUrls()`（无 `NEXT_PUBLIC_PRINT_AGENT_GITHUB_REPO` → null → 不渲染）。Mode B Dockerfile **不**烘入该 repo（ARG 默认空）；`pack-release.sh` 对「非空默认」fail-closed。云 / 本地 SaaS 设该变量为 `jianping2024/farvoo-fatura`（Fiscal Agent）。推荐版本唯一：`resolveRecommendedAgentVersion`（env 钉死或 GitHub `fiscal-agent-v*`），**不再** COPY `apps/print-agent/VERSION`。

---

### 3.2 从 Ops 直接升级（镜像平台）

前置条件由 `fleet-agent.sh install-timer` 一次备齐（初装和每次 `upgrade.sh` 都会执行）：每 3 分钟一次的检查任务、镜像与发布仓库地址（写在 `systemd/mesa-fleet-agent.service.in`）、下载工具 `oras`（固定版本 + 校验和）。店机**不用**手工配置，也不用登录 GHCR。

- 早于本改动的店（`fleet-agent.sh` 里没有 `install_oras`）**先用 zip 升级一次**，再从 Ops 下发；旧代理会只换网页、不跑迁移。
- 从 Ops 升级时执行的是店机**当前已装版本**的 `upgrade.sh`，对升级脚本的修改要到再下一次升级才生效。
- `oras` 没装上时升级本身仍成功，终端有 `ERROR: oras not installed` 和重试命令。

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
| 只认 `mesa-on-prem-latest.zip` | 用 stamped 名 + `PACK-ID.txt` / `LATEST-NAME.txt` |
| `upgrade.sh` 未 `export MESA_HOME=/opt/mesa` | 必须 `-E` 且带 `MESA_HOME` |
| `--SkipBuild` 跳过 web | 前端/同域/QR 相关变更必须 rebuild |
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
| 终端执行 `RUN --mount=… npm ci` | 那是 **Dockerfile** 行，改 `apps/web/Dockerfile` 后重新打包升级，不是店机 shell 命令 |
| 清 `/home/remoteadmin` 后升级又全量 `npm ci` | home 不含 Docker 缓存；多半是**上次 `npm ci` 失败未成层**或 lock 变更 |
| `npm warn deprecated` / purchased 文案 | 忽略；真失败看 `ETIMEDOUT` / `exit code` |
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
| 打包 | `deploy/on-prem/scripts/pack-release.sh` |
| 升级 | `deploy/on-prem/scripts/upgrade.sh` |
| 清经营流水 | `deploy/on-prem/scripts/purge-operational-data.sh` + `schema/purge_operational_data.sql` |
| Ubuntu 初装 | `install-ubuntu.sh` → `linux/install-mesa.sh` |
| 栈 | `$MESA_HOME/bin/mesa-stack` 或 `deploy/on-prem/scripts/stack.sh` |
| Health 实现 | `apps/web/src/lib/ops-health.ts` + `packages/shared/src/web-app-build.ts`，`/api/health/live`（含 `version`）·`ready` |
| Web 构建身份 | `MESA_WEB_VERSION` 只在构建镜像时写入（pack `manifest.version` / 平台 release id）→ `getWebAppBuildInfo`；设置页脚同串。运行时不可覆盖，否则旧程序会挂上新版本号 |
| 网页对外 origin | `apps/web/src/lib/site-origin.ts` → `getPublicWebOrigin` |
| Auth 白名单 `.env` | `$MESA_HOME/current/deploy/on-prem/.env` → `ADDITIONAL_REDIRECT_URLS`（§2.1） |
| 公网 HTTPS / Tunnel | §2.4 |
| Print Agent 服务器地址 | 店内 edge origin，见 §2.2（推荐 `http://<店内IP>`）；公网见 §2.4 |
| Realtime publication | §2.3；ensure：`schema/ensure_realtime_publication.sql` ← `apply-migrations.sh` |
| 交接总览 | `docs/on-prem-handoff.zh.md` |
| 技术工具清单 | `docs/technical/local-perm-install-tools.zh.md` |
