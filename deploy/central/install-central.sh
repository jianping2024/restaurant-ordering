#!/usr/bin/env bash
set -euo pipefail

# Farvoo / Mesa Central Server (HQ) 一键安装 & 升级脚本
# 适用：Ubuntu + Docker Engine（如 ThinkCentre M715q）
# 用法：解压安装包后运行  sudo ./install-central.sh

if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
  echo "请使用 sudo 运行：sudo $0" >&2
  exit 1
fi

SRC_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MESA_CENTRAL_HOME="${MESA_CENTRAL_HOME:-/opt/mesa-central}"
APP_ORIGIN="${MESA_CENTRAL_APP_ORIGIN:-https://app.oulin.eu}"
OPS_ORIGIN="${MESA_CENTRAL_OPS_ORIGIN:-https://ops.oulin.eu}"

if ! command -v docker >/dev/null 2>&1 || ! docker compose version >/dev/null 2>&1; then
  echo "未检测到 Docker Engine 或 docker compose 插件，请先安装 Docker 后重试。" >&2
  exit 1
fi

echo "==> 1/5 同步安装包到 ${MESA_CENTRAL_HOME}（保留已有 .env 和 backups）"
mkdir -p "$MESA_CENTRAL_HOME"
rsync -a --delete \
  --exclude 'deploy/central/.env' \
  --exclude 'deploy/central/backups/' \
  --exclude 'deploy/on-prem/vendor/supabase-docker/volumes/db/data/' \
  --exclude 'deploy/on-prem/vendor/supabase-docker/volumes/storage/' \
  "$SRC_DIR/" "$MESA_CENTRAL_HOME/"

chmod +x \
  "$MESA_CENTRAL_HOME/install-central.sh" \
  "$MESA_CENTRAL_HOME/deploy/central/scripts/"*.sh

ENV_FILE="$MESA_CENTRAL_HOME/deploy/central/.env"
VENDOR_DIR="$MESA_CENTRAL_HOME/deploy/on-prem/vendor/supabase-docker"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "==> 2/5 首次安装：自动生成自托管 Supabase 密钥与中央环境配置"
  cp "$VENDOR_DIR/.env.example" "$ENV_FILE"
  (
    cd "$VENDOR_DIR"
    cp "$ENV_FILE" .env
    sh utils/generate-keys.sh --update-env >/dev/null
    cp .env "$ENV_FILE"
    rm -f .env .env.old
  )

  patch_env() {
    local key="$1" val="$2"
    if grep -q "^${key}=" "$ENV_FILE"; then
      sed -i -e "s|^${key}=.*|${key}=${val}|" "$ENV_FILE"
    else
      printf '%s=%s\n' "$key" "$val" >>"$ENV_FILE"
    fi
  }

  sed -i -e '/^COMPOSE_FILE=/d' "$ENV_FILE"
  patch_env POSTGRES_PORT "54329"
  patch_env KONG_HTTP_PORT "8000"
  patch_env KONG_HTTPS_PORT "8443"
  patch_env SUPABASE_PUBLIC_URL "$APP_ORIGIN"
  patch_env API_EXTERNAL_URL "${APP_ORIGIN}/auth/v1"
  patch_env SITE_URL "$APP_ORIGIN"
  patch_env ADDITIONAL_REDIRECT_URLS "${APP_ORIGIN}/**,${OPS_ORIGIN}/**"
  patch_env ENABLE_EMAIL_AUTOCONFIRM "true"
  patch_env ENABLE_EMAIL_SIGNUP "true"
  patch_env DISABLE_SIGNUP "false"
  patch_env POOLER_TENANT_ID "mesa-central-$(openssl rand -hex 4)"
  patch_env STUDIO_DEFAULT_ORGANIZATION "FarvooHQ"
  patch_env STUDIO_DEFAULT_PROJECT "Central"

  LEASE_SECRET="${MESA_LICENSE_LEASE_SECRET:-}"
  if [[ -z "$LEASE_SECRET" && -t 0 ]]; then
    echo ""
    read -r -p "请输入旧云端 Ops 的 MESA_LICENSE_LEASE_SECRET（可回车先跳过，22号前再填）: " LEASE_SECRET || true
  fi
  if [[ -z "$LEASE_SECRET" ]]; then
    LEASE_SECRET="CHANGE_ME_TO_OLD_CLOUD_LEASE_SECRET"
  fi

  APP_JWT="$(openssl rand -hex 32)"
  cat >>"$ENV_FILE" <<EOF

# --- Mesa Central ---
MESA_EDGE_PORT=80
MESA_WEB_PORT=3000
MESA_OPS_PORT=3001
NEXT_PUBLIC_BASE_URL=${APP_ORIGIN}
NEXT_PUBLIC_TENANT_APP_URL=${APP_ORIGIN}
MESA_LICENSE_LEASE_SECRET=${LEASE_SECRET}
ADMIN_BOOTSTRAP_SECRET=$(openssl rand -hex 24)
PRINT_AGENT_JWT_SECRET=${APP_JWT}
STAFF_SESSION_SECRET=${APP_JWT}
ORDER_ENQUEUE_SECRET=${APP_JWT}
CRON_SECRET=$(openssl rand -hex 24)
EOF
  chmod 600 "$ENV_FILE"
  echo "已生成 $ENV_FILE（权限 600）"
else
  echo "==> 2/5 检测到已有 $ENV_FILE，跳过生成（保留现有密钥）"
fi

echo "==> 3/5 构建并启动中央三件套（Supabase + Web + Ops + Edge）"
"$MESA_CENTRAL_HOME/deploy/central/scripts/stack.sh" up
# Recreate edge so a single-file Caddyfile bind-mount replaced by rsync picks up the new inode.
"$MESA_CENTRAL_HOME/deploy/central/scripts/stack.sh" up --force-recreate edge

echo "==> 4/5 等待数据库就绪并应用基线与增量 migrations"
DB_CONTAINER=""
for _ in $(seq 1 30); do
  DB_CONTAINER="$(docker ps --filter "label=com.docker.compose.project=mesa-central" --filter "label=com.docker.compose.service=db" --filter "health=healthy" --format '{{.Names}}' | head -n 1)"
  if [[ -n "$DB_CONTAINER" ]]; then break; fi
  sleep 2
done

if [[ -z "$DB_CONTAINER" ]]; then
  echo "数据库容器未能在 60 秒内就绪，请检查 docker logs。" >&2
  exit 1
fi

SCHEMA_DIR="$MESA_CENTRAL_HOME/deploy/on-prem/schema"
BASELINE_SQL="$SCHEMA_DIR/baseline_public.sql"
COVERED_FILE="$SCHEMA_DIR/baseline_covered_migrations.txt"
REALTIME_SQL="$SCHEMA_DIR/ensure_realtime_publication.sql"

psql_db() {
  docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 "$@"
}

psql_db -c "
  CREATE SCHEMA IF NOT EXISTS _mesa_central;
  CREATE TABLE IF NOT EXISTS _mesa_central.applied_migrations (
    filename text PRIMARY KEY,
    applied_at timestamptz NOT NULL DEFAULT now()
  );
" >/dev/null

HAS_BASELINE="$(docker exec "$DB_CONTAINER" psql -U postgres -d postgres -tAc "SELECT 1 FROM _mesa_central.applied_migrations WHERE filename = '__baseline_public__' LIMIT 1")"
if [[ "$HAS_BASELINE" != "1" ]]; then
  echo "  -> 首次初始化：导入基线表结构 baseline_public.sql..."
  psql_db -c "DROP SCHEMA IF EXISTS public CASCADE;" >/dev/null
  psql_db < "$BASELINE_SQL" >/dev/null
  psql_db -c "GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role; GRANT ALL ON SCHEMA public TO postgres, service_role;" >/dev/null
  psql_db -c "INSERT INTO _mesa_central.applied_migrations (filename) VALUES ('__baseline_public__') ON CONFLICT DO NOTHING;" >/dev/null

  if [[ -f "$COVERED_FILE" ]]; then
    while IFS= read -r fname; do
      fname="$(printf '%s' "$fname" | tr -d '\r' | xargs)"
      [[ -n "$fname" ]] || continue
      docker exec "$DB_CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -c \
        "INSERT INTO _mesa_central.applied_migrations (filename) VALUES ('${fname}') ON CONFLICT DO NOTHING;" >/dev/null
    done < "$COVERED_FILE"
  fi
fi

APPLIED=0
for sql in "$MESA_CENTRAL_HOME"/supabase/migrations/*.sql; do
  [[ -f "$sql" ]] || continue
  fname="$(basename "$sql")"
  exists="$(docker exec "$DB_CONTAINER" psql -U postgres -d postgres -tAc "SELECT 1 FROM _mesa_central.applied_migrations WHERE filename = '${fname}' LIMIT 1")"
  if [[ "$exists" == "1" ]]; then
    continue
  fi
  echo "  -> 应用增量迁移: $fname"
  psql_db -1 < "$sql" >/dev/null
  psql_db -c "INSERT INTO _mesa_central.applied_migrations (filename) VALUES ('${fname}') ON CONFLICT DO NOTHING;" >/dev/null
  APPLIED=$((APPLIED + 1))
done

if [[ -f "$REALTIME_SQL" ]]; then
  psql_db < "$REALTIME_SQL" >/dev/null || true
fi
docker exec "$DB_CONTAINER" psql -U postgres -d postgres -c \
  "GRANT USAGE ON SCHEMA public TO postgres, anon, authenticated, service_role; GRANT ALL ON ALL TABLES IN SCHEMA public TO postgres, service_role; NOTIFY pgrst, 'reload schema';" >/dev/null || true
docker restart supabase-rest >/dev/null 2>&1 || true
echo "迁移完成（本次新应用增量 ${APPLIED} 个）。"

echo "==> 5/5 安装开机自启服务 & 每日凌晨 4 点自动备份"
cat >/etc/systemd/system/mesa-central.service <<EOF
[Unit]
Description=Farvoo / Mesa Central Server (Supabase + Web + Ops)
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
WorkingDirectory=${MESA_CENTRAL_HOME}
ExecStart=${MESA_CENTRAL_HOME}/deploy/central/scripts/stack.sh start

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable mesa-central.service >/dev/null
# Run the boot path once now: containers already up stay as they are, and a broken unit fails the install.
systemctl restart mesa-central.service

cat >/etc/cron.d/mesa-central-backup <<EOF
0 4 * * * root ${MESA_CENTRAL_HOME}/deploy/central/scripts/backup-central.sh >> /var/log/mesa-central-backup.log 2>&1
EOF
chmod 644 /etc/cron.d/mesa-central-backup

# Clean old unpacked mesa-central-* packs & zips beside this pack dir (keep newest 3).
KEEP_PACKS="${MESA_CENTRAL_KEEP_PACKS:-3}"
PACK_PARENT="$(dirname "$SRC_DIR")"
if [[ -d "$PACK_PARENT" && "$PACK_PARENT" != "/" && "$PACK_PARENT" != "$MESA_CENTRAL_HOME" ]]; then
  echo "==> 清理历史中央升级包（保留最近 ${KEEP_PACKS} 份）"
  # Unpacked dirs (never remove current running SRC_DIR)
  old_dirs="$(ls -1dt "${PACK_PARENT}"/mesa-central-*/ 2>/dev/null | sed 's:/*$::' | tail -n +$((KEEP_PACKS + 1)) || true)"
  while IFS= read -r d; do
    [[ -n "$d" && -d "$d" && "$d" != "$SRC_DIR" ]] && rm -rf "$d"
  done <<< "$old_dirs"
  # Zip archives
  old_zips="$(ls -1t "${PACK_PARENT}"/mesa-central-*.zip 2>/dev/null | tail -n +$((KEEP_PACKS + 1)) || true)"
  while IFS= read -r z; do
    [[ -n "$z" && -f "$z" ]] && rm -f "$z"
  done <<< "$old_zips"
fi

echo ""
echo "============================================================"
echo "安装完成！中央服务器已运行："
echo "  Ops 后台 : http://127.0.0.1:3001  -> Cloudflare Tunnel: ${OPS_ORIGIN}"
echo "  老板看板 : http://127.0.0.1:80    -> Cloudflare Tunnel: ${APP_ORIGIN}"
echo ""
echo "如首次安装时跳过了 MESA_LICENSE_LEASE_SECRET，请编辑："
echo "  sudo nano ${ENV_FILE}"
echo "填好旧云端同款密钥后运行："
echo "  sudo ${MESA_CENTRAL_HOME}/deploy/central/scripts/stack.sh restart ops"
echo "============================================================"
