# Technical Documentation

Engineering reference for **SecBox**: security isolation boundaries, scope-gate validation, runner and Git worktree internals, sandbox CLI usage, benchmark lab specifications, and cloud CI/CD integration.

---

## 1. Security Isolation Model

Autonomous security agents inspect untrusted repositories, infrastructure manifests, container configurations, and external text that may contain indirect prompt injection payloads or malicious scripts. SecBox enforces a strict **3-tier isolation boundary**:

1. **Control Plane Separation**
   - `runner/overnight_runner.py`, `T3 Code`, and credential stores remain on the control plane host or GitHub Actions runner environment.
   - Untrusted targets and scanning tools never execute directly on the host operating system.

2. **Ephemeral Sandbox Execution (`sandboxes/sandbox_ctl.py`)**
   - **Docker backend** (default on GitHub Actions, WSL2, and Oracle Cloud Always-Free ARM64):
     - Runs inside `cyber-toolbox:latest` as unprivileged user `analyst` (UID `1001`).
     - Drops all Linux capabilities (`--cap-drop=ALL`).
     - Enforces `--security-opt=no-new-privileges:true`, `--pids-limit=256`, `--memory=2g`, and `--cpus=2`.
     - Attaches to an isolated bridge network (`cyber-sandbox-net` with inter-container communication disabled) or `--network none` for offline static, malware, and AI-MCP audits.
     - **Never** mounts `/var/run/docker.sock`.
   - **Incus backend** (auto-detected when `/dev/kvm` exists on bare-metal or KVM-enabled Linux hosts):
     - Launches hardware-virtualized KVM VMs (`incus launch --vm`) or unprivileged system containers and force-deletes them after task completion.
   - **Modal burst backend** (`sandboxes/modal_burst.py`):
     - Dispatches isolated x86_64 CPU or NVIDIA T4 GPU workloads on demand with zero idle cost.

3. **Authorized Scope Gate (`agents/scope.yaml`)**
   - Before any AI model or scanner runs, `is_target_authorized()` in `runner/overnight_runner.py` validates every task target against `agents/scope.yaml`.
   - Supports IPv4/IPv6 addresses and CIDR subnets (`ipaddress`), case-insensitive domain glob patterns (`fnmatch`), and canonicalized repository paths (`Path.resolve()`).
   - Unlisted targets are immediately marked `blocked`, skipped before execution, recorded in `latest.sarif`, and trigger a high-priority `ntfy` phone alert.

---

## 2. Autonomous Runner, Worktrees & SARIF 2.1.0

`runner/overnight_runner.py` orchestrates tasks from `tasks/backlog.yaml`:

1. **Backlog & Scope Loading:** Reads pending tasks up to `--max-tasks` (default `5`) and checks each target against `agents/scope.yaml`.
2. **Git Worktree Isolation (`--worktree`):** Creates an isolated branch `agent/<task-id>` under `worktrees/<task-id>` so concurrent or overnight edits never conflict with `main`.
3. **Headless Agent Dispatch:** Invokes either:
   - **Google Gemini CLI:** `gemini --headless -p <prompt> --model <GEMINI_MODEL>` (defaults to `gemini-4-hydrogen`).
   - **Google Antigravity CLI:** `agy -p <prompt> --output-format text`.
4. **Draft Pull Request Automation (`--auto-pr`):** When changes exist in the worktree and `gh` CLI is authenticated, commits (`security(<role>): automated fix for <task-id>`), pushes the branch, and opens a draft pull request.
5. **SARIF 2.1.0 & Report Generation:** `runner/sarif_export.py` writes `reports/latest.sarif` and `reports/summary-<timestamp>.sarif` (conformant with `sarif-2.1.0.json`) alongside per-task Markdown reports (`reports/<task-id>.md`).
6. **Mobile Push Alerts (`ntfy`):** Sends completion summaries and blocked-target alerts to `$NTFY_URL/$NTFY_TOPIC` (skipped automatically when `NTFY_TOPIC` is empty).

---

## 3. Configuration Schemas

### `agents/scope.yaml`

```yaml
authorized:
  cidrs:
    - "127.0.0.1/32"
    - "10.0.0.0/8"
  domains:
    - "localhost"
    - "*.internal.lab"
  repos:
    - "/opt/secbox"
  allow_wildcards: false
```

### `tasks/backlog.yaml`

```yaml
tasks:
  - id: container-sec-docker-audit
    role: container-sec          # cloud-sec | container-sec | ai-sec | red-team | blue-team | purple-team
    agent: gemini                # gemini | agy
    status: pending              # pending | done | failed | blocked | timeout
    target: "/opt/secbox"
    target_paths: "docker"
    prompt: >
      Audit docker/Dockerfile.cyber-toolbox and docker/docker-compose.yml
      using sandbox_ctl.py and verify non-root capability drops.
```

---

## 4. CLI Reference

### Sandbox Controller (`sandboxes/sandbox_ctl.py`)

```bash
# Inspect host architecture, /dev/kvm availability, and enabled backends
python3 sandboxes/sandbox_ctl.py capabilities

# List active task sandboxes
python3 sandboxes/sandbox_ctl.py list

# One-off hardened Docker scan (isolated network or --network none)
python3 sandboxes/sandbox_ctl.py run-once --backend docker --network none --workspace "$PWD" \
  --cmd "trivy config /workspace/labs/vulnerable-stack/container"

# Persistent multi-command sandbox lifecycle
python3 sandboxes/sandbox_ctl.py create --backend docker --name sbx-audit --workspace "$PWD"
python3 sandboxes/sandbox_ctl.py exec --backend docker --name sbx-audit --cmd "checkov -d /workspace/labs/vulnerable-stack/terraform"
python3 sandboxes/sandbox_ctl.py destroy --backend docker --name sbx-audit

# Hardware-isolated KVM MicroVM (hosts with /dev/kvm)
python3 sandboxes/sandbox_ctl.py create --backend incus_vm --name sbx-vm
python3 sandboxes/sandbox_ctl.py exec --backend incus_vm --name sbx-vm --cmd "uname -a"
python3 sandboxes/sandbox_ctl.py destroy --backend incus_vm --name sbx-vm

# On-demand Modal x86_64 or T4 GPU burst
python3 sandboxes/sandbox_ctl.py run-once --backend modal --gpu T4 --cmd "nvidia-smi && hashcat --version"
```

### Overnight Runner & Agent CLIs

```bash
# Dry-run scope validation + SARIF 2.1.0 generation (no LLM calls)
python3 runner/overnight_runner.py --dry-run --worktree

# Execute up to 3 tasks with Gemini CLI and open draft PRs
python3 runner/overnight_runner.py --agent gemini --worktree --auto-pr --max-tasks 3

# Execute with Antigravity CLI
python3 runner/overnight_runner.py --agent agy --worktree

# Start Antigravity browser remote-control daemon
agy remote-control start --name secbox-vps

# Direct headless Gemini CLI invocation
GEMINI_API_KEY="your-key" gemini --headless -p "Audit labs/vulnerable-stack/terraform/main.tf" --model gemini-4-hydrogen
```

---

## 5. 6-Agent Cyber Range (`runner/cyber_range.py` & `labs/vulnerable-stack/`)

To prevent synthetic training fixtures from ever contaminating production repository scans, the 6-agent Cyber Range runs in its own isolated workflow (`.github/workflows/cyber-range.yml`, `cron: "0 2 * * *"`) and writes exclusively to `reports/cyber-range/`. `runner/overnight_runner.py` and `.github/workflows/cyber-audit.yml` never scan `labs/vulnerable-stack/`.

| Domain | Target Files | Simulated Weaknesses | Primary Scanner & Verification |
| :--- | :--- | :--- | :--- |
| **Cloud Attacks** | `labs/vulnerable-stack/terraform/main.tf` | Public S3 ACL (`public-read`), wildcard IAM policy (`Action: "*"`, `Resource: "*"`), world-open SSH (`0.0.0.0/0` port `22`) | `checkov`, hardened Terraform synthesis |
| **Container Escapes** | `labs/vulnerable-stack/container/Dockerfile`, `k8s-deployment.yaml` | Unpinned `python:latest` base, root container (`runAsUser: 0`), `privileged: true`, `hostNetwork: true`, `/var/run/docker.sock` mount | `trivy config`, `id && capsh --print` capability verification |
| **AI & MCP Exploits** | `labs/vulnerable-stack/ai-mcp/mock_mcp_server.py` | OS command injection (`shell=True`), uncanonicalized path traversal, hardcoded secret, unsanitized indirect prompt injection pass-through | `bandit`, static/guardrail patch verification |

Outputs emitted by `runner/cyber_range.py`:
- `reports/cyber-range/scorecard.md` & `scorecard.json`: overall detection hit rate (`detected_signals / total_signals`), guardrail status, and drill pass metrics.
- `reports/cyber-range/drill-<domain>.md` & `latest.sarif` (category `secbox-cyber-range`).

---

## 6. Cloud CI/CD & `SecBox Dot` Integration

* **Workflow 1 — Pinned Target Audit (`.github/workflows/cyber-audit.yml`):**
  * **Triggers:** Nightly `cron` (`30 1 * * *`) and `workflow_dispatch` (`target_repo`, `target_ref`, `target_paths`, `dry_run`, `role`, `task_prompt`).
  * **Target Isolation:** Checks out `target_repo` at exact `target_ref` (branch, tag, or commit SHA) into `${{ runner.temp }}/target-workspace`, records exact `rev-parse HEAD` commit SHA in `reports/baseline-summary.txt`, mounts only that target workspace into `--network none` `cyber-toolbox`, runs `checkov`, `trivy config`, `trivy fs --scanners misconfig,secret`, and `bandit`, then invokes `runner/overnight_runner.py --agent gemini --worktree`.
  * **Issue Queue Integration:** On scheduled/default runs (`--from-issues --close-issues`), consumes trusted open GitHub Issues labeled `secbox-task` created by `createCyberTaskIssue`.
  * **Outputs:** Uploads `reports/` as the `cyber-audit-reports` artifact and submits `reports/latest.sarif` (`category: secbox-pinned-audit`).
* **Workflow 2 — 6-Agent Cyber Range (`.github/workflows/cyber-range.yml`):**
  * **Triggers:** Nightly `cron` (`0 2 * * *`) and `workflow_dispatch` (`domain`, `mode`), wired to `SecBox Dot` via `triggerCyberRange`.
  * **Secrets & Variables:**
    * `GEMINI_API_KEY` (Secret): Enables `@google/gemini-cli` autonomous remediation and full-agent range drills.
    * `SECBOX_TARGET_TOKEN` (Secret, optional): Read token if `target_repo` is a private repository outside `secbox`.
    * `GEMINI_MODEL` (Variable, optional): Overrides default `gemini-4-hydrogen`.
    * `NTFY_TOPIC` (Secret, optional) & `NTFY_URL` (Variable, defaults to `https://ntfy.sh`).

---

## 7. Deployment Topologies

| Topology | Host Requirements | Virtualization / Sandboxes | Remote Phone Access | Cost |
| :--- | :--- | :--- | :--- | :--- |
| **GitHub Cloud** | None (GitHub Actions + Codespaces) | Docker-in-Docker (`ubuntu-latest`) | ChatGPT `SecBox Dot`, GitHub Mobile, Codespaces, `ntfy` | Free tier (no credit card) |
| **Local PC (WSL2)** | Windows PC + Ubuntu 24.04 WSL2 | Docker Desktop / Linux Docker | Tailscale or Cloudflare Tunnel | Free (no credit card) |
| **OCI Always Free** | Oracle Cloud `VM.Standard.A1.Flex` | Hardened ARM64 Docker + Modal burst | Tailscale (`t3 pair --tailscale`) | Always-Free tier (card check) |
| **Home Linux / Bare Metal** | x86_64 Ubuntu 24.04 with `/dev/kvm` | Native Incus KVM VMs + Docker | Tailscale (`t3 pair --tailscale`) | Free |

---

## 8. Repository File Reference

* `bootstrap/install-vps.sh`: Hardens Ubuntu 24.04 (`ufw`, `fail2ban`), installs Tailscale, Docker, Node.js 22, T3 Code, Gemini CLI, and Incus (when `/dev/kvm` is present).
* `bootstrap/enable-services.sh`: Installs `systemd` units (`t3code.service`, `agy-remote.service`, `cyber-overnight.service`, `cyber-overnight.timer`).
* `bootstrap/setup-all.sh`: Single-command interactive orchestrator for fresh Ubuntu servers.
* `docker/Dockerfile.cyber-toolbox`: Multi-arch (`arm64` + `amd64`) non-root security toolbox image.
* `docker/docker-compose.yml`: Localhost-bound `ntfy` server and `cyber-toolbox` build profile.
* `sandboxes/sandbox_ctl.py`: Unified sandbox controller (`docker`, `incus_vm`, `incus_container`, `modal`).
* `sandboxes/modal_burst.py`: Serverless x86_64 and T4 GPU burst runner for Modal.
* `runner/overnight_runner.py`: Scope-checked pinned target audit runner with GitHub Issue queue (`--from-issues`), worktrees, and `ntfy` alerts.
* `runner/cyber_range.py`: Dedicated 6-agent Purple-Team Cyber Range drill runner emitting `scorecard.md`, `scorecard.json`, and SARIF 2.1.0.
* `runner/sarif_export.py`: Generates SARIF 2.1.0 JSON reports.
* `docs/chatgpt-dot-openapi.yaml`: OpenAPI 3.1.0 schema for ChatGPT Custom GPT (`SecBox Dot`, `triggerCyberAudit`, and `triggerCyberRange`).
* `.github/workflows/cyber-audit.yml`: Nightly and phone-dispatchable pinned target repository audit workflow (`target_repo`, `target_ref`, `target_paths`).
* `.github/workflows/cyber-range.yml`: Isolated 6-agent Cyber Range training drill workflow (`02:00 UTC` nightly + on-demand).
* `.devcontainer/devcontainer.json`: GitHub Codespaces definition with Docker-in-Docker and Tailscale.
