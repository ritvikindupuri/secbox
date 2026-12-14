# Cyber Agent Infra ($0/mo Autonomous Stack)

A **$0/month** autonomous cybersecurity & coding agent infrastructure built for **Red Team, Blue Team, Purple Team, Cloud Security, Container Security, and AI Security** — accessible securely from your phone over **Tailscale**, orchestrated by **T3 Code** (`pingdotgg/t3code`), **Claude Code**, and **Google Antigravity (`agy`)**, with an autonomous **overnight task runner** ("while you sleep").

---

## Architecture

```text
  [ Your Phone: Tailscale + T3 Code App / Browser + ntfy ]
                             │
              (Encrypted Tailscale Mesh / HTTPS)
                             ▼
  [ $0 Control Plane: OCI Always-Free ARM64 VPS OR Home Linux PC ]
    ├── T3 Code (systemd) ─── Unified web/mobile UI + parallel git worktrees
    │     ├── Claude Code
    │     └── Antigravity CLI (`agy`)
    ├── Overnight Runner ──── Scope-checked task queue (`agy -p` / `claude -p`)
    ├── ntfy (Docker) ─────── Private push alerts to your phone
    └── Sandbox Controller (`sandboxes/sandbox_ctl.py`)
          ├── Hardened Docker Cyber Toolbox (Red/Blue/Cloud/Container/AI Sec)
          ├── Incus MicroVMs/Containers (auto-enabled if host has /dev/kvm)
          └── Modal Free Tier ($30/mo free credit) for x86_64 VMs & GPU burst
```

---

## Zero-Dollar ($0/mo) Stack Picks

| Layer | $0 Option A (Cloud — Zero Hardware) | $0 Option B (Home Linux / Spare PC) |
| :--- | :--- | :--- |
| **Compute Host** | **Oracle Cloud Always Free** (`VM.Standard.A1.Flex`, up to 4 ARM64 OCPUs / 24 GB RAM) | Any spare laptop/desktop/minipc running Ubuntu 24.04 |
| **VPN / Phone Access** | **Tailscale Personal Free** (MagicDNS + `tailscale serve` HTTPS, 0 public ports) | Same |
| **Agent Control Plane** | **T3 Code** + **Claude Code** + **Antigravity (`agy`)** using existing accounts | Same |
| **Sandboxes / VMs** | Hardened non-root **Docker** (`linux/arm64`) + **Modal** (\$30/mo free credit for x86/Firecracker-like sandboxes) | **Incus** (KVM VMs + system containers) + **Docker** |
| **GPU (Only When Needed)** | **Modal** (\$30/mo free credit) / **Kaggle** (30h/wk T4x2) / **Colab** | Local GPU or Modal free tier |
| **Phone Alerts** | Self-hosted **ntfy** over Tailscale | Same |

> **Why not raw Firecracker on OCI Always Free?** Oracle's Always Free Ampere A1 (ARM64) instances do not support nested KVM (`/dev/kvm`), so raw Firecracker cannot run inside them. This repo automatically adapts: it uses hardened capability-dropped Docker containers on OCI ARM64 and offloads x86_64/GPU workloads to Modal's free tier, **or** enables native KVM/Incus VMs if you run it on a home Linux box with `/dev/kvm`.

---

## Quick Start

### 1. Provision Your $0 Host
- **Cloud ($0):** Create an **Oracle Cloud Always Free** Ubuntu 24.04 ARM64 instance (`VM.Standard.A1.Flex`, 4 OCPU / 24 GB RAM), or
- **Home ($0):** Install Ubuntu 24.04 Server on any spare machine.

### 2. Run the Bootstrap Script
Clone or copy this directory to `/opt/cyber-agent-infra` on the server, then run:
```bash
sudo bash bootstrap/install-vps.sh
```
This installs and hardens:
- **UFW Firewall** (blocks all public inbound traffic except what Tailscale handles; optional SSH fallback)
- **Tailscale** + **Docker** + **Node.js** + **Python (`uv`)**
- **T3 Code** (`t3`), **Claude Code**, and checks **Antigravity (`agy`)**
- **Incus** (automatically installed if `/dev/kvm` is present)

### 3. Pair Tailscale & Your Phone
```bash
# Authenticate Tailscale
sudo tailscale up

# Start persistent services (T3 Code, ntfy, overnight timer)
sudo bash bootstrap/enable-services.sh

# Pair T3 Code over Tailscale HTTPS (scan the QR code on your phone!)
t3 pair --tailscale
```
Install the **Tailscale** and **ntfy** apps on your phone:
- Open `https://<your-host>.<your-tailnet>.ts.net` (or the T3 Code app) to approve diffs, watch terminals, and steer Claude Code / Antigravity from bed.
- Subscribe to your private `ntfy` server (`https://<your-host>.<your-tailnet>.ts.net:8443` or Tailscale IP port `8090`) for morning reports and approval alerts.

### 4. Configure Scope & Queue Overnight Tasks
1. Copy `agents/scope.example.yaml` to `agents/scope.yaml` and list **only** your authorized targets, labs, repos, and cloud accounts.
2. Copy `tasks/backlog.example.yaml` to `tasks/backlog.yaml` with the tasks you want run while you sleep.
3. Test a dry run:
   ```bash
   python3 runner/overnight_runner.py --dry-run
   ```
4. Enable the nightly timer (`systemd/cyber-overnight.timer`).

---

## Option C: 100% Free Cloud (GitHub Actions + Codespaces — No Credit Card)

If you want this running in the cloud with **zero credit card**:
1. Push this folder to a GitHub repository.
2. **Nightly Cloud Audits (`.github/workflows/cyber-audit.yml`):**
   - Runs automatically every night at `01:30 UTC` on GitHub's cloud Ubuntu runners (**2,000 min/month free** on private repos, unlimited on public repos).
   - Runs deterministic `checkov`, `trivy`, and `bandit` baselines inside `cyber-toolbox`, generates `reports/latest.sarif`, and uploads artifacts.
   - Add `ANTHROPIC_API_KEY` (and optionally `NTFY_TOPIC`) in **Repo Settings → Secrets and variables → Actions** to unlock autonomous `claude` fix PRs (`--auto-pr`) and phone alerts.
3. **Phone / Live Interactive Sessions (`.devcontainer/devcontainer.json`):**
   - Open the repo in **GitHub Codespaces** (120 core-hours/month free) from your browser/phone—Docker, Node 22, Python 3.12, Tailscale, T3 Code, and Claude Code are pre-configured.

---

## Directory Layout

- `bootstrap/` — VPS hardening, one-shot `setup-all.sh`, and service setup scripts
- `systemd/` — Persistent services for T3 Code, Antigravity Remote Control, and the overnight task loop
- `docker/` — Hardened multi-arch cyber toolbox (`Dockerfile.cyber-toolbox`) + `ntfy` Compose stack
- `sandboxes/` — Unified sandbox controller (`sandbox_ctl.py`) supporting Docker, Incus (KVM), and Modal (\$30/mo free tier)
- `agents/` — Multi-agent cyber personas (Red, Blue, Purple, Cloud/Container Sec, AI Sec) + strict `scope.yaml` guardrails
- `runner/` — Autonomous overnight task runner (`overnight_runner.py`) with `--worktree` git branch isolation, optional `--auto-pr` draft PRs, `reports/latest.sarif` SARIF 2.1.0 export, and `ntfy` push alerts
- `labs/vulnerable-stack/` — Intentional Cloud, Container, and AI/MCP security benchmark targets
- `tasks/` — Task queue backlog templates

---

## Security Guardrails

1. **Authorized Scope Only:** `overnight_runner.py` enforces `agents/scope.yaml` before dispatching any pentesting or active scanning task.
2. **No Host Docker Socket in Sandboxes:** Agents never mount `/var/run/docker.sock` inside untrusted target sandboxes.
3. **Zero Host Secrets in Containers:** API keys stay on the control plane, never baked into target/malware analysis containers.
4. **Tailscale-Only Exposure:** T3 Code and `ntfy` bind behind Tailscale rather than the public internet.
