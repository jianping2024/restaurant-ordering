#!/usr/bin/env bash
set -euo pipefail

# 22 号云端数据一键导出 & 导入脚本（用于将旧云端 Supabase 的 auth + public 数据搬到自建中央服务器）
#
# 用法：
#   1) 仅导出（先备份到本地文件，最安全）：
#      CLOUD_DB_URL="postgresql://postgres:<密码>@db.<项目ref>.supabase.co:5432/postgres" \
#        ./deploy/central/scripts/migrate-from-cloud.sh export
#
#   2) 导入到中央服务器数据库（需先跑齐本地 migrations）：
#      ./deploy/central/scripts/migrate-from-cloud.sh import ./deploy/central/backups/cloud-export-xxxx.sql

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CENTRAL_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
BACKUP_DIR="$CENTRAL_DIR/backups"
mkdir -p "$BACKUP_DIR"

cmd="${1:-help}"
shift || true

case "$cmd" in
  export)
    if [[ -z "${CLOUD_DB_URL:-}" ]]; then
      echo "请先设置环境变量 CLOUD_DB_URL（旧云端 Supabase 的直连数据库地址）。" >&2
      exit 1
    fi
    STAMP="$(date +%Y%m%d-%H%M%S)"
    OUT_FILE="$BACKUP_DIR/cloud-export-${STAMP}.sql"
    echo "正在通过 Docker pg_dump 导出旧云端数据 (auth + public)..."
    docker run --rm -e PGSSLMODE=require postgres:15-alpine \
      pg_dump "$CLOUD_DB_URL" \
      --data-only \
      --disable-triggers \
      --no-owner \
      --no-privileges \
      --schema=auth \
      --schema=public \
      --exclude-table='auth.schema_migrations' \
      --exclude-table='public.spatial_ref_sys' \
      > "$OUT_FILE"
    echo "导出完成: $OUT_FILE ($(du -h "$OUT_FILE" | cut -f1))"
    echo ""
    echo "下一步（确认新库已跑完 migrations 后执行导入）："
    echo "  $0 import \"$OUT_FILE\""
    ;;

  import)
    SQL_FILE="${1:-}"
    if [[ -z "$SQL_FILE" || ! -f "$SQL_FILE" ]]; then
      echo "请提供有效的导出文件路径: $0 import <cloud-export.sql>" >&2
      exit 1
    fi
    DB_CONTAINER="$(docker ps --filter "label=com.docker.compose.project=mesa-central" --filter "label=com.docker.compose.service=db" --format '{{.Names}}' | head -n 1)"
    if [[ -z "$DB_CONTAINER" ]]; then
      echo "找不到正在运行的 mesa-central db 容器，请先运行 ./deploy/central/scripts/stack.sh up" >&2
      exit 1
    fi
    echo "即将向中央库 ($DB_CONTAINER) 导入: $SQL_FILE"
    read -r -p "确认新库当前为空且已跑齐 migrations？输入 YES 继续: " confirm
    if [[ "$confirm" != "YES" ]]; then
      echo "已取消。"
      exit 0
    fi
    docker exec -i "$DB_CONTAINER" psql -U postgres -v ON_ERROR_STOP=1 -d postgres < "$SQL_FILE"
    echo "导入成功！请先登录本地新 Ops 验证 5 家店和授权到期日，再切域名。"
    ;;

  *)
    echo "用法:"
    echo "  CLOUD_DB_URL='postgresql://...' $0 export"
    echo "  $0 import <导出的sql文件>"
    exit 1
    ;;
esac
