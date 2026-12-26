# 多店一键升级 / 版本回滚 — 方案评审稿

- **状态：** 已实施（2026-12）。本文只留作设计依据；**现在怎么操作看** [`on-prem-pack-install-upgrade.zh.md`](./on-prem-pack-install-upgrade.zh.md)
- **日期：** 2026-12-26
- **范围：** Mode B / local-perm 门店（店内 Docker + 本机 Postgres 为营业权威）
- **相关：** [`on-prem-pack-install-upgrade.zh.md`](./on-prem-pack-install-upgrade.zh.md)、[`ADR-004-on-prem-entitlement.md`](../decisions/ADR-004-on-prem-entitlement.md)、[`on-prem-store-hosts.zh.md`](./on-prem-store-hosts.zh.md)
- **非范围：** 云 SaaS（Vercel）发版；打印助手 Fiscal Agent 发版（另仓）；店机首次装机（仍走 install 包）；Supabase vendor / Postgres 大版本升级（只上报，不自动）

---

## 0. 一句话结论（供评审先读）

**最佳实践不是「自建一个完整 Vercel」或「只接一个开源舰队工具就完事」，而是：**

1. **制品**：从第一天起只有一种——GHCR 里的 **OCI 制品**（预构建 web 镜像按 digest 固定 + 用 ORAS 打包的迁移/脚本），**cosign 签名 + SLSA provenance**；离线通道是同一格式导出的 OCI layout，不另设 zip 故事。  
2. **店内执行**仍走现有 `upgrade.sh` / `rollback.sh` / `restore-local.sh` 语义（备份 → 迁移 → 起栈 → 健康检查），但改为「换 digest」而不是店内 `next build`。  
3. **控制面**只做「每店期望版本 + 分环发布 + 任务状态」；店内 Agent 拉取、验签、执行。**控制面没有任何远程执行通道**——它被攻破也只能在已签名版本里挑。  
4. **回滚判据**是「目标版本与当前 schema 是否兼容」（expand/contract + CI 迁移 lint 产出的兼容窗口），**不是**「这次是否跑过迁移」；不兼容时以 **fix-forward** 为主，恢复备份是最后手段。

没有免费第三方能**单独**替你们保证「点回滚时本机营业库也安全」。能省的是制品分发、签名与机队 UI；**餐厅升级语义必须自建一层薄规则**。

---

## 1. 目标与非目标

### 1.1 目标（产品话）

| # | 目标 |
|---|---|
| G1 | 运营在 Ops **`/ops/upgrades`** 一个界面第一眼看到：**每家店在线/离线状态 + 最后心跳时间**、当前版本、期望版本、最近一次升级成败与耗时 |
| G2 | 对选定门店「一键升到某版本」（店内自动跑与今天手工 `upgrade.sh` 等价的流程） |
| G3 | 对选定门店「一键回滚」——**在兼容窗口内**秒级回到上一版本；不兼容时明确引导 fix-forward 或「恢复备份」，不假成功 |
| G4 | 单店失败不影响其他店；断网宽限内店机能继续营业（升级可延后，不绑架收银） |
| G5 | 与现有许可 check-in / 吊销模型共存，不另开一套「影子许可证」 |
| G6 | **按门店分环发布**：试点店 → 部分门店 → 全部；任一环失败自动暂停后续环 |

### 1.2 非目标（本阶段不做）

- 把店内营业库迁到云端、或改成「云权威」
- 店机上 Kubernetes / 全量 GitOps 重做栈（可作为远期选项，见 §5）
- **单店内**灰度（一半客人新版一半旧版）——单店单版本。注意：这与 G6「按门店分环」不是一回事，后者在范围内
- 无人值守强制升级（营业中静默改库）——切换只在窗口内（见 §6.1-5）
- 替代 Vercel 云端 SaaS 发版体验
- Supabase vendor 镜像集 / Postgres 大版本自动升级（Agent 只上报版本）

---

## 2. 当前事实（已证实）

依据仓库脚本与 ADR，不是推测：

| 事实 | 依据 |
|---|---|
| 店内升级主路径是人工：`pack-release` → scp → 解压 → `sudo -E upgrade.sh <包目录>` | `docs/technical/on-prem-pack-install-upgrade.zh.md` §3；`on-prem-store-hosts.zh.md` |
| `upgrade.sh` 顺序：备份 → stage → 同步 → **增量迁移** → **店内 rebuild web** → health → 写 `current.json` / `LAST_UPGRADE.json` | `deploy/on-prem/scripts/upgrade.sh` |
| `rollback.sh`：若 `LAST_UPGRADE.migrationsApplied=true` → 拒绝文件回滚，要求 `restore-local.sh` | `deploy/on-prem/scripts/rollback.sh:49` |
| `rollback.sh` 回滚 = 同步旧源码后 `stack.sh up --build web` **重新编译**，不是切回同一个制品 | `deploy/on-prem/scripts/rollback.sh:91` |
| ADR-004 §7：**Upgrade: offline package only — no upgrade API** | `docs/decisions/ADR-004-on-prem-entitlement.md` |
| 店内 Postgres 是营业权威；平台只做许可 / 登记 | ADR-001/002、ADR-004 |
| 已有许可 check-in 通道（店 → 平台），且按 ADR-004 只在业务边界触发、不做周期轮询；升级通道目前没有 | ADR-004 Consequences |
| 发票号由 Fiscal Agent（farvoo-fatura）开出，店内库只存 `invoice_no` / `document_id` 副本 | `apps/web/src/app/api/print-agent/bill-syncs/[id]/ack/route.ts` |
| 防重复开票在 Agent SQLite，按 `source_sale_id`（= `bill_splits.id`）+ 范围幂等；Web 首开入队不查已开 | farvoo-fatura `apps/fiscal-agent/internal/fiscal/service/bill_sync_auto_issue.go:180-193`；`apps/web/src/lib/bill-sync-enqueue.ts` |
| 交接清单「⑦ 升级回滚」仍为演练未闭环 | `docs/on-prem-handoff.zh.md` |

### 2.1 评审中发现的现有脚本缺陷（P0 必修）

| # | 缺陷 | 位置 | 后果 |
|---|---|---|---|
| D1 | 迁移阶段失败时写 `migrationsApplied: false`。但 `apply-migrations.sh` 每个文件单独事务，第 k 个失败时前 k-1 个已提交 | `upgrade.sh:255-257` | `rollback.sh` 会放行文件回滚——正是本方案要禁止的情况；P2 按钮若读此字段会亮错 |
| D2 | 迁移 SQL（`sql_exec_file_tx`）与 ledger 记账（`INSERT INTO mesa_schema_migrations`）不在同一事务 | `apply-migrations.sh:263-267` | 两步之间中断 → 已生效的迁移未记账，下次升级重跑 |
| D3 | 回滚靠店内重新编译 | `rollback.sh:91` | 慢、不可复现、可能在店机才暴露编译失败 |

**痛点（业务表述，非根因猜测）：** 店数增加后，人肉 scp + SSH + sudo 成本高、易漏店、难统一看版本；「像 Vercel 一样随时回滚」与「已打库迁移」在现有脚本里是**刻意互斥**的——而互斥的判据本身（D1）还不可靠。

---

## 3. 硬约束（任何方案都绕不开）

1. **库在店里。** 迁移只在该店 Postgres 执行；回滚应用 ≠ 回滚 schema。  
2. **不兼容的 schema 变更一旦成功，应用回滚不安全。** 兼容性必须由 CI 判定并写进制品清单，不靠人记。  
3. **营业优先。** 升级失败应可停在可收银状态；不能靠「半升级」凑合。  
4. **安全边界。** 平台不持有可改营业库的万能能力；**控制面只下发「期望版本 ID」，不下发命令**；店内只执行**验签通过**的制品。  
5. **与 ADR-004 §7 冲突。** 若要做远程一键升级，**必须修订 ADR**（评审项），不能偷偷加 API。  
6. **防降级。** Agent 拒绝安装 `migrations_head` 早于本机已应用 head 的版本（含被篡改的期望版本）。

---

## 4. 终态形状（推荐的最佳实践）

> 评审通过后，系统里每种概念只保留一种表示。

| 概念 | 唯一表示 |
|---|---|
| **可安装版本** | 一个 `release_id` = GHCR 中一组 **OCI 制品**：`mesa-web@sha256:…`（预构建镜像）+ `mesa-release@sha256:…`（ORAS 打包：迁移、`deploy/on-prem` 脚本、manifest）；均有 cosign 签名与 SLSA provenance |
| **离线 / 断网通道** | 同一制品经 `oras copy` / `skopeo copy` 导出为 **OCI layout** 目录（U 盘携带）；店内验签路径与在线一致。**不**保留第二种 zip 格式 |
| **兼容窗口** | 制品 manifest 字段 `rollback_compatible_to: <release_id>`（由 CI 迁移 lint 计算），表示「本版 schema 下，可安全运行的最老应用版本」 |
| **门店在线状态（最基本）** | 复用 `restaurant_installations` 身份；店机 Agent 周期心跳更新 `last_seen_at`（推荐周期 2–5 分钟；连续 ≥3 个周期或 ≥15 分钟无心跳判为**离线**），并在 `/ops/upgrades` 顶部汇总在线 / 离线 / 待升级 / 失败数量 |
| **门店当前版本** | 店内 `current.json` + `LAST_UPGRADE.json` 上报的 `release_id` / `web_digest` / `migrations_head` / `supabase_vendor_commit` / `elapsedSeconds` |
| **门店期望版本** | 平台侧每店一条 `desired_release_id`（Ops 写入，或由分环发布推进） |
| **发布环** | 平台侧 `rollout`：有序门店环（ring 0 试点 → ring 1 → …），每环成功率门槛；失败自动暂停 |
| **一次升级任务** | 平台任务记录：目标版本、类型（`upgrade` / `rollback` / `restore_backup`）、状态（queued/downloading/staged/applying/committed/rolled_back/failed/cancelled）、失败阶段、是否已越过迁移点 |
| **店内执行器** | 唯一：店内 Agent 调用现有 `upgrade.sh` / `rollback.sh` / `restore-local.sh`（改造后读 digest）；**禁止**平行第二套「只 docker pull、不跑迁移」的升级路径 |

**人话：** 运营改的是「这家店该在哪个版本」；店里的程序验签、对齐；对齐方式永远是那套脚本语义，不是另发明一套。

```
[CI]  build → 迁移 lint（算兼容窗口）→ 推 OCI 制品 → cosign 签名 + provenance
        │
        ▼
[GHCR 制品仓]  ←─ 离线：oras/skopeo 导出 OCI layout（同一格式）
        │
[Ops / 控制面]  设 desired_release_id / 分环推进 / 看任务     （无远程执行）
        │  店内主动拉取（HTTPS 出站，无入站端口）
        ▼
[店内 Agent]  拉期望 → 拉制品 → 验签 + 防降级 → 预拉镜像 → 窗口内调 upgrade.sh
             → 健康检查通过才 commit，否则在兼容窗口内自动回滚 → 上报
        │
        ▼
[/opt/mesa + 本机 Postgres]  ← 营业权威不变
```

---

## 5. 候选方案对比（利弊）

### 方案 A — 维持现状（人工 pack + scp + upgrade.sh）

| 利 | 弊 |
|---|---|
| 零新攻击面；符合现行 ADR-004 §7 | 店一多必漏；无统一版本看板 |
| 脚本与文档已熟 | 「一键」不成立；回滚仍靠 SSH + 店内重编译 |
| 适合 1–3 店试点期 | 与「每店一键部署/回滚」目标不符 |

**适用：** 继续短期运维；**不作为**目标终态。

---

### 方案 B — 仅 GHCR / 镜像仓（无控制面）

| 利 | 弊 |
|---|---|
| 制品标准、可签名、可缓存；解决「传 zip 慢」与店内编译 | **没有**期望版本、没有一键、没有舰队视图 |
| 可与任何后续方案叠加 | 现场仍要人决定何时 `pull` / 何时 upgrade |
| 费用：GitHub 小规模私有包通常可接受 | 「像 Vercel」的错觉最大——镜像仓 ≠ 发布平台 |

**结论：** 作为**制品层必选基建，且从 P1 起就上**（不是 P3 再换），不是完整方案。

---

### 方案 C — Portainer CE + Edge Agent / Komodo（或同类免费机队 UI）

| 利 | 弊 |
|---|---|
| 开源可自托管；多机看栈、远程部署 Compose | **不懂** Mesa 迁移账本、兼容窗口、许可 |
| 少写 Ops UI | 容易出现「只换容器、没跑迁移」的平行路径 |
| 上手快 | 权限模型是「能管 Docker 就能改店」，等于给控制面远程执行能力，违反 §3-4 |
| | 回滚按钮默认是「上一镜像」，会无视兼容窗口 |

**结论：** **不推荐**，包括只读监控（版本视图 P0 已在 Ops 自建，再挂一套 UI 是第二种表示）。

---

### 方案 D — Kubernetes GitOps（k3s + Fleet / Flux）

| 利 | 弊 |
|---|---|
| 业界声明式期望状态最成熟；版本=Git commit | 每店引入 k3s 运维成本高（现网是 Docker Compose Mode B） |
| 回滚「应用层」清晰 | 数据库迁移仍要 Job/钩子自建；schema 兼容问题不消失 |
| 开源免费 | 与当前 `/opt/mesa` 交付手册大改；培训与故障面变大 |

**结论：** **店数到数十、有专职 SRE 时**再评估；当前阶段不是最佳实践。

---

### 方案 E — Balena / 商业边缘舰队

| 利 | 弊 |
|---|---|
| 设备舰队、版本、回滚 UX 较完整 | 绑厂商；免费档有限；迁移语义仍要嵌自建 |
| | 与现有许可/ADR 叠床架屋 |

**结论：** 不推荐作为 Mesa 主路径，除非未来硬件锁定该生态。

---

### 方案 F — 自建薄控制面（Ops 期望版本 + 店内 Agent）★ 推荐

| 利 | 弊 |
|---|---|
| 与许可 check-in、门店登记同一信任域（`restaurant_installations`） | 要写/维护 Agent + Ops 页 + 任务状态（有工程量） |
| **唯一执行路径**可强制走现有脚本 → 迁移/回滚规则不漂 | 需修订 ADR-004 §7 |
| 一键升级/回滚的产品语义可控（按兼容窗口灰掉非法回滚） | 不是「零成本第三方」 |
| 信任落在制品签名上，控制面只能选已签名版本 | Agent 以 root 运行（需 Docker），必须收窄能力面：无命令通道、固定脚本、固定参数 |

**结论：** 在「店内库权威 + 已有 upgrade/rollback 语义 + 少量门店要一键」约束下，这是**最佳实践终态**。Agent 状态机直接借鉴 Mender（见方案 H），不自创。

---

### 方案 G — Coolify / CapRover 等自托管 PaaS

| 利 | 弊 |
|---|---|
| 一键部署体验好 | 设计目标是「一台（或几台）云主机多应用」，不是「每店本地权威库」 |
| 开源 | 与 Mode B `/opt/mesa`、本机 Supabase 叠床架屋 |

**结论：** 不匹配本产品拓扑。

---

### 方案 H — Mender（开源 OTA）+ 自定义 Update Module

| 利 | 弊 |
|---|---|
| 成熟的 OTA 状态机：Download → ArtifactInstall → ArtifactCommit / ArtifactRollback，state scripts 钩子 | 服务端组件重（多服务 + 数据库），自托管运维成本不低 |
| 分组部署、分阶段发布、制品签名、审计现成 | 第二套设备身份与权限体系，与 `restaurant_installations` / 许可并存 |
| Update Module 可调用 `upgrade.sh`，保持唯一执行路径 | 迁移兼容语义仍需自建 |

**结论：** 当前店数下**不采用**，但作为 F 的设计参照：F 的店内任务状态机、「健康检查通过才 commit」、分环发布照搬其模型。店数和人手明显增长后可与 D 一起复评。

---

## 6. 推荐方案详述（方案 F）

### 6.1 组件

1. **制品发布（CI）**  
   - 在 CI 预构建 web 镜像（`apps/web/Dockerfile`，已有 `MESA_WEB_VERSION` 门禁），推 GHCR，按 **digest** 引用，永不使用浮动 tag。  
   - 迁移 SQL、`deploy/on-prem` 脚本、manifest 用 **ORAS** 打成 OCI artifact，同推 GHCR。  
   - **cosign** 签名两个制品；`actions/attest-build-provenance` 生成 SLSA provenance。验签公钥装机时写入店机（或 keyless + 离线 bundle，评审二选一，见 §9）。  
   - **迁移 lint 门禁（Squawk）**：对本版新增迁移检查破坏性变更与锁风险；CI 据此计算 `rollback_compatible_to`。遵循 **expand/contract**：第 N 版只扩展（加列/表、可空约束），收缩（删列、改类型、加 NOT NULL）放到之后的版本，且只在旧应用已无引用时进行。  
   - manifest 字段最少：`release_id`、`git_sha`、`web_digest`、`release_digest`、`migrations_head`、`rollback_compatible_to`。

2. **平台控制面（Ops `/ops/upgrades`）**  
   - 位置：现有 Ops 控制台（`apps/ops`，`ops.oulin.eu`）顶部导航栏 `授权` 旁边新增 **`升级`**（`/ops/upgrades`）；单店视角复用 `/ops/restaurants/[id]`。  
   - 顶部汇总卡：在线 X / 离线 X / 待升级 X / 升级失败 X（**在线/离线状态是最基本第一优先级**）。  
   - 门店列表：在线绿点 / 离线灰点 + 最后心跳时间、当前版本、期望版本、`migrations_head`、任务状态、上次耗时（`elapsedSeconds`）、vendor 版本。  
   - 动作：「设为期望版本」「创建分环发布」「暂停/继续发布」「请求回滚 / 恢复备份」。  
   - **移动端适配（必做）：** 桌面端（≥768px）用紧凑表格；手机端自动切换为**堆叠卡片列表**（顶部店名 + 在线绿/灰点，中间版本/进度条/耗时/磁盘，底部三个等宽 ≥40px 大按钮：`升级` / `回滚` / `详情`），避免手机横向滚宽表。  
   - **不**在平台 SSH 进店；**不**提供任何下发命令的接口——只写期望版本。

3. **店内 Agent**  
   - 运行形态：systemd 服务，HTTPS **出站**拉取（无入站端口），周期 15 分钟 + 随机抖动；也在 check-in 时顺带拉取。  
   - 鉴权：**独立升级凭证，挂在同一 `restaurant_installations` 身份下**——最小权限（拿到 license 凭证 ≠ 能触发升级），吊销 installation 时两者同时失效。  
   - 流程（借鉴 Mender 状态机）：  
     1. **Download**：拉期望版本制品 → cosign 验签 + provenance 校验 → 防降级检查（§3-6）。失败即停，上报。  
     2. **Stage**：预拉 web 镜像、解包迁移到 `releases/<release_id>`。**可在营业中进行**，不影响收银。  
     3. **Apply**（仅窗口内，见 5）：调 `upgrade.sh`（备份 → 迁移 → 切 digest → 健康检查）。  
     4. **Commit / Rollback**：`/api/health/ready` 通过才 commit 并写 `current.json`；不通过且上一版本在兼容窗口内 → 自动切回上一 digest；不在窗口内 → 停在失败态，告警，等人工 fix-forward。  
   - 上报：`release_id`、`web_digest`、`migrations_head`、`supabase_vendor_commit`、Postgres 版本、各阶段转换与失败码（与 `LAST_UPGRADE.json` 对齐）。  
   - **禁止**另写一套 migrate；**禁止**命令通道。  
   - 店机保留最近 **N=3** 个版本的镜像与 release 目录（回滚用），超出清理；磁盘低于阈值时上报并拒绝 Stage。

4. **回滚策略（产品规则，写进 UI）**

| 情况 | 一键按钮 | 实际动作 |
|---|---|---|
| 目标版本 ≥ 当前 schema 的 `rollback_compatible_to` | 「回到版本 X」 | 切回该版本 web digest（秒级），schema 不动 |
| 目标版本早于兼容窗口 | 「回到版本 X」灰掉；主推「发修复版本（fix-forward）」；次选「从升级前备份恢复」 | `restore-local.sh`（确认会丢升级后营业数据） |
| 备份缺失/损坏 | 回滚与恢复都不可用；只展示人工手册 | — |

**禁止：** UI 上画一个永远可点的「回滚」，背后却在不兼容时只换镜像。

**恢复与发票（已核实）：** 发票号与防重复都在 Fiscal Agent 本机 SQLite，按 `source_sale_id`（= `bill_splits.id`）+ 范围判定；`backup-local.sh` / `restore-local.sh` 只处理 Postgres dump 与 storage，不碰 Agent 库。因此：

- **备份时已存在的账单**：恢复后副本（`bill_sync_jobs.document_id` / `invoice_no`）丢失、显示「未开票」；再点「打发票」→ Agent 幂等命中返回原发票（`IdempotentHit`），ack 自动补回副本，**不会重复**。
- **备份后才创建的账单**：随恢复一起消失。若店员为同一桌**重新开桌/录单/结账**，新 `bill_splits.id` 被 Agent 视为新销售 → **同一笔消费会开出第二张发票**（号不重，但税务上重复）。

确认文案须包含：

> 恢复将丢失备份时间点之后的全部营业数据（订单、结账、发票记录副本）。Fiscal Agent 本机的发票库不受影响，已开出的发票仍然有效。**恢复后，请勿对备份时间点之后营业的桌台重新录单并再次「打发票」**——这些消费若已开过发票，再开会产生同一笔消费的第二张发票。请先在 Fiscal Agent 发票列表核对备份时间点之后已开的发票（以 Agent 为准），仅对确无发票的消费补开。备份时已存在的账单，点「打发票」会自动关联原发票，不会重复。

根治方向（另行立项，不在本方案范围）：恢复后由 Agent 回补 `source_sale_id → document_id/invoice_no` 清单，使店内副本成为可重建缓存；或在恢复流程中导出 Agent 备份点之后的发票列表供对照。

5. **升级窗口（切换门禁）**  
   同时满足才进入 Apply：  
   - 本店无 `open` / `billing` 状态的 table session；  
   - 当前时间不在 `restaurant-business-hours`（Lisbon）营业时段内；  
   - （可选，§9 定）店内员工在 dashboard 确认。  
   不满足则停在 Staged，下个窗口再试。

### 6.2 与 ADR-004

评审若采纳本方案，建议将 §7 改为：

> **Upgrade：** 店内执行以 `upgrade.sh` 语义为准，制品为 GHCR 中经 cosign 签名的 OCI 制品（离线为同一制品导出的 OCI layout）。平台只下发 **desired release** 与发布环，**不得**提供任何远程命令通道或绕过店内备份/迁移的升级 API。店内升级 Agent 按固定周期拉取期望版本——这是店内 reconciler，属于 `no-polling-except-fallback` 规则的**明确例外**（该规则约束的是客户端轮询读模型），与 check-in「只在业务边界触发」并存。

许可 lease / suspend **不**与升级任务绑死（停业可仍升级补丁；未授权店不发新版本——产品二选一，见 §9）。

### 6.3 分阶段（降低一次做完的风险）

| 阶段 | 交付 | 价值 |
|---|---|---|
| **P0** | 修 D1/D2（迁移阶段按 ledger 实际状态写 `migrationsApplied`；SQL 与记账同事务）；统一上报 `release_id` / `migrations_head` / vendor 版本 + Ops 只读舰队版本表 | 先看见，且回滚判据可信 |
| **P1** | CI 预构建镜像 + ORAS 打包 + cosign 签名/验签 + provenance；店内 Agent：Download / Stage（预拉）+ 窗口内由人确认后 Apply；离线 OCI layout 通道 | 真·一键升；消除店内编译（D3） |
| **P2** | Squawk 门禁 + `rollback_compatible_to`；回滚/恢复按钮按 §6.1-4 接线；健康检查失败自动回滚；分环发布 + 自动暂停；任务审计日志 | 真·一键回（合法时）；舰队级安全发布 |
| **P3（可选）** | WAL-G 或 pgBackRest 做 WAL 归档 + PITR（恢复到迁移前一刻）；评估 pgroll 自动化 expand/contract | 缩小「恢复备份」的数据损失 |
| **P4（可选）** | 店数与编制够了再评估 k3s/Fleet 或 Mender | 不阻塞 P0–P3 |

**落地顺序：P0 → P1 → P2。制品层（OCI + 签名）在 P1 一次到位，不经过「先 zip 后 GHCR」的两种制品并存期。**

### 6.4 明确不推荐的「假最佳」

- 只接 Portainer 换镜像 tag，迁移靠人记得跑  
- 平台 SSH 批量执行无审计脚本；或给控制面任何形式的远程命令通道  
- 「先做一个 hide 失败的回滚按钮」；或按「这次跑没跑迁移」而不是兼容窗口决定能否回滚  
- 先上 zip 制品、以后再换 GHCR（两种制品并存）  
- 只做校验和、不做签名（同源校验和不防篡改）  
- 为每家店单独维护第二套 docker-compose 升级故事

---

## 7. 安全与运营

| 主题 | 建议 |
|---|---|
| 信任根 | 制品 cosign 签名 + provenance；Agent 强制验签；控制面被攻破也只能在已签名版本中选择 |
| 防降级 | Agent 拒绝 `migrations_head` 早于本机的版本 |
| 鉴权 | 独立升级凭证，挂 `restaurant_installations`；可单店吊销；与员工密码分离 |
| 能力面 | Agent 只执行固定脚本 + 固定参数；无命令通道；无入站端口 |
| 传输 | HTTPS 出站（可走现有 Tailscale / cloudflared）|
| 审计 | 谁在何时对何店/何环下发何版本、各阶段转换、结果码、是否越过迁移点 |
| 营业窗口 | 下载/预拉可营业中进行；切换只在 §6.1-5 窗口内 |
| 失败 | 健康检查失败 → 兼容窗口内自动回滚；窗口外 → 停在失败态 + 告警 + fix-forward |
| 备份 | 升级前备份必做；定期做**恢复演练**（交接清单⑦），不只验证备份文件存在 |
| 磁盘与缓存 | 保留最近 **N=3** 个镜像与 release 目录后清理旧镜像；可用磁盘低于阈值（建议 10 GB）上报并拒绝 Stage |
| 密钥 | 永不入库；店机 `.env` 不进制品 |

### 7.1 查漏补缺：高频遗漏风险清单（v3 补齐）

| # | 遗漏风险 | 后果 | 必做防线 |
|---|---|---|---|
| R12 | **在线判定模糊 / 误报** | 没客人点餐时误判离线，或店机真死机却显示在线 | 心跳独立于业务流量（systemd 定时主动报平安），明确阈值（如 2–5 分钟心跳，≥15 分钟无心跳判离线），并记录 `last_seen_at` + 离线告警 |
| R13 | **Agent 自身升级死锁** | 升级 Agent 自己出错后全店失联，无法再靠平台修复 | Agent 二进制与 Web 镜像分开版本化；自更新前保留上一版并做启动健康检查，失败自动回退上一版 Agent |
| R14 | **Fiscal Agent 跨仓契约不兼容** | 例：Web 升到 v2 开票格式，店里启用了 `bill_sync_to_fiscal` 但 Windows Fiscal Agent 仍是旧版 → 开票失败 | **暂未实现**（2026-12-26 去掉只做了一半的拦截：店机从不上报版本，填了会误拦所有开票店）。真要做不兼容改动时一次做完整：最低版本由改接口的提交写在仓库一处 → 打包自动带入 → 店机上报实际版本 → Ops 拦截；在此之前先升级店里的 Fiscal Agent 再升级系统 |
| R15 | **GHCR 只读拉取凭证过期 / 吊销** | 到半夜升级时全店拉不动镜像 | 统一规划只读拉取凭证的轮换周期与过期前告警（至少提前 30 天）；拉取失败保持当前版本继续营业并上报错误码 |
| R16 | **切换中途断电 / 重启卡死** | 状态永远停在 `applying`，后续升级被锁死 | 写入带 PID/时间戳的原子锁；Agent 启动时检测到残留 `applying` → 先核对 `docker ps`、健康检查和 `mesa_schema_migrations` 再回填真实状态，绝不盲目重跑 |
| R17 | **店机系统时钟漂移** | 误判营业窗口、cosign 验签/TLS 失败、在线时间错乱 | 装机/升级检查启用 NTP（`systemd-timesyncd`）；心跳附带店机 UTC 时间，与服务器偏差 >2 分钟时告警 |
| R18 | **过渡期新旧方式混用** | 同一家店同时走旧源码 zip 和新平台 → 版本漂移、回滚账本失真 | **按店切换、禁止同店混用**；过渡期未接入的店继续旧路径，4 家全切完后下线源码 zip；离线兜底只用同格式 OCI layout，不退回源码 zip |
| R19 | **小硬盘爆满** | 多次拉取镜像 + 本地备份 + BuildKit 缓存撑爆 ThinkCentre 磁盘 | Stage 前检查剩余磁盘（低于阈值拒绝）；Commit 成功后自动保留最近 N=3 个镜像并清理旧 release/备份，定期输出磁盘余量到心跳 |
| R20 | **备份文件本身损坏 / 不可恢复** | 真要 `restore-local.sh` 时才发现备份是空的 | 备份后校验非空与基础可读性，并将备份校验结果 + 时间戳随状态上报 Ops；按交接清单定期做恢复演练 |

### 7.2 并发互斥与状态精准性（防重复升级 / 零冲突硬锁）

光靠前端禁用按钮**不能**保证无冲突。后端数据库与店机 Agent 必须同时落地以下 4 道机制级硬锁：

| # | 硬锁 | 机制 | 防止的异常 |
|---|---|---|---|
| L1 | **单店唯一活跃任务锁** | 任务表加部分唯一索引（如每店 `status IN ('queued','downloading','staged','applying')` 最多 1 行）；店机本机另持文件锁（`flock`），保证同一时刻最多执行 1 次 `upgrade.sh` / `rollback.sh` | 多管理员同时点击升级/回滚、按钮连击、网络重试造成双发或双跑 |
| L2 | **乐观并发控制（CAS）** | 所有下发动作携带 `expected_version` / `expected_desired_release_id` 与幂等 `request_id`；条件不匹配返回 `409 Conflict` 并要求刷新，相同 `request_id` 返回原任务 | 旧页面覆盖同事刚下发的新目标版本；重复提交创建两条任务 |
| L3 | **状态单向推进 + 递增序号** | 每次任务上报带 `attempt_id` 与单调递增 `seq`；服务端只接受 `seq > current_seq` 且符合状态机合法迁移的更新，旧包/乱序包直接丢弃 | 网络抖动导致进度倒退（如 72% 退回 45%）或已失败任务被迟到的心跳改写 |
| L4 | **失联如实标未知 + 恢复先对账** | `applying` 阶段超过心跳阈值（如 ≥15 分钟）无更新 → 展示 **`失联（最后停在：<阶段>，已失联 X 分钟）`** 并**保持锁不放行新操作**；店机恢复后先核对 `docker ps`、健康检查、`mesa_schema_migrations` 再回填终态并解锁 | 断电/断网后页面假显示“升级中”，管理员误判卡死而强行重触发第二次升级 |

**原则：** Ops 控制面只保存「期望态」与任务锁；**店机才是「现实运行态」的唯一权威**。

---

## 8. 工作量与风险（量级，供评审估期）

| 项 | 量级（相对） | 说明 |
|---|---|---|
| P0 修 D1/D2 + 版本上报 + Ops 只读 | 小 | 复用 check-in 通道扩展字段较省 |
| P1 CI 镜像/ORAS/cosign + Agent 下载/预拉/Apply | 中高 | 含验签、防降级、断点续传、状态机；`upgrade.sh` 改为切 digest |
| P2 Squawk 门禁 + 兼容窗口 + 回滚 UX + 分环 | 中 | expand/contract 需要团队写迁移习惯配合；危险确认文案要产品定稿 |
| P3 PITR / pgroll | 中 | 可选 |
| 全量自研「迷你 Vercel」含构建农场 | 高 · **不推荐** | 超出门店 Mode B 需求 |

**主要风险：** ADR 未改就上 API；Agent 与手工 upgrade 双路径漂移；迁移不遵守 expand/contract 导致兼容窗口形同虚设；回滚文案让店员以为「回版本不丢单」；验签公钥轮换没有预案。

---

## 9. 评审待决（请多方勾选）

请在评审里明确拍板（不要默认「先做最小补丁」）。括号内为本稿推荐：

1. **采纳终态？** 方案 F（薄控制面 + 脚本唯一执行 + OCI 签名制品）—— 是 / 否（**推荐：是**）  
2. **ADR-004 §7：** 按 §6.2 修订，含 Agent 拉取作为轮询规则例外 —— 是 / 否（**推荐：是**）  
3. **回滚判据：** 以 `rollback_compatible_to` 兼容窗口为准；窗口外 fix-forward 优先、恢复备份为最后手段 —— 是 / 否 / 其他（**推荐：是**）  
4. **升级窗口：** 仅维护窗 / 店员确认 / 允许营业中自动（**推荐：无营业 session + 非营业时段自动；P1 期间附加店员确认**）  
5. **P0 先做 D1/D2 修复 + 只读舰队版本？** 是 / 否（**推荐：是**）  
6. **Agent 凭证：** 独立升级凭证 vs 复用 license check-in（**推荐：独立凭证，挂同一 installation 身份**）  
7. **Portainer：** 不用 / 只读监控 / 允许触发包装脚本（**推荐：不用**）  
8. **签名方式：** cosign 密钥对（公钥装机写入）/ keyless + 离线 bundle（**推荐：密钥对，适配断网；需定公钥轮换流程**）  
9. **分环发布：** 纳入 P2 —— 是 / 否（**推荐：是**）

---

## 10. 建议的评审结论写法（模板）

> 我们确认：多店升级的最佳实践是 **「签名 OCI 制品 + 店内唯一 upgrade/rollback/restore 脚本 + 平台薄期望版本控制面（无命令通道）+ 以 schema 兼容窗口判定回滚」**；不采用单独开源舰队工具替代迁移语义；不承诺兼容窗口外的任意时间点回滚，窗口外以 fix-forward 为主。批准按 P0→P1→P2 立项，P0 先修 D1/D2；ADR-004 §7 按 §6.2 修订。开放项：____。

---

## 11. 文档关系

| 文档 | 关系 |
|---|---|
| 本文 | 评审草案；批准前不指导编码 |
| `on-prem-pack-install-upgrade.zh.md` | 店内操作真源（脚本行为） |
| ADR-004 | 控制面决策；§7 与本文冲突处待修订 |
| 批准后 | 另开 ADR-00X「舰队期望版本与签名制品」或修订 ADR-004；再进开发 backlog |

---

## 12. 第一轮评审意见与处理

| # | 意见 | 处理 |
|---|---|---|
| R1 | `upgrade.sh` 迁移失败时 `migrationsApplied` 可能误记为 false（D1）；迁移 SQL 与记账不同事务（D2）；回滚靠店内重编译（D3） | 写入 §2.1；D1/D2 并入 P0，D3 由 P1 预构建镜像解决 |
| R2 | zip（P1）→ GHCR（P3）造成两种制品并存，违反 §4 唯一表示 | 改为 P1 起统一 OCI 制品；离线用同格式 OCI layout |
| R3 | 「校验和 + 可选签名」不足 | 改为 cosign 强制验签 + SLSA provenance + 防降级 |
| R4 | 回滚判据用「是否跑过迁移」/人工标注 `has_destructive_migration` 过粗 | 改为 expand/contract + Squawk 门禁 + `rollback_compatible_to` |
| R5 | 「跨店灰度」被误列非目标 | 区分单店内灰度（非目标）与按门店分环（G6，P2） |
| R6 | 健康检查失败无自动回滚 | Agent 借鉴 Mender：通过才 commit，兼容窗口内自动回滚 |
| R7 | 升级窗口未落到业务数据 | 以无 open/billing session + 非营业时段判定 |
| R8 | Agent 周期拉取与 no-polling 规则、check-in 边界触发字面冲突 | ADR 修订文本中明确为例外（§6.2） |
| R9 | 补充开源对照项 | 新增方案 H（Mender）；C 中补 Komodo；Portainer 推荐不用 |
| R10 | 恢复备份会否导致发票重号 / 重复开票 | 已核实：发票号与防重复在 Agent SQLite，恢复不影响，不会重号；备份时已存在的账单再开票会幂等命中原发票。缺口：备份后才创建的账单若被重新录单，会对同一消费开第二张发票 → §6.1-4 确认文案明确禁止并要求以 Agent 为准核对 |
| R11 | 缺发布保留、恢复演练、vendor 版本上报 | 写入 §6.1-3、§7、§1.2 |

---

## 修订记录

| 日期 | 说明 |
|---|---|
| 2026-11-23 | 初稿：方案对比 + 推荐 F + 阶段与评审清单 |
| 2026-11-23 | v2：纳入第一轮评审（§12 R1–R11）——OCI 签名制品提前到 P1、兼容窗口回滚判据、D1–D3 脚本缺陷、分环发布、Mender 对照、升级窗口门禁、ADR 修订文本 |
| 2026-12-26 | v3：查漏补缺——补齐 `/ops/upgrades` 页面位置与在线/离线判定阈值、耗时的上报字段 `elapsedSeconds`；新增 §7.1（R12–R20）：Agent 自更新防死锁、Fiscal Agent 跨仓版本门禁、GHCR 凭证轮换、断电恢复、时钟漂移、过渡期防混用、磁盘防爆、备份可恢复校验 |
| 2026-12-26 | v3.1：新增 §7.2（L1–L4）机制级硬锁——单店唯一活跃任务锁 + `flock`、CAS + 幂等 `request_id`、单向状态机 + 递增 `seq`、失联保持锁定且恢复先对账 |
