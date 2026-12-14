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
  - id: container-sec-k8s-audit
    role: container-sec          # cloud-sec | container-sec | ai-sec | red-team | blue-team | purple-team
    agent: gemini                # gemini | agy
    status: pending              # pending | done | failed | blocked | timeout
    target: "/opt/secbox"
    prompt: >
      Audit labs/vulnerable-stack/container/Dockerfile and k8s-deployment.yaml
      using sandbox_ctl.py and write hardened non-root replacement manifests.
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

## 5. Benchmark Lab Specification (`labs/vulnerable-stack/`)

The repository includes an offline benchmark stack with intentionally planted vulnerabilities across the three core focus domains:

| Domain | Target Files | Deliberate Security Flaws | Primary Scanner |
| :--- | :--- | :--- | :--- |
| **Cloud Security** | `labs/vulnerable-stack/terraform/main.tf` | Public S3 ACL (`public-read`), wildcard IAM policy (`Action: "*"`, `Resource: "*"`), world-open SSH (`0.0.0.0/0` port `22`) | `checkov` |
| **Container Security** | `labs/vulnerable-stack/container/Dockerfile`, `k8s-deployment.yaml` | Unpinned `python:latest` base, root container (`runAsUser: 0`), `privileged: true`, `hostNetwork: true`, `/var/run/docker.sock` mount | `trivy config` |
| **AI & MCP Security** | `labs/vulnerable-stack/ai-mcp/mock_mcp_server.py` | OS command injection (`shell=True`), uncanonicalized path traversal, hardcoded secret, unsanitized indirect prompt injection pass-through | `bandit`, `semgrep` |

---

## 6. Cloud CI/CD & `SecBox Dot` Integration

* **Workflow File:** `.github/workflows/cyber-audit.yml`
  * **Triggers:** Nightly `cron` (`30 1 * * *`) and `workflow_dispatch` (`dry_run`, `role`, `task_prompt`).
  * **Secrets & Variables:**
    * `GEMINI_API_KEY` (Secret): Enables `@google/gemini-cli` autonomous remediation and draft PR creation.
    * `GEMINI_MODEL` (Variable, optional): Overrides default `gemini-4-hydrogen`.
    * `NTFY_TOPIC` (Secret, optional) & `NTFY_URL` (Variable, defaults to `https://ntfy.sh`).
  * **Ad-Hoc Phone Dispatch:** When `SecBox Dot` calls `triggerCyberAudit` (via `docs/chatgpt-dot-openapi.yaml`), `workflow_dispatch` writes an ad-hoc `tasks/backlog.yaml` entry with the requested `role` and `task_prompt` before running `overnight_runner.py`.
  * **Outputs:** Uploads `reports/` as the `cyber-audit-reports` artifact and submits `reports/latest.sarif` to `github/codeql-action/upload-sarif@v3`.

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
* `runner/overnight_runner.py`: Scope-checked task runner with worktrees, draft PRs, and `ntfy` alerts.
* `runner/sarif_export.py`: Generates SARIF 2.1.0 JSON reports.
* `docs/chatgpt-dot-openapi.yaml`: OpenAPI 3.1.0 schema for ChatGPT Custom GPT (`SecBox Dot`).
* `.github/workflows/cyber-audit.yml`: Nightly scheduled and phone-dispatchable cloud workflow.
* `.devcontainer/devcontainer.json`: GitHub Codespaces definition with Docker-in-Docker and Tailscale.
