# 门店局域网 HTTPS 直连方案（`<店名>.lan.oulin.eu`）

> 状态：设计已确认，待实现与 **Grande Fortuna** 试点（`grandefortuna.lan.oulin.eu`）。  
> 目标：让员工手机在餐厅 Wi-Fi 内通过**带正规 HTTPS 证书的域名**直连店机 `:443`，彻底摆脱外网抖动与 Cloudflare Tunnel 断流影响；不影响原有公网 `<店名>.oulin.eu` 与 Windows 打印代理。

---

## 1. 总体架构

```mermaid
flowchart LR
  Phone["员工手机 (店里 Wi-Fi)"] -->|"HTTPS :443 直连内网 IP"| Caddy["店机 Caddy (:443)\n官方 caddy:2.11.9-alpine"]
  Caddy --> Web["web:3000 / kong:8000"]
  Guest["客人 / 店外管理 (4G/5G)"] -->|"HTTPS"| CF["Cloudflare Tunnel\n<店名>.oulin.eu"] --> Caddy80["店机 Caddy (:80)"]
  HQ["中央机 HQ (ops.oulin.eu)\n唯一持有 DNS 令牌"] -->|"DNS-01 签发/续期\n每店独立证书"| Cert["Let's Encrypt 证书"]
  StoreAgent["店机 fleet-agent"] -.->|"缺失或剩余 <30 天才拉取"| HQ
```

### 域名约定

- **公网入口（不变）**：`https://<店名>.oulin.eu`（客人扫码、外卖、预订、店外管理；Pirata 老域名 `pirata.farvoo.com` 保持不变）。
- **员工内网直连入口（新增）**：`https://<店名>.lan.oulin.eu`（试点：`https://grandefortuna.lan.oulin.eu`）。
  - Cloudflare 中为每家启用店新增一条**仅 DNS（灰云）**的 `A` 记录，指向店机固定局域网 IP。
  - 仅连上门店 Wi-Fi / 局域网的设备可达；员工离开餐厅切回 4G/5G 后自然无法访问店内后台。
  - 两个域名的登录 Cookie 相互独立，互不影响。
  - **操作注意**：桌位二维码的链接会优先取当前打开后台的域名（见 `apps/web/src/lib/site-origin.ts`），因此**生成/打印桌位二维码仍须用公网域名 `https://<店名>.oulin.eu` 打开后台**，不要在 `*.lan.oulin.eu` 下生成，否则客人 4G/5G 扫不开。
  - **打印代理入口**：在 `*.lan.oulin.eu` 后台点配对打印代理时，下发的 `api=` 会是当前域名。Windows `MesaPrintAgent` 建议继续按原规范走 `http://<店内IP>`，不要随手在 `*.lan.oulin.eu` 下重新配对（除非确认 Windows 同网可解析且信任该证书）。

---

## 2. 安全边界与终态设计

1. **中央机 HQ 统一签发，门店不保存 Cloudflare 令牌**
   - Cloudflare API Token 无法只授权给单个子域名，因此全公司仅 HQ（`beifen-thinkcentre-m715q` / `ops.oulin.eu`）保管该令牌。
   - 每家店独立签发一张 `<店名>.lan.oulin.eu` 证书（不共用泛域名私钥）。
2. **严格租户隔离下发**
   - 新增 Ops 接口 `GET /api/platform/tls-cert`，复用现有 `authenticateOnPremInstallation`（与 `heartbeat/route.ts` 同一校验函数，使用 `license-state/platform.json` 中的 `checkinCredential`）。
   - 接口**不接受任何 query/header 指定域名**，只按认证得到的 `restaurantId` 查找绑定域名（试点期放 HQ 宿主机配置文件 `/etc/mesa-lan-tls/domains.json` 映射 `restaurantId → domain`）。
   - 未配置内网域名的门店返回 `204`；私钥不入库、不打印日志。
3. **店机零定制镜像、零升级破坏**
   - 继续使用官方 `caddy:2.11.9-alpine`（兼容 `upgrade.sh` 的 `grep '^caddy:'` 检查）。
   - 证书与站点片段落盘在 `/opt/mesa/config/tls/`（位于 `current/` 之外，升级和回滚均不覆盖），`privkey.pem` 权限固定 `600`（当前 `caddy:2.11.9-alpine` 与 `fleet-agent` 均以 root 运行可正常读取；若将来改非 root 须同步调整属主/ACL）。
   - `Caddyfile` 将现有转发规则抽成单一共享片段 `(mesa_routes)`，`:80` 原样保留，末尾使用 `import /etc/mesa-tls/*.conf`（无证书/空目录时正常启动 `:80`）；注意校验 `:80` 不会被 Caddy 自动 308 跳转到 HTTPS（以免影响 Tunnel、老设备或走 IP 的打印代理）。
   - 首次加上 `:443` 端口和 `/etc/mesa-tls` 挂载时，须由 `stack.sh up` 重建一次 `edge` 容器（升级脚本 `upgrade.sh` 已执行 `up`）；之后的证书续期只需 `reload-edge`。
   - 店机已开启 `NEXT_PUBLIC_MESA_SUPABASE_SAME_ORIGIN=1`，无需修改任何前端业务代码。
4. **省流续期与故障隔离**
   - 店机新增 `deploy/on-prem/scripts/sync-lan-tls.sh`，挂在 `fleet-agent.sh` **心跳之后、`if [[ -z "$TASK_ID" ]]` 提前退出之前**（平时 99% 没有升级任务会提前 `exit 0`，放文件末尾会导致从不执行），并用 `|| true` 保证非致命。
   - 先执行 `openssl x509 -checkend 2592000` 检查本地证书；剩余有效期 > 30 天时**不向 HQ 发任何请求**。
   - 拉取新证书后原子写入、`caddy validate` 通过才执行 `stack.sh reload-edge`。
   - `ADDITIONAL_REDIRECT_URLS` 补齐 `https://<店名>.lan.oulin.eu/**` 时须**追加到末尾**，避免影响 `tunnel-health.sh` 的 `resolve_public_origin()` 抓取公网探活域名（若同时改了 `MESA_PUBLIC_HOST_MATCH=oulin.eu`，需让 `tunnel-health.sh` 跳过 `.lan.oulin.eu`）。
   - **不要**在 `fleet-agent.sh`（每 30 秒一次）里无条件 `--force-recreate auth`（高峰期会闪断）：仅写提示，或仅在 `has_active_sessions` 为假（无活跃开台）时才触发一次 `auth` 重建。

---

## 3. 需要改动的文件清单（实现阶段）

### 扩展已有文件
- `deploy/central/compose.yaml`：给 `ops` 服务只读挂载 `/etc/mesa-lan-tls:/etc/mesa-lan-tls:ro`（并确认容器运行用户可读 `domains.json` 与私钥）。
- `deploy/on-prem/edge/Caddyfile`：抽出 `(mesa_routes)`，`:80` 调用 `import mesa_routes`，末尾追加 `import /etc/mesa-tls/*.conf`。
- `deploy/on-prem/compose.yaml`：`edge` 暴露 `${MESA_EDGE_HTTPS_PORT:-443}:443`，只读挂载 `${MESA_HOME:-/opt/mesa}/config/tls:/etc/mesa-tls:ro`。
- `deploy/on-prem/scripts/fleet-agent.sh`：心跳后、**`if [[ -z "$TASK_ID" ]]` 退出之前**非致命调用 `sync-lan-tls.sh`。
- `deploy/on-prem/scripts/tunnel-health.sh`：`resolve_public_origin()` 跳过 `.lan.oulin.eu`，避免误把内网域名当成公网 Tunnel 探活。
- `deploy/on-prem/README.md`：添加本文档入口链接。

### 新增文件
- `apps/ops/src/app/api/platform/tls-cert/route.ts`：HQ 下发本店证书接口（`authenticateOnPremInstallation` 鉴权）。
- `deploy/on-prem/scripts/sync-lan-tls.sh`：店机证书检查、拉取、校验、落盘、热重载与 `ADDITIONAL_REDIRECT_URLS` 幂等补齐。

---

## 4. Grande Fortuna 试点步骤（`grandefortuna.lan.oulin.eu`）

### A. 现场网络准备（一次性）
1. 在门店路由器为 `grandefortuna-thinkcentre-m715q` 设置 **DHCP 静态保留 IP**（如 `192.168.1.X`）。
2. 在 Cloudflare DNS（`oulin.eu`）添加记录：
   - 类型：`A`
   - 名称：`grandefortuna.lan`
   - 内容：上述固定内网 IP
   - 代理状态：**仅 DNS（灰云）**
3. 若店机开启了 `ufw`，放行局域网 `443/tcp`。
4. 若路由器开启“防 DNS 重绑定”，将 `oulin.eu` 加入白名单。
5. （推荐，扛真断外网）在门店路由器加一条本地 DNS 静态解析，将 `grandefortuna.lan.oulin.eu` 直接指向上述固定内网 IP；否则宽带完全断开时，新连 Wi-Fi 或缓存过期的手机无法从公网 DNS 解析该域名。

### B. 中央机 HQ 配置（一次性，后续新店复用）
1. 在 HQ（`beifen-thinkcentre-m715q`）安装 `acme.sh`（或 `certbot`）并配置 `oulin.eu` 的 Cloudflare DNS-01 令牌（权限仅限 Zone DNS Edit）。
2. 为 `grandefortuna.lan.oulin.eu` 签发首张证书并开启 60 天自动续期定时器。
3. 在 `/etc/mesa-lan-tls/domains.json` 写入 Grande Fortuna 的 `restaurantId → "grandefortuna.lan.oulin.eu"` 映射。

### C. 上线顺序
1. 先上线 HQ：`deploy/central/compose.yaml` 挂载 `/etc/mesa-lan-tls` 并部署 `GET /api/platform/tls-cert`。
2. 再升级试点店机到包含 `sync-lan-tls.sh`、`compose.yaml` `:443` 挂载和 `Caddyfile` 改动的版本（首次 `stack.sh up` 重建 `edge`）。
3. 最后配置 Cloudflare 灰云 `A` 记录与路由器设置，现场手机实测。

### D. 待现场确认项
- Grande Fortuna 店机当前的固定局域网 IP、路由器防 DNS 重绑定设置、`ufw` 状态。
- HQ 是否已安装 `acme.sh` / `certbot` 及 Cloudflare DNS 令牌存放位置。

---

## 5. 风险点与验证方式

### 风险点
- **跨店泄露私钥**：接口严格按认证所得 `restaurantId` 取证书，忽略任何外部域名参数；私钥不入库、不打印、店机权限 `600`。
- **缺证书拖挂 `:80`**：使用 `import /etc/mesa-tls/*.conf`，空目录原生兼容。
- **断外网过期 / DNS 不可解析**：证书 90 天有效、提前 30 天续期，连续断外网 30 天内仍正常营业；真断外网时依赖路由器本地 DNS 静态记录保证手机能解析域名。
- **DNS 重绑定拦截**：试点第一步先在店内手机实测域名解析与访问。
- **误用内网域名生成二维码 / 配对打印代理**：须保持公网域生成桌位二维码、IP 入口配对 Windows 打印代理。

### 验收清单
1. 仓库单测：`tls-cert` 接口（`401` 未授权 / `204` 未配置 / 正常仅返回本店域名证书）；`caddy validate` 同时覆盖空 TLS 目录与启用 `caddy-lan.conf` 两种形态，并确认 `:80` 不会被自动 308 跳转到 HTTPS。
2. 店内 Wi-Fi 手机访问 `https://grandefortuna.lan.oulin.eu`：正规安全小锁、无警告、正常登录、可添加桌面图标。
3. 模拟断开外网 / Cloudflare Tunnel：员工手机仍可毫秒级操作桌台与点单。
4. 原有 `https://grandefortuna.oulin.eu`、`tunnel-health.sh` 公网探活与 Windows 打印代理功能不受影响。
