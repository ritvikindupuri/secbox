#!/usr/bin/env bash
set -euo pipefail

# One-shot interactive VPS setup script for Ubuntu 24.04 (run from /opt/cyber-agent-infra)
if [[ $EUID -ne 0 ]]; then
  echo "Run as root: sudo bash $0" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
INFRA_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
AGENT_USER="${SUDO_USER:-ubuntu}"

cd "${INFRA_DIR}"

echo "[1/6] Running VPS bootstrap..."
bash "${INFRA_DIR}/bootstrap/install-vps.sh"

echo "[2/6] Initializing config files if missing..."
[[ -f .env ]] || cp .env.example .env
[[ -f agents/scope.yaml ]] || cp agents/scope.example.yaml agents/scope.yaml
[[ -f tasks/backlog.yaml ]] || cp tasks/backlog.example.yaml tasks/backlog.yaml
chown -R "${AGENT_USER}:${AGENT_USER}" "${INFRA_DIR}"

echo "[3/6] Connecting Tailscale (complete auth URL if prompted)..."
tailscale up

echo "[4/6] Building hardened cyber-toolbox and starting ntfy..."
docker compose -f docker/docker-compose.yml --profile build-only build
docker compose -f docker/docker-compose.yml up -d

echo "[5/6] Enabling persistent systemd services..."
bash "${INFRA_DIR}/bootstrap/enable-services.sh"

echo "[6/6] Generating T3 Code Tailscale pairing QR code..."
sudo -u "${AGENT_USER}" bash -lc 't3 pair --tailscale'

echo "[+] All done! Verify your runner with:"
echo "    python3 runner/overnight_runner.py --dry-run --worktree"
