#!/usr/bin/env bash
# Prepare a bare Ubuntu machine for a Mesa store: SSH, Tailscale, Docker, oras, time zone, no sleep.
# Self-contained, so it can be copied to a machine that has nothing yet. Safe to repeat.
#
#   sudo bash init-store-machine.sh            install what is missing, check, print the registration row
#   sudo bash init-store-machine.sh --check    change nothing; report what is missing (exit 1 if anything is)
#
# Optional, off unless given:
#   --passwordless-sudo   the SSH user may run sudo without a password
#   --firewall            ufw: only SSH and http from outside
set -euo pipefail

TIMEZONE="Europe/Lisbon"
# oras downloads releases. Version pinned with its published checksum; change both together.
ORAS_VERSION="1.3.0"
ORAS_SHA256_AMD64="6cdc692f929100feb08aa8de584d02f7bcc30ec7d88bc2adc2054d782db57c64"
BASE_PACKAGES=(openssh-server curl openssl unzip rsync ca-certificates python3 jq)
SLEEP_TARGETS=(sleep.target suspend.target hibernate.target hybrid-sleep.target)

CHECK_ONLY=0
PASSWORDLESS_SUDO=0
FIREWALL=0
while [[ $# -gt 0 ]]; do
  case "$1" in
    --check) CHECK_ONLY=1; shift ;;
    --passwordless-sudo) PASSWORDLESS_SUDO=1; shift ;;
    --firewall) FIREWALL=1; shift ;;
    -h|--help) sed -n '2,11s/^# \{0,1\}//p' "$0"; exit 0 ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

say() { printf '\n== %s ==\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

[[ "$(id -u)" -eq 0 ]] || die "请用 sudo 运行"
# shellcheck source=/dev/null
. /etc/os-release
[[ "$ID" == ubuntu && ( "$VERSION_ID" == 22.04 || "$VERSION_ID" == 24.04 ) ]] || die "只支持 Ubuntu 22.04 / 24.04（本机 ${PRETTY_NAME}）"
[[ "$(dpkg --print-architecture)" == amd64 ]] || die "只支持 x86_64 机器"
STORE_USER="${SUDO_USER:-}"
[[ -n "$STORE_USER" && "$STORE_USER" != root ]] || STORE_USER=""

packages_installed() {
  local p
  for p in "${BASE_PACKAGES[@]}"; do
    [[ "$(dpkg-query -W -f '${Status}' "$p" 2>/dev/null)" == "install ok installed" ]] || return 1
  done
}
# Ubuntu 24.04 starts SSH through ssh.socket, 22.04 through ssh.service.
ssh_enabled() { systemctl is-enabled --quiet ssh.socket 2>/dev/null || systemctl is-enabled --quiet ssh.service 2>/dev/null; }
docker_ready() { docker compose version >/dev/null 2>&1 && docker info >/dev/null 2>&1; }
docker_enabled() { systemctl is-enabled --quiet docker; }
tailscale_ready() { [[ "$(tailscale status --json 2>/dev/null | jq -r .BackendState 2>/dev/null)" == Running ]]; }
tailscale_enabled() { systemctl is-enabled --quiet tailscaled 2>/dev/null; }
sleep_masked() {
  local t
  for t in "${SLEEP_TARGETS[@]}"; do
    [[ "$(systemctl is-enabled "$t" 2>/dev/null)" == masked ]] || return 1
  done
}
timezone_set() { [[ "$(timedatectl show -p Timezone --value)" == "$TIMEZONE" ]]; }
clock_synced() { [[ "$(timedatectl show -p NTP --value)" == yes ]]; }
user_in_docker_group() { [[ -z "$STORE_USER" ]] || id -nG "$STORE_USER" | tr ' ' '\n' | grep -qx docker; }
oras_ready() { oras version >/dev/null 2>&1; }

install_oras() {
  local tmp rc=0
  tmp="$(mktemp -d)"
  curl -fsSL --retry 3 --max-time 300 -o "$tmp/oras.tgz" \
    "https://github.com/oras-project/oras/releases/download/v${ORAS_VERSION}/oras_${ORAS_VERSION}_linux_amd64.tar.gz" \
    && echo "${ORAS_SHA256_AMD64}  $tmp/oras.tgz" | sha256sum -c --quiet - \
    && tar -xzf "$tmp/oras.tgz" -C "$tmp" oras \
    && install -m 0755 "$tmp/oras" /usr/local/bin/oras || rc=1
  rm -rf "$tmp"
  return "$rc"
}

prepare() {
  export DEBIAN_FRONTEND=noninteractive
  if ! packages_installed; then
    say "基础工具"
    apt-get update -q
    apt-get install -yq "${BASE_PACKAGES[@]}"
  fi
  if [[ "$VERSION_ID" == 22.04 ]]; then systemctl enable --now ssh.service; else systemctl enable --now ssh.socket; fi
  if ! timezone_set; then say "时区 ${TIMEZONE}"; timedatectl set-timezone "$TIMEZONE"; fi
  clock_synced || timedatectl set-ntp true
  if ! sleep_masked; then say "关闭休眠"; systemctl mask "${SLEEP_TARGETS[@]}"; fi

  if ! docker_ready; then
    say "Docker"
    curl -fsSL https://get.docker.com | sh
  fi
  systemctl enable --now docker
  docker_ready || die "Docker 已安装但没有运行: sudo journalctl -u docker -n 50"
  user_in_docker_group || usermod -aG docker "$STORE_USER"
  if ! oras_ready; then say "oras ${ORAS_VERSION}"; install_oras || die "oras 下载或校验失败；重新运行本脚本"; fi

  if [[ "$PASSWORDLESS_SUDO" == 1 ]]; then
    [[ -n "$STORE_USER" ]] || die "--passwordless-sudo 要由店机用户通过 sudo 运行"
    say "免密 sudo: ${STORE_USER}"
    local rule
    rule="$(mktemp)"
    printf '%s ALL=(ALL) NOPASSWD:ALL\n' "$STORE_USER" >"$rule"
    visudo -cqf "$rule" || die "sudo 规则无效"
    install -m 0440 "$rule" /etc/sudoers.d/90-mesa-store
    rm -f "$rule"
  fi
  if [[ "$FIREWALL" == 1 ]]; then
    say "防火墙"
    apt-get install -yq ufw
    ufw allow 22/tcp
    ufw allow 80/tcp
    ufw --force enable
  fi

  # Last: it waits for a person to open the login link.
  if ! command -v tailscale >/dev/null 2>&1; then
    say "Tailscale"
    curl -fsSL https://tailscale.com/install.sh | sh
  fi
  systemctl enable --now tailscaled
  if ! tailscale_ready; then
    say "Tailscale 登录：在任意设备打开下面的链接"
    tailscale up --ssh
  fi
}

FAILED=0
report() {
  if "$2"; then printf '  ok    %s\n' "$1"; else printf '  缺少  %s\n' "$1"; FAILED=1; fi
}

[[ "$CHECK_ONLY" == 1 ]] || prepare

say "检查"
report "基础工具" packages_installed
report "SSH 开机自启" ssh_enabled
report "时区 ${TIMEZONE}" timezone_set
report "自动对时" clock_synced
report "不休眠" sleep_masked
report "Docker + Compose" docker_ready
report "Docker 开机自启" docker_enabled
report "用户 ${STORE_USER:-（未知）} 可用 docker" user_in_docker_group
report "oras" oras_ready
report "Tailscale 已登录" tailscale_ready
report "Tailscale 开机自启" tailscale_enabled
[[ "$FAILED" == 0 ]] || { echo; echo "有缺项。补齐: sudo bash $0"; exit 1; }

say "登记到 docs/technical/on-prem-store-hosts.zh.md"
printf '| <店名> | `%s` | `%s` | `%s` | `%s` | %s |\n' \
  "$(tailscale status --json | jq -r '.Self.DNSName | split(".")[0]')" "$(tailscale ip -4 | head -1)" \
  "$(hostname -I | awk '{print $1}')" "${STORE_USER:-?}" "$PRETTY_NAME"
