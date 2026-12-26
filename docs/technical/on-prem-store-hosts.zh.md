# On-prem 店机清单（Tailscale / SSH）

> **唯一**店机连接与 scp/升级目标表。新开店只在本文件加一行，勿在聊天规则里平行抄一份。  
> **禁止**把 Linux/SSH/网页密码写进本仓库（含本文件、规则、示例 env）。凭据见本机 Agent 个人 store：`on-prem-store-credentials.md`（不入库）。

相关：发布 / 装机 / 升级 [`on-prem-pack-install-upgrade.zh.md`](./on-prem-pack-install-upgrade.zh.md) · 工具 [`local-perm-install-tools.zh.md`](./local-perm-install-tools.zh.md) · 安全 [`on-prem-security-baseline.zh.md`](./on-prem-security-baseline.zh.md)

## 使用约定（agent / 人）

1. **先读本表再 scp / SSH**，按店名选行；**禁止**默认某一店（例如一律 Pirata）。
2. 用户只说「scp 上去 / 升店机」而未点名 → **先问是哪一家**（或对照本表列出让用户选）。
3. 升级门店走 Ops，不用传文件；装新店和回滚的命令见[说明书](./on-prem-pack-install-upgrade.zh.md)。
4. 要在店机或中央机上跑 `sudo` 时，agent **不代跑**，给用户一行可复制的 `ssh -t` 命令。

5. Tailscale 主机名以 `tailscale status` 为准；变了就改本表。

## 店机表

| 店名（口语） | Tailscale 主机名 | Tailscale IPv4 | 常见局域网 | SSH 用户 | SSH 认证备注 | `MESA_HOME` | 备注 |
|---|---|---|---|---|---|---|---|
| Pirata | `pirata-ms-7e05` | `100.83.99.13` | （现场 LAN） | `remoteadmin` | 本机经 Tailscale 时常为身份信任（`Authenticated using "none"`），**不代表已配密钥** | `/opt/mesa` | Mode B 样板店；公网 `https://pirata.oulin.eu`（旧域名 `pirata.farvoo.com` 仍可解析） |
| Grande Fortuna | `grandefortuna-thinkcentre-m715q` | `100.122.40.70` | `192.168.1.199`（曾见） | `grandefortuna` | 需密码（或后续改 key / Tailscale SSH）；**无**本机「none」信任时勿假定能免密 | `/opt/mesa` | ThinkCentre M715q；公网 `https://grandefortuna.oulin.eu` |
| Yummy | `yummy-thinkcentre-m715q` | `100.116.205.70` | （现场 LAN） | `yummy` | 需密码（或 Tailscale SSH）；勿假定免密 | `/opt/mesa` | ThinkCentre M715q；公网 `https://yummy.oulin.eu` |
| Han Ponta Delgada | `hanpontadelgada-thinkcentre-m715q` | `100.83.117.56` | （现场 LAN） | `hanpontadelgada` | Tailscale SSH 已开（首次连走 Tailscale 身份验证） | `/opt/mesa` | ThinkCentre M715q；公网 `https://hanpontadelgada.oulin.eu` |
| 中央 / Ops（HQ） | `beifen-thinkcentre-m715q` | `100.125.77.98` | — | `beifen` | Tailscale / SSH；打包用 `deploy/central/scripts/pack-central.sh` | `/opt/mesa-central` | ThinkCentre M715q；`app.oulin.eu` / `ops.oulin.eu` |

### SSH 目标写法

```text
<ssh_user>@<Tailscale主机名>
# 例
remoteadmin@pirata-ms-7e05
grandefortuna@grandefortuna-thinkcentre-m715q
yummy@yummy-thinkcentre-m715q
hanpontadelgada@hanpontadelgada-thinkcentre-m715q
```

### 公网域名约定

- 店机公网域名统一用 `<店名>.oulin.eu`（如 `pirata.oulin.eu`、`grandefortuna.oulin.eu`、`yummy.oulin.eu`），新店照此命名。域名写在上表「备注」列。
- **中央机（总部 / 本地店）**：`app.oulin.eu`（中央 web / 连锁看板 `/chain`）、`ops.oulin.eu`（本地店 Ops）。
- **云端（Vercel + 云端 Supabase）**：`capp.oulin.eu`（云店）、`cops.oulin.eu`（云端 Ops），与中央机完全分离（详见 [`../../deploy/central/README.md`](../../deploy/central/README.md)）。

### 新店怎么加

1. 在新裸机运行 `init-store-machine.sh`（[说明书](./on-prem-pack-install-upgrade.zh.md) **§2.0**），它会打印主机名、IP 和 SSH 用户。  
2. 在上表加一行。  
3. 密码只写入本机 Agent 个人 store 的 `on-prem-store-credentials.md`（或 Will 当面告知），**永不 commit**。  
4. 从开发机用 `ssh <ssh_user>@<Tailscale主机名> 'echo ok'` 试通。

## 与 Cursor 站立规则

Cursor User Rule 里若仍只写 Pirata：以**本文件**为准；排障/scp/升级前打开本表选店。  
诊断只读、不代跑 `sudo upgrade.sh` 的约定不变。
