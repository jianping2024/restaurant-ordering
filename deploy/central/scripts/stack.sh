#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CENTRAL_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
REPO_ROOT="$(cd "$CENTRAL_DIR/../.." && pwd)"
VENDOR_COMPOSE="$REPO_ROOT/deploy/on-prem/vendor/supabase-docker/docker-compose.yml"
CENTRAL_COMPOSE="$CENTRAL_DIR/compose.yaml"
ENV_FILE="$CENTRAL_DIR/.env"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "缺少 $ENV_FILE。请先复制 .env.example 并填好密钥。" >&2
  exit 1
fi

VERSION_FILE="$REPO_ROOT/VERSION"
if [[ ! -s "$VERSION_FILE" ]]; then
  echo "缺少版本号文件 $VERSION_FILE。请用 pack-central.sh 打出的安装包安装。" >&2
  exit 1
fi

export MESA_REPO_ROOT="$REPO_ROOT"
MESA_WEB_VERSION="$(cat "$VERSION_FILE")"
export MESA_WEB_VERSION

compose() {
  docker compose \
    --env-file "$ENV_FILE" \
    -f "$VENDOR_COMPOSE" \
    -f "$CENTRAL_COMPOSE" \
    "$@"
}

cmd="${1:-help}"
shift || true

case "$cmd" in
  up)
    compose up -d --build "$@"
    ;;
  start)
    # Boot path: run the images already built, so a reboot needs no network.
    compose up -d --no-build "$@"
    ;;
  down)
    compose down "$@"
    ;;
  ps)
    compose ps "$@"
    ;;
  logs)
    compose logs -f --tail=100 "$@"
    ;;
  restart)
    compose restart "$@"
    ;;
  *)
    echo "用法: $0 {up|start|down|ps|logs|restart} [服务名...]"
    exit 1
    ;;
esac
