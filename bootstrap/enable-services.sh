#!/usr/bin/env bash
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "Run as root: sudo bash $0" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INFRA_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
AGENT_USER="${SUDO_USER:-ubuntu}"

echo "[*] Installing systemd units from ${INFRA_DIR}/systemd for user=${AGENT_USER}..."

for unit in t3code.service cyber-overnight.service cyber-overnight.timer; do
  sed "s|__AGENT_USER__|${AGENT_USER}|g; s|__INFRA_DIR__|${INFRA_DIR}|g" \
    "${INFRA_DIR}/systemd/${unit}" > "/etc/systemd/system/${unit}"
done

# Antigravity remote control runs as a user systemd service (optional if agy is installed)
USER_SYSTEMD_DIR="/home/${AGENT_USER}/.config/systemd/user"
mkdir -p "${USER_SYSTEMD_DIR}"
sed "s|__INFRA_DIR__|${INFRA_DIR}|g" \
  "${INFRA_DIR}/systemd/agy-remote.service" > "${USER_SYSTEMD_DIR}/agy-remote.service"
chown -R "${AGENT_USER}:${AGENT_USER}" "/home/${AGENT_USER}/.config/systemd"
loginctl enable-linger "${AGENT_USER}" || true

systemctl daemon-reload
systemctl enable --now t3code.service
systemctl enable --now cyber-overnight.timer

echo "[+] Enabled t3code.service and cyber-overnight.timer."
echo "    To enable Antigravity remote control daemon as ${AGENT_USER}, run:"
echo "      systemctl --user enable --now agy-remote.service"
echo "    To tighten SSH to Tailscale-only after verifying Tailscale works:"
echo "      sudo ufw delete allow OpenSSH && sudo tailscale up --ssh"
