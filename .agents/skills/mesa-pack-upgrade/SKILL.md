---
name: mesa-pack-upgrade
description: Release and upgrade Mesa stores (from Ops, prebuilt images) and the central server (zip). Always use when the user asks to pack, build, release, upgrade, install or roll back a store or central (打包 / 构建新版本 / 发版 / 升级门店 / 新店装机 / 回滚 / 打中央升级包).
---

# 发版与升级

三种目标，流程不同。用户没说清楚是哪一种，先问。

| 目标 | 做法 | 说明书 |
|------|------|--------|
| **门店**（Pirata、Grande Fortuna、Yummy、Han…） | 推标签 → GitHub 构建 → 在 Ops 点升级 | `docs/technical/on-prem-pack-install-upgrade.zh.md` |
| **中央机**（`app.oulin.eu`、`ops.oulin.eu`） | 本机打 zip → 上传 → 一行命令安装 | `deploy/central/README.md` |
| **云端**（`capp.oulin.eu`、`cops.oulin.eu`，仍有店在用） | 推 `main` 后 Vercel 自动更新网页；数据库另外推 | `docs/db-migration-runbook.zh.md` |

门店**没有 zip**，也不在店里编译。不要重新写打包脚本。

## 门店发版

1. 提交已在 `main` 且已推送（推送要用户明确同意）。
2. 先在本机跑 `bash scripts/check-on-prem-release.sh`，不通过就先修。
3. 看上一个标签，定新版本号：`git tag -l 'mesa-web-v*' --sort=-creatordate | head -3`
4. `git tag mesa-web-v<日期>-<后缀> <commit> && git push origin mesa-web-v<日期>-<后缀>`
5. 等**两条**流程都成功才说可以下发：发布流程（`On-Prem Web Image Release`）和同一提交的 `CI`。
   `gh run list --commit <sha>`
6. 请用户在 `https://ops.oulin.eu/ops/upgrades` 点升级。agent 不代点，也不在店机上跑 `sudo`。
7. 用户升级后只读核对：`current.json`、`LAST_UPGRADE.json`、`/api/health/live`，再确认**有人真正登录成功**。健康检查通过不等于店能用。

升级由店机**当前已装**的脚本执行：对 `upgrade.sh` 的修改要到再下一次升级才生效。

## 新店、回滚

照说明书 §2（初始化裸机 → 安装 → 公网 → 认领）和 §3.2（回滚）。命令里的主机查 `docs/technical/on-prem-store-hosts.zh.md`。

## 中央机

`bash deploy/central/scripts/pack-central.sh` → `dist/mesa-central-<stamp>.zip`。agent 先 `scp` 上去，再给**一行**可复制的命令：

```bash
ssh -t beifen@100.125.77.98 'unzip -o ~/<ZIP_NAME> -d ~ && cd ~/<PKG_DIR_NAME> && sudo ./install-central.sh'
```

连不上时把 `scp` 也给出，本地路径写绝对路径。

## 数据库有改动时

门店和中央机在升级时自己跑迁移。云端不会：告诉用户有哪些迁移还没上云端，**问过再推**。
