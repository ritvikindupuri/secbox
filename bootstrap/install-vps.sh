#!/usr/bin/env bash
set -euo pipefail

# Cyber Agent Infra Bootstrap (Ubuntu 24.04 — OCI Always Free ARM64 or x86_64 KVM)
if [[ $EUID -ne 0 ]]; then
  echo "Run as root: sudo bash $0" >&2
  exit 1
fi

AGENT_USER="${SUDO_USER:-ubuntu}"
ARCH="$(uname -m)"
echo "[*] Bootstrapping Cyber Agent Infra on $(hostname) (${ARCH}) for user=${AGENT_USER}"

export DEBIAN_FRONTEND=noninteractive
apt-get update -y
apt-get install -y --no-install-recommends \
  ca-certificates curl wget git jq tmux ufw fail2ban \
  python3 python3-pip python3-venv unzip gnupg lsb-release

# 1. Tailscale
if ! command -v tailscale >/dev/null 2>&1; then
  echo "[*] Installing Tailscale..."
  curl -fsSL https://tailscale.com/install.sh | sh
fi

# 2. Docker & Compose
if ! command -v docker >/dev/null 2>&1; then
  echo "[*] Installing Docker..."
  curl -fsSL https://get.docker.com | sh
  usermod -aG docker "${AGENT_USER}"
fi

# Create isolated internal sandbox bridge (no host LAN access from sandboxes)
if ! docker network inspect cyber-sandbox-net >/dev/null 2>&1; then
  docker network create \
    --driver bridge \
    --opt com.docker.network.bridge.enable_icc=false \
    cyber-sandbox-net || true
fi

# 3. Incus (only if hardware KVM is available — e.g., home Linux / bare metal)
if [[ -e /dev/kvm ]]; then
  echo "[*] /dev/kvm detected! Installing Incus for KVM microVMs & system containers..."
  apt-get install -y incus || true
  usermod -aG incus-admin "${AGENT_USER}" || true
else
  echo "[!] No /dev/kvm detected (expected on OCI Always Free ARM64). Using hardened Docker + optional Modal free-tier sandboxes."
fi

# 4. Node.js 22 LTS (for T3 Code + Claude Code)
if ! command -v node >/dev/null 2>&1; then
  echo "[*] Installing Node.js 22 LTS..."
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi

# 5. Python tooling (uv + PyYAML + requests + optional modal)
sudo -u "${AGENT_USER}" bash -lc '
  python3 -m pip install --user --break-system-packages pyyaml requests modal || true
'

# 6. T3 Code + Claude Code (as AGENT_USER)
sudo -u "${AGENT_USER}" bash -lc '
  if ! command -v t3 >/dev/null 2>&1; then
    echo "[*] Installing T3 Code..."
    curl -fsSL https://t3.codes/install.sh | sh || npm install -g t3
  fi
  if ! command -v claude >/dev/null 2>&1; then
    echo "[*] Installing Claude Code..."
    npm install -g @anthropic-ai/claude-code || true
  fi
'

# 7. Check Antigravity CLI (agy)
if ! sudo -u "${AGENT_USER}" bash -lc 'command -v agy >/dev/null 2>&1'; then
  echo "[!] Antigravity CLI (agy) not found in PATH yet."
  echo "    Install per https://antigravity.google/docs/getting-started and authenticate as ${AGENT_USER}."
fi

# 8. UFW Firewall Hardening (Tailscale-first, keep SSH open until Tailscale SSH is verified)
echo "[*] Configuring UFW firewall..."
ufw --force reset
ufw default deny incoming
ufw default allow outgoing
ufw allow in on tailscale0
ufw allow OpenSSH
ufw --force enable

echo "[+] Bootstrap complete!"
echo "Next steps:"
echo "  1. sudo tailscale up"
echo "  2. Log in to Claude Code (claude) and Antigravity (agy) as ${AGENT_USER}"
echo "  3. Build cyber toolbox & start ntfy: docker compose -f docker/docker-compose.yml up -d --build"
echo "  4. Enable systemd services: sudo bash bootstrap/enable-services.sh"
echo "  5. Pair phone: t3 pair --tailscale"
