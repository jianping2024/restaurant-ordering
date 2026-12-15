#!/usr/bin/env bash
set -euo pipefail

# 在开发机（Mac）上一键打包中央服务器安装包 zip，传到 ThinkCentre M715q 解压运行 sudo ./install-central.sh 即可。

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CENTRAL_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
REPO_ROOT="$(cd "$CENTRAL_DIR/../.." && pwd)"
OUT_DIR="${REPO_ROOT}/dist"
STAMP="$(date +%Y%m%d-%H%M)"
PKG_NAME="mesa-central-${STAMP}"
STAGE_DIR="$(mktemp -d)"
ZIP_PATH="${OUT_DIR}/${PKG_NAME}.zip"

cleanup() {
  rm -rf "$STAGE_DIR"
}
trap cleanup EXIT

mkdir -p "$OUT_DIR" "$STAGE_DIR/$PKG_NAME"
DEST="$STAGE_DIR/$PKG_NAME"

echo "==> 正在收集打包文件..."
cp "$REPO_ROOT/package.json" "$REPO_ROOT/package-lock.json" "$DEST/"
cp "$CENTRAL_DIR/install-central.sh" "$DEST/install-central.sh"
chmod +x "$DEST/install-central.sh"

copy_dir() {
  local rel="$1"
  mkdir -p "$DEST/$(dirname "$rel")"
  rsync -a \
    --exclude 'node_modules/' \
    --exclude '.next/' \
    --exclude '.next*/' \
    --exclude '.turbo/' \
    --exclude '.env' \
    --exclude '.env.local' \
    --exclude '.DS_Store' \
    --exclude 'backups/' \
    --exclude 'volumes/db/data/' \
    --exclude 'volumes/storage/' \
    "$REPO_ROOT/$rel/" "$DEST/$rel/"
}

copy_dir "apps/web"
copy_dir "apps/ops"
copy_dir "packages/shared"
copy_dir "packages/ui"
copy_dir "supabase/migrations"
copy_dir "deploy/central"
copy_dir "deploy/on-prem/schema"
copy_dir "deploy/on-prem/vendor/supabase-docker"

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
