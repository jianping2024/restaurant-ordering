#!/usr/bin/env bash
# First install of a store from a published release (run init-store-machine.sh on the machine first).
#
#   oras pull ghcr.io/jianping2024/mesa-release:<id> -o ~/mesa-<id>
#   sudo bash ~/mesa-<id>/deploy/on-prem/linux/install-mesa.sh
#
# Can be repeated until it succeeds. An installed store is upgraded from Ops, never re-installed.
set -euo pipefail

usage() {
  cat <<USAGE
Usage: sudo $0 [--mesa-home DIR]   (default: /opt/mesa)
USAGE
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mesa-home) MESA_HOME="${2:?}"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $1" >&2; usage >&2; exit 1 ;;
  esac
done

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
RELEASE_ROOT="$(cd "$SCRIPT_DIR/../../.." && pwd)"
# shellcheck source=../scripts/lib/release.sh
source "$SCRIPT_DIR/../scripts/lib/release.sh"

log() { printf '[mesa-install] %s\n' "$*"; }
die() { printf '[mesa-install] ERROR: %s\n' "$*" >&2; exit 1; }

[[ "$(id -u)" -eq 0 ]] || die "请用 root 运行（sudo）"
[[ "$MESA_HOME" == /* ]] || die "--mesa-home 必须是绝对路径"
[[ ! -f "$CURRENT_JSON" ]] \
  || die "本机已安装 $(json_field "$CURRENT_JSON" version)。升级请从 Ops 下发，不要重装。"
"$SCRIPT_DIR/init-store-machine.sh" --check >/dev/null \
  || die "机器还没准备好，先运行: sudo bash $SCRIPT_DIR/init-store-machine.sh"
load_release "$RELEASE_ROOT"
bash "$SCRIPT_DIR/../scripts/setup-cloudflared-tunnel.sh" --install-package-only || die "cloudflared 安装失败（公网 Tunnel 依赖）"

log "版本 ${RELEASE_ID} → ${MESA_HOME}"
mkdir -p "$MESA_HOME"/{data/postgres,data/storage,logs,config,backups,releases,bin}
RELEASE_DIR="${RELEASES_DIR}/${RELEASE_ID}"
stage_release "$RELEASE_ROOT" "$RELEASE_DIR"
sync_release "$RELEASE_DIR"

# Database and uploads live in MESA_HOME/data, outside the files an upgrade replaces.
VOLUMES="$CURRENT_ONPREM/vendor/supabase-docker/volumes"
mkdir -p "$VOLUMES/db"
[[ -e "$VOLUMES/db/data" ]] || ln -s "$MESA_HOME/data/postgres" "$VOLUMES/db/data"
[[ -e "$VOLUMES/storage" ]] || ln -s "$MESA_HOME/data/storage" "$VOLUMES/storage"

cd "$CURRENT_ONPREM"
if [[ -f .env ]]; then
  log "复用上次未完成安装的 .env"
else
  ./scripts/bootstrap-mode-b.sh
fi
select_web_image "$RELEASE_IMAGE"
./scripts/verify-on-prem-ready.sh install

log "下载镜像并启动…"
./scripts/stack.sh up
log "建立数据库结构…"
./scripts/apply-migrations.sh
wait_web_ready || die "健康检查未通过。查看: cd $CURRENT_ONPREM && ./scripts/stack.sh logs web"

cat >"$MESA_HOME/config/install.json" <<JSON
{
  "mesaHome": "$MESA_HOME",
  "onPremDir": "$CURRENT_ONPREM",
  "installedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
JSON
cat >"$MESA_HOME/bin/mesa-stack" <<WRAPPER
#!/usr/bin/env bash
exec "$CURRENT_ONPREM/scripts/stack.sh" "\$@"
WRAPPER
chmod +x "$MESA_HOME/bin/mesa-stack"

log "开机自启与定时任务…"
cat >/etc/systemd/system/mesa-on-prem.service <<UNIT
[Unit]
Description=Mesa on-prem Docker stack
After=docker.service network-online.target
Requires=docker.service
Wants=network-online.target

[Service]
Type=oneshot
RemainAfterExit=yes
WorkingDirectory=$CURRENT_ONPREM
ExecStart=$CURRENT_ONPREM/scripts/stack.sh up
ExecStop=$CURRENT_ONPREM/scripts/stack.sh down
TimeoutStartSec=0

[Install]
WantedBy=multi-user.target
UNIT
sed -e "s|__MESA_HOME__|${MESA_HOME}|g" -e "s|__ONPREM_DIR__|${CURRENT_ONPREM}|g" \
  systemd/mesa-daily-cutover.service.in >/etc/systemd/system/mesa-daily-cutover.service
cp systemd/mesa-daily-cutover.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable mesa-on-prem.service
systemctl enable --now mesa-daily-cutover.timer
install_timers

# The built-in admin exists from the start but cannot sign in until the store is claimed at /setup.
curl -fsS -X POST http://127.0.0.1:3000/api/setup/ensure-prem-builtin-admin >/dev/null \
  || die "内置管理员账号创建失败；重新运行本脚本"

# Written last: from here on this machine counts as installed.
record_installed "$RELEASE_DIR"

LAN_IP="$(hostname -I | awk '{print $1}')"
log "安装完成：${RELEASE_ID}（${SECONDS} 秒）"
log "  开户:   http://${LAN_IP}/setup"
log "  认领后: cd $CURRENT_ONPREM && sudo ./scripts/verify-on-prem-ready.sh post-claim"
log "  公网:   sudo $CURRENT_ONPREM/scripts/setup-cloudflared-tunnel.sh --token … --origin https://<店名>.oulin.eu"
log "  打印:   另机安装 Windows Fiscal Agent，服务器地址填 http://${LAN_IP}"
