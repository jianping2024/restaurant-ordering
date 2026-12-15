#!/usr/bin/env bash
set -euo pipefail

# Daily automated backup for Mesa Central Server (ThinkCentre M715q).
# Cron example (04:00 every night):
#   0 4 * * * /opt/mesa-central/deploy/central/scripts/backup-central.sh >> /var/log/mesa-central-backup.log 2>&1

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CENTRAL_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
ENV_FILE="$CENTRAL_DIR/.env"
BACKUP_DIR="$CENTRAL_DIR/backups"
KEEP_LOCAL_DAYS=14

if [[ ! -f "$ENV_FILE" ]]; then
  echo "缺少 $ENV_FILE" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT_FILE="$BACKUP_DIR/central-${STAMP}.sql.gz"

DB_CONTAINER="$(docker ps --filter "label=com.docker.compose.project=mesa-central" --filter "label=com.docker.compose.service=db" --format '{{.Names}}' | head -n 1)"
if [[ -z "$DB_CONTAINER" ]]; then
  echo "找不到正在运行的 mesa-central db 容器" >&2
  exit 1
fi

echo "[$(date -Iseconds)] 开始备份中央数据库 ($DB_CONTAINER)..."
docker exec "$DB_CONTAINER" pg_dump \
  -U postgres \
  --schema=public \
  --schema=auth \
  --no-owner \
  --no-privileges \
  postgres | gzip -9 > "$OUT_FILE"

echo "[$(date -Iseconds)] 本地备份完成: $OUT_FILE ($(du -h "$OUT_FILE" | cut -f1))"

# Prune local backups older than KEEP_LOCAL_DAYS
find "$BACKUP_DIR" -maxdepth 1 -name 'central-*.sql.gz' -mtime +"$KEEP_LOCAL_DAYS" -delete

# Optional offsite upload via restic (e.g. Cloudflare R2 — separate repo path /mesa-central, never shared with store machines)
if [[ -n "${RESTIC_REPOSITORY:-}" && -n "${RESTIC_PASSWORD:-}" ]]; then
  if command -v restic >/dev/null 2>&1; then
    echo "[$(date -Iseconds)] 上传异地备份到 Restic（数据库 + .env 配置）..."
    restic snapshots >/dev/null 2>&1 || restic init
    restic backup "$BACKUP_DIR" "$ENV_FILE" \
      --tag mesa-central \
      --host mesa-central
    restic forget --tag mesa-central --keep-daily 14 --keep-weekly 8 --keep-monthly 6 --prune
    echo "[$(date -Iseconds)] 异地备份完成。"
  else
    echo "[$(date -Iseconds)] 已配置 RESTIC_REPOSITORY 但本机未安装 restic，已跳过异地上传。" >&2
  fi
fi
