<p align="center">
  <img src="docs/assets/logo.png" alt="AegisOps Icon" width="110" />
</p>

<h1 align="center">AegisOps</h1>

<p align="center">
  <strong>Autonomous Cloud, Container &amp; AI Security Agent Operations — Sandbox-Isolated and Controllable From Your Phone</strong>
</p>

<p align="center">
  <a href="docs/TECHNICAL_DOCUMENTATION.md">Technical Documentation</a> &bull;
  <a href="docs/RESULTS.md">Benchmark &amp; Verification Results</a> &bull;
  <a href="agents/AGENTS.md">Agent Personas</a> &bull;
  <a href="docs/chatgpt-dot-openapi.yaml">ChatGPT Dot Schema</a> &bull;
  <a href="LICENSE">MIT License</a>
</p>

---

## Overview

**AegisOps** (`ritvikindupuri/aegis-ops`) is an open-source, autonomous cybersecurity operations and remediation platform built to run **while you sleep** — both as a personal 24/7 cyber lab and as a company-ready DevSecOps automation pipeline.

Instead of dumping raw scanner noise, AegisOps pairs frontier Google AI agents (**Gemini CLI** via free Google AI Studio API keys and **Google Antigravity**) with isolated execution sandboxes (**Docker**, **Incus KVM MicroVMs**, and **Modal** on-demand burst compute), strict target-scope gating, isolated Git worktree remediation, **SARIF 2.1.0** reporting, draft pull requests, and instant mobile control — deployable across **GitHub Actions + Codespaces**, **WSL2 / local Linux**, or **Oracle Cloud Always Free**.

> Looking for deep architectural internals or verification outputs? Read the [Technical Documentation](docs/TECHNICAL_DOCUMENTATION.md) and the [Verification & Benchmark Results](docs/RESULTS.md).

---

## Key Features

* **Six Specialist Cyber Personas (`agents/AGENTS.md`):**
  * **Cloud Security (`cloud-sec`):** Audits Terraform/IaC and IAM policies for least-privilege violations and public exposure.
  * **Container Security (`container-sec`):** Audits Dockerfiles and Kubernetes manifests for privileged containers, root users, and host socket mounts.
  * **AI / Agentic Security (`ai-sec`):** Audits MCP servers and LLM tool wrappers for command injection, path traversal, secret exposure, and indirect prompt injection.
  * **Red Team (`red-team`):** Performs authorized attack-surface discovery and minimal PoC validation.
  * **Blue Team (`blue-team`):** Generates high-signal Falco, Sigma, and YARA detection rules and incident containment policies.
  * **Purple Team (`purple-team`):** Runs safe atomic simulations inside offline sandboxes to verify detection telemetry.
* **Three-Tier Sandbox Isolation (`sandboxes/sandbox_ctl.py`):**
  * Executes all tools inside non-root, capability-dropped (`--cap-drop=ALL`), resource-capped containers or KVM MicroVMs with zero host Docker socket exposure and optional `--network none` offline mode.
* **Strict Target Allowlist Gate (`agents/scope.yaml`):**
  * Blocks any task targeting an IP, CIDR, domain pattern, or repository not explicitly listed in `scope.yaml` before any agent executes, sending a high-priority mobile alert.
* **Overnight Autonomous Loop (`runner/overnight_runner.py`):**
  * Checks out isolated Git worktree branches (`agent/<task-id>`), dispatches headless agent audits, commits verified fixes, opens draft GitHub PRs (`--auto-pr`), and exports **SARIF 2.1.0** reports (`reports/latest.sarif`).
* **Multiple Phone Control Channels:**
  * Operate everything from your phone via **ChatGPT (`CyberOps Dot`)**, **GitHub Mobile**, **GitHub Codespaces**, **T3 Code** over **Tailscale**, **Antigravity Remote Control**, or **Cloudflare Tunnel**, with instant push alerts via **ntfy**.
* **Built-In Vulnerable Benchmark Lab (`labs/vulnerable-stack/`):**
  * Pre-loaded with intentionally flawed Cloud, Container, and AI/MCP targets to benchmark scanner coverage and agent remediation quality safely. See [Benchmark Results](docs/RESULTS.md).

---

## System Architecture

<p align="center">
  <img src="docs/assets/architecture.png" alt="AegisOps — Autonomous Security Operations Architecture" width="100%" />
</p>

### Step-by-Step Architecture Flow

1. **Operator & Remote Access:** Operators interact from a phone or browser through **ChatGPT (`CyberOps Dot`)**, **GitHub Actions / Mobile**, **Tailscale Mesh VPN**, or **Cloudflare Zero-Trust**.
2. **Target Ingestion:** Authorized repositories, cloud IaC manifests, and the built-in **Benchmark Lab** enter the policy and task store.
3. **Control Plane Routing:** Incoming triggers flow into **T3 Code** and the **Autonomous Runner**, initializing isolated Git worktrees per task.
4. **Scope Gate Verification:** Every target IP, CIDR, domain, or repo path is validated against `agents/scope.yaml` before any scan or agent execution is allowed.
5. **Agent & Persona Dispatch:** The orchestrator dispatches **Gemini CLI** or **Antigravity** paired with the right specialist persona (`cloud-sec`, `container-sec`, `ai-sec`, `red-team`, `blue-team`, `purple-team`).
6. **Isolated Execution & Burst:** Security tools execute inside hardened **Docker** containers, **KVM MicroVMs** (Incus/Boat), or zero-idle **Modal** GPU burst compute.
7. **SARIF, Reports & Draft PRs:** Verified findings and remediations export to **SARIF 2.1.0**, Markdown audit summaries, and isolated **Draft Fix Pull Requests**.
8. **Mobile Notification Loop:** **ntfy** and GitHub push completion reports and any blocked-scope warnings directly back to the operator's phone.

For full isolation guarantees, filesystem layout, and protocol details, see [docs/TECHNICAL_DOCUMENTATION.md](docs/TECHNICAL_DOCUMENTATION.md).

---

## Tech Stack

| Layer | Technologies & Components |
| :--- | :--- |
| **Control Plane & Agents** | T3 Code (`pingdotgg/t3code`), Google Gemini CLI (`@google/gemini-cli`, `gemini-4-hydrogen`), Google Antigravity CLI (`agy`) |
| **Sandboxing & Virtualization** | Docker (non-root, `--cap-drop=ALL`), Incus (KVM MicroVMs & system containers), Boat / E2B compatible pattern, Modal (on-demand T4 GPU / x86_64 burst) |
| **Cloud & CI/CD** | GitHub Actions, GitHub Codespaces (`.devcontainer`), Oracle Cloud Always Free (`VM.Standard.A1.Flex`), Ubuntu 24.04 / WSL2 |
| **Zero-Trust Access & Chat** | ChatGPT Custom GPT (`CyberOps Dot`), Tailscale (`tailscale serve` + MagicDNS), Cloudflare Tunnel, UFW + Fail2ban, `ntfy` |
| **Security & Auditing Toolkit** | Trivy, Checkov, Semgrep, Bandit, Gitleaks, Nuclei, httpx, Subfinder, ffuf, Nmap, YARA, Radare2, Scapy |
| **Reporting & Standards** | SARIF 2.1.0, Git Worktrees, GitHub Draft Pull Requests (`gh`), Markdown Audit Summaries |

---

## Setup Instructions

Choose the deployment path that fits your workflow (all options work on free tiers with **\$0** infrastructure cost):

### Option A — Free Cloud (GitHub Actions + Codespaces, No Credit Card)

1. **Fork or clone the repository:**
   ```bash
   git clone https://github.com/ritvikindupuri/aegis-ops.git
   cd aegis-ops
   ```
2. **Push to your GitHub account** (skip if forked directly in the GitHub UI):
   ```bash
   git remote set-url origin https://github.com/<YOUR_USERNAME>/aegis-ops.git
   git push -u origin main
   ```
3. **Generate a free Gemini API Key (Google AI Studio — no credit card required):**
   * Visit **[aistudio.google.com/apikey](https://aistudio.google.com/apikey)** and sign in with your Google account.
   * Click **Create API key** (creates a free-tier project key for `gemini-4-hydrogen` / `gemini-3.8-flash` at zero cost) and copy the `AIza...` key.
4. **Add GitHub Repository Secrets** (for live AI auto-PRs and phone alerts):
   * Go to **Settings** → **Secrets and variables** → **Actions** → **New repository secret**:
     * `GEMINI_API_KEY`: Paste your Google AI Studio `AIza...` key (runs `gemini-4-hydrogen` by default; optionally set a repository variable `GEMINI_MODEL` to override, e.g. `gemini-3.8-flash`).
     * `NTFY_TOPIC`: Any unique private topic name (e.g., `aegis-alerts-9482`) for phone push notifications.
5. **Done!** `.github/workflows/cyber-audit.yml` runs nightly at `01:30 UTC` and can be triggered manually anytime.

---

### Option B — Always-Free Cloud VPS (Oracle Cloud) or Local Linux / WSL2

1. **Provision Ubuntu 24.04** (Oracle Cloud Always Free `VM.Standard.A1.Flex`, a spare Linux PC, or Ubuntu 24.04 on Windows WSL2).
2. **Clone into `/opt/aegis-ops` and run the one-shot installer:**
   ```bash
   sudo git clone https://github.com/ritvikindupuri/aegis-ops.git /opt/aegis-ops
   cd /opt/aegis-ops
   sudo bash bootstrap/setup-all.sh
   ```
   *(Installs Tailscale, Docker, Node.js 22, T3 Code, Gemini CLI, configures `ufw`, initializes `.env`, `agents/scope.yaml`, and `tasks/backlog.yaml`, builds `cyber-toolbox:latest`, starts `ntfy`, enables `systemd` services, and generates your Tailscale QR pairing link.)*
3. **Configure Gemini CLI & Antigravity (one time):**
   ```bash
   export GEMINI_API_KEY="AIza..."   # Or add to .env from https://aistudio.google.com/apikey
   agy
   ```
4. **Verify your local setup:**
   ```bash
   python3 sandboxes/sandbox_ctl.py capabilities
   python3 runner/overnight_runner.py --dry-run --worktree
   ```

*(Optional)* Enable on-demand GPU / x86_64 burst via Modal:
```bash
modal token new
python3 sandboxes/sandbox_ctl.py run-once --backend modal --gpu T4 --cmd "nvidia-smi"
```

---

### Option C — Talk to AegisOps From Your Phone via ChatGPT (`CyberOps Dot`)

Control `aegis-ops` directly from the **ChatGPT mobile app** without any VPN using a bot named **`CyberOps Dot`**.

#### Step 1: Create `CyberOps Dot`
* **Recommended Bot Name:** `CyberOps Dot`
* **Method 1 — Full Workflow Trigger + Status + PR Control (Custom GPT Actions, Recommended):**
  1. On GitHub, open **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
  2. Scope it **only** to `aegis-ops` with permissions: **Actions (`Read and write`)**, **Issues (`Read and write`)**, **Pull requests (`Read-only`)**, and **Contents (`Read-only`)**. Copy the token.
  3. In ChatGPT (web), go to **Explore GPTs → + Create** and set **Name** to **`CyberOps Dot`**.
  4. Click **Configure → Create new action**, paste the OpenAPI schema from [`docs/chatgpt-dot-openapi.yaml`](docs/chatgpt-dot-openapi.yaml), and set **Authentication** to **API Key → Bearer** with your GitHub token.
  5. Save with visibility **Only me**.
* **Method 2 — Read-Only Repo Chat (Zero Token Setup):**
  1. In ChatGPT, go to **Settings → Connected Apps → GitHub → Connect** and grant access to `aegis-ops`.
  2. Create a chat or Project named **`CyberOps Dot`**.

#### Step 2: Send This Exact First Text to `Dot`
Open **`CyberOps Dot`** on your phone and paste this first message:

```text
You are CyberOps Dot, my remote operations interface for the GitHub repository `ritvikindupuri/aegis-ops` (default branch: `main`, main workflow: `cyber-audit.yml`).

Follow these rules on every request:
1. Specialists available: `cloud-sec` (Terraform/IAM), `container-sec` (Docker/K8s), `ai-sec` (MCP/LLM safety), `red-team` (authorized recon), `blue-team` (Falco/Sigma/YARA detections), and `purple-team` (simulation + detection validation).
2. Security guardrail: Never suggest or dispatch scans against unauthorized external targets; everything must comply with `agents/scope.yaml`.
3. When I ask you to run an audit or task, map my request to the closest specialist `role` and a clear `task_prompt`, then call `triggerCyberAudit` on `cyber-audit.yml` (`ref: "main"`).
4. When I ask for status, call `listAuditRuns` and summarize run state, duration, and conclusions concisely.
5. When I ask what fixes are ready, call `listAgentPullRequests` and summarize open PR titles, branches, and risk level so I can review or merge from my phone.
6. When I brainstorm an overnight task for later, call `createCyberTaskIssue` to log it cleanly in GitHub Issues.

Reply with "CyberOps Dot online" and list the quick commands I can send you.
```

---

## Complete Usage Guide (Every Way to Use AegisOps)

### 1. Nightly & On-Demand Cloud Audits (GitHub Actions Web & Mobile)
1. Open `https://github.com/<YOUR_USERNAME>/aegis-ops` in a browser or the **GitHub Mobile** app.
2. Tap/click the **Actions** tab → **Nightly Cyber Agent Audit**.
3. Click **Run workflow** (leave branch set to `main`):
   * Leave `dry_run` unchecked to run the full sandbox baseline (`checkov`, `trivy`, `bandit`) + Gemini agent fixes (when `GEMINI_API_KEY` is set).
   * Optionally set `role` (e.g., `container-sec`) and `task_prompt` for an ad-hoc targeted scan.
4. Click the green **Run workflow** button, refresh after ~5 seconds, and open the run to watch live logs.
5. Scroll to **Artifacts** → download **`cyber-audit-reports`** (contains Markdown reports, baseline outputs, and `latest.sarif`).
6. Open the **Security** tab → **Code scanning** to browse imported `latest.sarif` alerts, and open **Pull requests** to review/merge draft fix PRs.

---

### 2. Conversational Phone Control (`CyberOps Dot` in ChatGPT App)
Open **`CyberOps Dot`** in ChatGPT on iOS/Android and text or voice-dictate any of these:
* *"Run a `container-sec` audit on `labs/vulnerable-stack/container` and open a draft fix PR."* → Dispatches `triggerCyberAudit`.
* *"Check the last 3 audit runs — did anything fail?"* → Calls `listAuditRuns` and summarizes results.
* *"What security fix PRs are waiting for my review?"* → Calls `listAgentPullRequests` and summarizes diffs.
* *"Queue an `ai-sec` review of `mock_mcp_server.py` for tonight."* → Logs a structured task via `createCyberTaskIssue`.

---

### 3. Interactive Cloud Sessions From Your Phone (GitHub Codespaces)
1. Open `https://github.com/<YOUR_USERNAME>/aegis-ops` on your phone/laptop browser.
2. Tap **`<> Code`** → **Codespaces** → **Create codespace on main**.
3. Wait for `.devcontainer/devcontainer.json` to finish provisioning Docker-in-Docker, Node.js, Python, Tailscale, T3 Code, and Gemini CLI.
4. In the Codespace terminal, launch T3 Code over Tailscale:
   ```bash
   docker build -t cyber-toolbox:latest -f docker/Dockerfile.cyber-toolbox docker
   sudo tailscale up
   t3 up --lan && t3 pair --tailscale
   ```
5. Scan or tap the pairing link to steer agents from your phone.

---

### 4. Unified Multi-Agent Control Plane (T3 Code + Tailscale Mesh on VPS / WSL2)
1. Install the **Tailscale** app on your phone and log into your tailnet.
2. On your host, run `t3 pair --tailscale` (or let `t3code.service` run permanently via `systemd`).
3. Open `https://<hostname>.<tailnet>.ts.net` on your phone browser or scan the `t3code://pair` QR code in the T3 Code app.
4. From T3 Code you can:
   * Run **Gemini CLI** and **Antigravity (`agy`)** side-by-side in separate Git worktrees.
   * Monitor live terminal output, review code diffs, and approve/abort steps remotely.

---

### 5. Remote & Headless Antigravity Control (`agy`)
* **Browser Remote Control (No Tailscale Required):**
  ```bash
  agy remote-control start --name aegis-ops
  ```
  Then open `antigravity.google.com` on your phone or laptop browser to steer the active host session.
* **Headless Single-Prompt & Streaming Scripting:**
  ```bash
  agy -p "Audit labs/vulnerable-stack/terraform/main.tf and output least-privilege fixes." --output-format text
  agy -p "Summarize findings in reports/latest.sarif." --output-format stream-json
  ```

---

### 6. Headless Gemini CLI (`gemini --headless -p`)
Run standalone non-interactive audits directly using your free Google AI Studio key (`gemini-4-hydrogen`):
```bash
GEMINI_API_KEY="AIza..." gemini --headless -p "Read agents/AGENTS.md, inspect labs/vulnerable-stack/ai-mcp/mock_mcp_server.py, and write a patch removing command injection and hardcoded secrets." --model gemini-4-hydrogen
```

---

### 7. VPN-Less Zero-Trust Web Access (Cloudflare Tunnel Alternative)
If you host on a home PC / WSL2 / VPS and prefer **no VPN client** on your phone:
```bash
cloudflared tunnel --url http://127.0.0.1:8090
```
For permanent access, bind T3 Code or `ntfy` to a named **Cloudflare Tunnel** protected by **Cloudflare Zero Trust Access** (Google/GitHub OTP login, free for up to 50 users).

---

### 8. Autonomous Overnight Task Queue (`runner/overnight_runner.py`)
1. Define authorized boundaries in `agents/scope.yaml`:
   ```yaml
   authorized:
     cidrs: ["127.0.0.1/32", "10.0.0.0/8"]
     domains: ["localhost", "*.internal.lab"]
     repos: ["/opt/aegis-ops"]
   ```
2. Queue tasks in `tasks/backlog.yaml` (`role`, `agent`, `target`, `prompt`).
3. Run with any combination of flags:
   ```bash
   # Dry-run scope validation + SARIF test without invoking LLMs
   python3 runner/overnight_runner.py --dry-run --worktree

   # Execute up to 3 tasks in isolated git worktrees using Gemini CLI and open draft PRs
   python3 runner/overnight_runner.py --agent gemini --worktree --auto-pr --max-tasks 3

   # Execute using Antigravity CLI
   python3 runner/overnight_runner.py --agent agy --worktree
   ```
4. Inspect generated reports in `reports/<task-id>.md`, `reports/summary-<timestamp>.md`, and `reports/latest.sarif`.

---

### 9. Direct Sandbox Controller (`sandboxes/sandbox_ctl.py` — All Backends)
* **Discover host capabilities & list running sandboxes:**
  ```bash
  python3 sandboxes/sandbox_ctl.py capabilities
  python3 sandboxes/sandbox_ctl.py list
  ```
* **One-off hardened Docker run (non-root, `--cap-drop=ALL`, isolated network):**
  ```bash
  python3 sandboxes/sandbox_ctl.py run-once --backend docker --workspace "$PWD" \
    --cmd "trivy config /workspace/labs/vulnerable-stack/container"
  ```
* **Offline zero-egress sandbox (for untrusted samples, malware, or prompt-injection tests):**
  ```bash
  python3 sandboxes/sandbox_ctl.py run-once --backend docker --network none --workspace "$PWD" \
    --cmd "yara -r rules.yar /workspace/sample && bandit -r /workspace/labs/vulnerable-stack/ai-mcp"
  ```
* **Persistent multi-command sandbox lifecycle:**
  ```bash
  python3 sandboxes/sandbox_ctl.py create --backend docker --name sbx-audit --workspace "$PWD"
  python3 sandboxes/sandbox_ctl.py exec --backend docker --name sbx-audit --cmd "checkov -d /workspace/labs/vulnerable-stack/terraform"
  python3 sandboxes/sandbox_ctl.py destroy --backend docker --name sbx-audit
  ```
* **Hardware-isolated KVM MicroVMs & system containers (on hosts with `/dev/kvm`):**
  ```bash
  python3 sandboxes/sandbox_ctl.py create --backend incus_vm --name sbx-vm
  python3 sandboxes/sandbox_ctl.py exec --backend incus_vm --name sbx-vm --cmd "uname -a"
  python3 sandboxes/sandbox_ctl.py destroy --backend incus_vm --name sbx-vm
  ```
* **On-demand cloud x86_64 & NVIDIA T4 GPU burst (Modal):**
  ```bash
  python3 sandboxes/sandbox_ctl.py run-once --backend modal --cmd "uname -m && nmap --version"
  python3 sandboxes/sandbox_ctl.py run-once --backend modal --gpu T4 --cmd "nvidia-smi && hashcat --version"
  # Or invoke directly:
  modal run sandboxes/modal_burst.py --gpu T4 --cmd "nvidia-smi"
  ```

---

### 10. Running Specialist Cyber Workflows (All 6 Personas + Benchmark Lab)
Run individual specialists directly against `labs/vulnerable-stack/` or your own authorized targets:
* **Cloud Security (`cloud-sec`):**
  ```bash
  python3 sandboxes/sandbox_ctl.py run-once --backend docker --network none --workspace "$PWD" \
    --cmd "checkov -d /workspace/labs/vulnerable-stack/terraform --compact"
  ```
* **Container Security (`container-sec`):**
  ```bash
  python3 sandboxes/sandbox_ctl.py run-once --backend docker --network none --workspace "$PWD" \
    --cmd "trivy config /workspace/labs/vulnerable-stack/container"
  ```
* **AI / MCP Security (`ai-sec`):**
  ```bash
  python3 sandboxes/sandbox_ctl.py run-once --backend docker --network none --workspace "$PWD" \
    --cmd "bandit -r /workspace/labs/vulnerable-stack/ai-mcp && semgrep --config auto /workspace/labs/vulnerable-stack/ai-mcp"
  ```
* **Red Team (`red-team` — authorized internal/lab targets only):**
  ```bash
  python3 sandboxes/sandbox_ctl.py run-once --backend docker --workspace "$PWD" \
    --cmd "subfinder -d internal.lab -silent | httpx -silent | nuclei -severity high,critical"
  ```
* **Blue Team (`blue-team` — binary/malware & detection rules):**
  ```bash
  python3 sandboxes/sandbox_ctl.py run-once --backend docker --network none --workspace "$PWD" \
    --cmd "yara --version && r2 -v"
  ```
* **Purple Team (`purple-team` — verify isolation & detection controls):**
  ```bash
  python3 sandboxes/sandbox_ctl.py run-once --backend docker --network none \
    --cmd "id && capsh --print"
  ```

---

### 11. Mobile Push Alerts (`ntfy`)
1. Install the **ntfy** app on iOS or Android.
2. Tap **`+`** to subscribe:
   * **GitHub Cloud mode:** Server `https://ntfy.sh`, topic matching your `NTFY_TOPIC` repo secret.
   * **Private Tailscale mode:** Server `http://<tailscale-ip>:8090`, topic `cyber-agents`.
3. Receive instant push notifications when overnight runs finish or when `scope.yaml` blocks an unauthorized target.

---

### 12. Company & Team DevSecOps Integration
1. Point `agents/scope.yaml` (`repos:`) at your organization's repositories.
2. Copy `.github/workflows/cyber-audit.yml` into your CI pipeline to upload `reports/latest.sarif` directly to **GitHub Code Scanning** (or ingest the JSON into your SIEM).
3. Enable `--worktree --auto-pr` so engineering teams receive verified, least-privilege **Dockerfile**, **Kubernetes**, **Terraform**, and **MCP server** remediation PRs every morning instead of raw vulnerability spreadsheets.

---

## Documentation & Results

* **[Technical Documentation](docs/TECHNICAL_DOCUMENTATION.md):** Deep dive into the 3-tier sandbox security model, scope gatekeeping, worktree/SARIF internals, and topology trade-offs.
* **[Verification & Benchmark Results](docs/RESULTS.md):** Verified local validation checks, benchmark lab targets (`labs/vulnerable-stack/`), and cloud CI run history.
* **[ChatGPT Dot OpenAPI Schema](docs/chatgpt-dot-openapi.yaml):** Ready-to-paste OpenAPI 3.1.0 specification for phone control via ChatGPT Custom GPT Actions.

---

## License

Released under the [MIT License](LICENSE). Contributions, new cyber personas, and sandbox adapters are welcome.
