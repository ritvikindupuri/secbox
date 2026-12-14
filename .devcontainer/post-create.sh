#!/usr/bin/env bash
set -euo pipefail

echo "[*] Installing Python dependencies..."
python3 -m pip install --user pyyaml requests modal || true

echo "[*] Installing T3 Code and Claude Code..."
curl -fsSL https://t3.codes/install.sh | sh || npm install -g t3 || true
npm install -g @anthropic-ai/claude-code || true

echo "[*] Initializing local config files if missing..."
[[ -f .env ]] || cp .env.example .env
[[ -f agents/scope.yaml ]] || sed "s|/opt/cyber-agent-infra|$(pwd)|g" agents/scope.example.yaml > agents/scope.yaml
[[ -f tasks/backlog.yaml ]] || sed "s|/opt/cyber-agent-infra|$(pwd)|g" tasks/backlog.example.yaml > tasks/backlog.yaml

echo "[*] Creating isolated sandbox Docker network..."
docker network create --driver bridge --opt com.docker.network.bridge.enable_icc=false cyber-sandbox-net || true

echo "[+] Codespace ready!"
echo "    1. Build cyber toolbox: docker build -t cyber-toolbox:latest -f docker/Dockerfile.cyber-toolbox docker"
echo "    2. Connect Tailscale:   sudo tailscale up"
echo "    3. Start & pair T3:     t3 up --lan && t3 pair --tailscale"
