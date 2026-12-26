#!/usr/bin/env bash
set -euo pipefail

# 在开发机（Mac）上一键打包中央服务器安装包 zip，传到 ThinkCentre M715q 解压运行 sudo ./install-central.sh 即可。

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CENTRAL_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
REPO_ROOT="$(cd "$CENTRAL_DIR/../.." && pwd)"
OUT_DIR="${REPO_ROOT}/dist"
VERSION="$(date +%Y%m%d-%H%M)-$(git -C "$REPO_ROOT" rev-parse --short HEAD)"
PKG_NAME="mesa-central-${VERSION}"
STAGE_DIR="$(mktemp -d)"
ZIP_PATH="${OUT_DIR}/${PKG_NAME}.zip"
DEST="$STAGE_DIR/$PKG_NAME"

cleanup() {
  rm -rf "$STAGE_DIR"
}
trap cleanup EXIT

PACK_PATHS=(
  package.json
  package-lock.json
  apps/web
  apps/ops
  packages/shared
  packages/ui
  supabase/migrations
  deploy/central
  deploy/on-prem/schema
  deploy/on-prem/vendor/supabase-docker
)

# 只打包 HEAD 里已提交的文件：本机的凭证、数据目录、构建缓存不在 git 里，进不了包。
DIRTY="$(git -C "$REPO_ROOT" status --porcelain -- "${PACK_PATHS[@]}")"
if [[ -n "$DIRTY" ]]; then
  echo "以下文件还没提交，不会进包；请先提交再打包：" >&2
  echo "$DIRTY" >&2
  exit 1
fi

echo "==> 正在收集已提交的文件..."
mkdir -p "$OUT_DIR" "$DEST"
git -C "$REPO_ROOT" archive HEAD -- "${PACK_PATHS[@]}" | tar -x -C "$DEST"
cp "$DEST/deploy/central/install-central.sh" "$DEST/install-central.sh"
# stack.sh 把它写进 web 和 ops 镜像；已打开的页面靠它发现新版并自动刷新。
printf '%s\n' "$VERSION" >"$DEST/VERSION"

echo "==> 正在压缩生成安装包: $ZIP_PATH"
(
  cd "$STAGE_DIR"
  zip -rq "$ZIP_PATH" "$PKG_NAME"
)

echo "打包完成！安装包位置："
echo "  $ZIP_PATH ($(du -h "$ZIP_PATH" | cut -f1))"
echo ""
echo "传到小主机并安装："
echo "  scp \"$ZIP_PATH\" <用户名>@100.125.77.98:~/"
echo "  ssh <用户名>@100.125.77.98"
echo "  unzip ~/${PKG_NAME}.zip && cd ~/${PKG_NAME} && sudo ./install-central.sh"
