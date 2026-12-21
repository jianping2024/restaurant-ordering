---
name: mesa-pack-upgrade
description: Build and hand off Mesa central server (deploy/central) or on-prem store (deploy/on-prem) upgrade zip packages. Always use when the user asks to pack/build a central upgrade package (打中央升级包) or store upgrade package (打门店升级包 / pack-release).
---

# Mesa Upgrade Pack & One-Line Handoff

## Hard Rules

1. **Always check the exact pack target first:**
   - **中央升级包（Central / Ops / HQ）**：使用 `deploy/central/scripts/pack-central.sh`，**不要**误跑 `pack-release.sh`。
     - 主机：`beifen@100.125.77.98`（`beifen-thinkcentre-m715q`）
     - 产物：`dist/mesa-central-<stamp>.zip`
   - **门店升级包（On-prem store）**：使用 `deploy/on-prem/scripts/pack-release.sh`。
     - 产物：`dist/mesa-on-prem-<ver>.zip`
     - 主机信息查 `docs/technical/on-prem-store-hosts.zh.md`。
2. **Build gate before handoff:** 若本次发布改动了 `apps/web` 或 `packages/*`，交付升级包前必须确保当前提交的 `npm run build -w @mesa/web` 通过（exit 0）。
3. **Output format (hard):** 每次交付升级包时，**必须只给一条可直接拷贝回车执行完的一行命令**（用 `&&` 和 `ssh -t` 串联上传、解压、升级），**禁止**拆成多行让用户分次粘贴执行。

## Exact One-Line Command Templates

### 中央升级包（`beifen@100.125.77.98`）

```bash
scp "<ABS_ZIP_PATH>" beifen@100.125.77.98:~/ && ssh -t beifen@100.125.77.98 'unzip -o ~/<ZIP_NAME> -d ~ && cd ~/<PKG_DIR_NAME> && sudo ./install-central.sh'
```

### 门店升级包（按 `docs/technical/on-prem-store-hosts.zh.md` 替换 `<ssh_user>` 与 `<host>`）

```bash
scp "<ABS_ZIP_PATH>" <ssh_user>@<host>:~/ && ssh -t <ssh_user>@<host> 'unzip -o ~/<ZIP_NAME> -d ~ && export MESA_HOME=/opt/mesa && cd /opt/mesa/current/deploy/on-prem && sudo -E ./scripts/upgrade.sh /home/<ssh_user>/<PKG_DIR_NAME>'
```

## Verification Checklist Before Replying

- [ ] 确认 zip 文件存在且体积正常（源包量级，不含 `.next*` / `node_modules`）
- [ ] `npm run build -w @mesa/web` 在当前提交通过（涉及 web/packages 改动时）
- [ ] 回复中给出 zip 路径、体积、基于的 commit，以及**一行直接复制即跑完**的命令
