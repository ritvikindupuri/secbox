# Technical Documentation

Deep-dive engineering reference for **AegisOps**: security boundaries, sandbox internals, scope enforcement, SARIF 2.1.0 reporting, and deployment topologies.

---

## 1. Security Isolation Model

Autonomous cybersecurity agents routinely inspect untrusted repositories, IaC manifests, container images, and external inputs that may contain prompt injection payloads or malicious scripts. AegisOps enforces a **3-tier boundary**:

1. **Control Plane Separation**
   - `runner/overnight_runner.py`, `T3 Code`, and credential stores run on the control plane.
   - Untrusted targets and scanning tools never execute directly on the host OS.
2. **Ephemeral Sandbox Execution (`sandboxes/sandbox_ctl.py`)**
   - **Docker backend** (default on OCI Always-Free ARM64, WSL2, and GitHub Actions):
     - Runs as unprivileged user `analyst` (UID `1001`) inside `cyber-toolbox:latest`.
     - Drops all Linux capabilities (`--cap-drop=ALL`).
     - Enforces `--security-opt=no-new-privileges:true`, `--pids-limit=256`, `--memory=2g`, and `--cpus=2`.
     - Attaches to an isolated bridge network (`cyber-sandbox-net` with inter-container communication disabled) or `--network none` for offline static/AI-MCP/malware audits.
     - **Never** mounts `/var/run/docker.sock`.
   - **Incus backend** (auto-detected when `/dev/kvm` exists):
     - Spawns hardware-virtualized KVM VMs (`incus launch --vm`) or unprivileged system containers, then tears them down automatically after execution.
   - **Modal burst backend** (`sandboxes/modal_burst.py`):
     - Dispatches x86_64 or GPU-accelerated workloads (e.g., NVIDIA T4) on demand with zero idle cost.
3. **Authorized Scope Gate (`agents/scope.yaml`)**
   - Before dispatching any task, `is_target_authorized()` validates every IP, CIDR, domain pattern, and repository path against the explicit allowlist in `agents/scope.yaml`.
   - Unlisted targets are immediately marked `blocked`, never executed, and trigger a high-priority `ntfy` alert.

---

## 2. Autonomous Runner & Git Worktree Lifecycle

`runner/overnight_runner.py` orchestrates queued tasks from `tasks/backlog.yaml`:

1. **Task Loading & Scope Verification:** Reads pending tasks up to `--max-tasks` and validates each target against `agents/scope.yaml`.
2. **Worktree Isolation (`--worktree`):** When inside a Git repository, creates an isolated branch `agent/<task-id>` under `worktrees/<task-id>` so concurrent or overnight edits never conflict with `main`.
3. **Headless Agent Dispatch:** Invokes either Google Antigravity (`agy -p <prompt> --output-format text`) or Google Gemini CLI (`gemini --headless -p <prompt> --model gemini-4-hydrogen`), using the persona and rules in `agents/AGENTS.md`.
4. **Draft PR Automation (`--auto-pr`):** If changes are made in the task worktree and `gh` CLI is available, commits changes (`security(<role>): automated fix for <task-id>`), pushes the branch, and opens a draft pull request.
5. **SARIF 2.1.0 & Summary Export:** `runner/sarif_export.py` generates `reports/latest.sarif` and `reports/summary-<timestamp>.sarif` alongside per-task Markdown reports (`reports/<task-id>.md`).
6. **Mobile Push Notification (`ntfy`):** Posts run summaries and blocked-target warnings to `$NTFY_URL/$NTFY_TOPIC`.

---

## 3. Deployment Topologies

| Topology | Host Requirements | Virtualization / Sandboxes | Remote Phone Access | Monthly Cost |
| :--- | :--- | :--- | :--- | :--- |
| **GitHub Cloud** | None (GitHub Actions + Codespaces) | Docker-in-Docker (`ubuntu-latest`) | GitHub Mobile, Codespaces browser, `ntfy` | **\$0** (no credit card) |
| **Local PC (WSL2)** | Windows PC + Ubuntu 24.04 WSL2 | Docker Desktop / Linux Docker | Tailscale or Cloudflare Tunnel | **\$0** (no credit card) |
| **OCI Always Free** | Oracle Cloud `VM.Standard.A1.Flex` | Hardened ARM64 Docker + Modal burst | Tailscale (`t3 pair --tailscale`) | **\$0** (card check at signup) |
| **Home Linux / Bare Metal** | x86_64 Ubuntu 24.04 with `/dev/kvm` | Native Incus KVM VMs + Docker | Tailscale (`t3 pair --tailscale`) | **\$0** |

---

## 4. Repository File Reference

- `bootstrap/install-vps.sh` — Hardens Ubuntu 24.04 (`ufw`, `fail2ban`), installs Tailscale, Docker, Node.js 22, T3 Code, Gemini CLI, and Incus (when `/dev/kvm` is present).
- `bootstrap/enable-services.sh` — Installs `systemd` units (`t3code.service`, `agy-remote.service`, `cyber-overnight.service`, `cyber-overnight.timer`).
- `bootstrap/setup-all.sh` — Single-command interactive orchestrator for fresh VPS setups.
- `docker/Dockerfile.cyber-toolbox` — Multi-arch (`arm64` + `amd64`) non-root security toolbox image.
- `docker/docker-compose.yml` — Localhost-bound `ntfy` server and `cyber-toolbox` build profile.
- `sandboxes/sandbox_ctl.py` — Unified CLI (`capabilities`, `create`, `exec`, `run-once`, `destroy`, `list`).
- `sandboxes/modal_burst.py` — Serverless x86_64 and T4 GPU burst runner for Modal.
- `runner/overnight_runner.py` — Scope-checked task runner with worktrees, draft PRs, and `ntfy` alerts.
- `runner/sarif_export.py` — Converts run outputs into SARIF 2.1.0 JSON.
- `.github/workflows/cyber-audit.yml` — Nightly scheduled and manually dispatchable cloud workflow.
- `.devcontainer/devcontainer.json` — GitHub Codespaces definition with Docker-in-Docker and Tailscale.
