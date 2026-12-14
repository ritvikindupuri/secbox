<p align="center">
  <img src="docs/assets/logo.png" alt="Cyber Agent Infra Icon" width="110" />
</p>

<h1 align="center">Cyber Agent Infra</h1>

<p align="center">
  <strong>Autonomous Cloud, Container &amp; AI Security Agent Infrastructure — \$0/mo Ready, Sandbox-Isolated, and Controllable From Your Phone</strong>
</p>

<p align="center">
  <a href="docs/TECHNICAL_DOCUMENTATION.md">Technical Documentation</a> &bull;
  <a href="docs/RESULTS.md">Benchmark &amp; Verification Results</a> &bull;
  <a href="agents/AGENTS.md">Agent Personas</a> &bull;
  <a href="LICENSE">MIT License</a>
</p>

---

## Overview

**Cyber Agent Infra** is an open-source, autonomous cybersecurity operations and remediation platform built to run **while you sleep** — both as a personal 24/7 security lab and as a company-ready DevSecOps automation pipeline.

Instead of dumping raw scanner noise, Cyber Agent Infra pairs frontier coding and security agents (**Claude Code** and **Google Antigravity**) with isolated execution sandboxes (**Docker**, **Incus KVM MicroVMs**, and **Modal** on-demand burst compute), strict target-scope gating, isolated Git worktree remediation, **SARIF 2.1.0** reporting, draft pull requests, and instant mobile notifications — all deployable at **\$0/month** across **GitHub Actions + Codespaces**, **WSL2 / local Linux**, or **Oracle Cloud Always Free**.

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
  * Blocks any task targeting an IP, CIDR, domain, or repository not explicitly listed in `scope.yaml` before any agent executes, sending a high-priority mobile alert.
* **Overnight Autonomous Loop (`runner/overnight_runner.py`):**
  * Checks out isolated Git worktree branches (`agent/<task-id>`), dispatches headless agent audits, commits verified fixes, opens draft GitHub PRs (`--auto-pr`), and exports **SARIF 2.1.0** reports (`reports/latest.sarif`).
* **Zero-Exposure Phone Access & Alerts:**
  * Control live sessions from your phone via **GitHub Mobile**, **GitHub Codespaces**, **T3 Code** over **Tailscale**, or **Cloudflare Tunnel**, with instant push summaries via **ntfy**.
* **Built-In Vulnerable Benchmark Lab (`labs/vulnerable-stack/`):**
  * Pre-loaded with intentionally flawed Cloud, Container, and AI/MCP targets to benchmark scanner coverage and agent remediation quality safely. See [Benchmark Results](docs/RESULTS.md).

---

## System Architecture

<p align="center">
  <img src="docs/assets/architecture.png" alt="Cyber Agent Infra — Autonomous Security Operations Architecture" width="100%" />
</p>

### Step-by-Step Architecture Flow

1. **Operator & Automated Triggers:** You trigger an audit or review diffs from your phone/laptop (or let **GitHub Actions** / a nightly timer fire automatically at `01:30 UTC`).
2. **Zero-Trust Access Layer:** When connecting to a private host or Codespace, **Tailscale Mesh** (or an optional **Cloudflare Tunnel**) routes encrypted HTTPS traffic straight to the control plane without exposing public ports.
3. **Control Plane, Scope Gate & Agent Dispatch:** **T3 Code** manages agent workspaces and Git worktrees, the **Scope Gate** verifies the target against `scope.yaml`, and **Claude Code** / **Antigravity** select the matching cyber persona (`cloud-sec`, `container-sec`, `ai-sec`, `red-team`, `blue-team`, `purple-team`) and dispatch tool calls to **Isolated Execution Sandboxes** (hardened **Docker Cyber Toolbox**, **KVM MicroVMs** via Incus/Boat/E2B, or the **Benchmark Lab**).
4. **Zero-Idle Burst Compute (Optional):** Heavy workloads or GPU-accelerated tasks burst on demand to **Modal** (free starter credits) from the **OCI Always Free / WSL2 Host**, incurring zero idle cost.
5. **Artifacts, PRs & SARIF Export:** Results flow out of the sandboxes into structured Markdown reports, **SARIF 2.1.0** findings (ingested by GitHub Security), isolated **Draft Fix PRs**, and **ntfy** notifications.
6. **Mobile Notification Loop:** **ntfy** pushes completion summaries and any scope-blocked warnings straight to your phone so you wake up ready to review and merge fixes.

For full isolation guarantees, filesystem layout, and protocol details, see [docs/TECHNICAL_DOCUMENTATION.md](docs/TECHNICAL_DOCUMENTATION.md).

---

## Tech Stack

| Layer | Technologies & Components |
| :--- | :--- |
| **Control Plane & Agents** | T3 Code (`pingdotgg/t3code`), Claude Code (`@anthropic-ai/claude-code`), Google Antigravity CLI (`agy`) |
| **Sandboxing & Virtualization** | Docker (non-root, `--cap-drop=ALL`), Incus (KVM MicroVMs & system containers), Boat / E2B compatible pattern, Modal (on-demand T4 GPU / x86_64 burst) |
| **Cloud & CI/CD** | GitHub Actions, GitHub Codespaces (`.devcontainer`), Oracle Cloud Always Free (`VM.Standard.A1.Flex`), Ubuntu 24.04 / WSL2 |
| **Zero-Trust Networking & Alerts** | Tailscale (`tailscale serve` + MagicDNS), Cloudflare Tunnel (optional), UFW + Fail2ban, self-hosted / public `ntfy` |
| **Security & Auditing Toolkit** | Trivy, Checkov, Semgrep, Bandit, Gitleaks, Nuclei, httpx, Subfinder, ffuf, Nmap, YARA, Radare2, Scapy |
| **Reporting & Standards** | SARIF 2.1.0, Git Worktrees, GitHub Draft Pull Requests (`gh`), Markdown Audit Summaries |

---

## Setup Instructions

Choose the **\$0** deployment path that fits your setup:

### Option A — 100% Free Cloud (GitHub Actions + Codespaces, No Credit Card)

1. **Fork or clone the repository:**
   ```bash
   git clone https://github.com/ritvikindupuri/cyber-agent-infra.git
   cd cyber-agent-infra
   ```
2. **Push to your GitHub account** (if forked via GitHub UI, skip this step):
   ```bash
   git remote set-url origin https://github.com/<YOUR_USERNAME>/cyber-agent-infra.git
   git push -u origin main
   ```
3. **Configure optional GitHub Secrets** (to enable live AI auto-PRs and phone alerts):
   * Open your repo → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**:
     * `ANTHROPIC_API_KEY`: Your Anthropic API key (enables autonomous Claude Code fix PRs).
     * `NTFY_TOPIC`: Any unique private topic name (e.g., `my-cyber-alerts-9482`) for phone push notifications.
4. **Done!** The nightly workflow (`.github/workflows/cyber-audit.yml`) runs automatically every night at `01:30 UTC` and can be triggered manually anytime.

---

### Option B — Always-Free Cloud VPS (Oracle Cloud) or Local Linux / WSL2

1. **Provision Ubuntu 24.04** (Oracle Cloud Always Free `VM.Standard.A1.Flex`, a spare Linux PC, or Ubuntu 24.04 on Windows WSL2).
2. **Clone into `/opt/cyber-agent-infra` and run the one-shot installer:**
   ```bash
   sudo git clone https://github.com/ritvikindupuri/cyber-agent-infra.git /opt/cyber-agent-infra
   cd /opt/cyber-agent-infra
   sudo bash bootstrap/setup-all.sh
   ```
   *(This installs Tailscale, Docker, Node.js 22, T3 Code, Claude Code, configures `ufw`, copies `.env.example` → `.env`, `agents/scope.example.yaml` → `agents/scope.yaml`, `tasks/backlog.example.yaml` → `tasks/backlog.yaml`, builds `cyber-toolbox:latest`, starts `ntfy`, enables `systemd` services, and generates your Tailscale QR pairing link.)*
3. **Authenticate Antigravity / Claude Code (one time):**
   ```bash
   claude
   agy
   ```
4. **Verify your installation locally:**
   ```bash
   python3 sandboxes/sandbox_ctl.py capabilities
   python3 runner/overnight_runner.py --dry-run --worktree
   ```

*(Optional)* To enable `$0`-idle GPU / x86_64 burst via Modal:
```bash
modal token new
python3 sandboxes/sandbox_ctl.py run-once --backend modal --gpu T4 --cmd "nvidia-smi"
```

---

### Option C — Talk to Your Infra From Your Phone via ChatGPT (`CyberOps Dot`)

You can control `cyber-agent-infra` directly from the **ChatGPT mobile app** without Tailscale by setting up a ChatGPT bot named **`CyberOps Dot`** (either as a Custom GPT with GitHub Actions control, or a regular ChatGPT thread/Project connected to GitHub).

#### Step 1: Create `CyberOps Dot`
* **Recommended Bot Name:** `CyberOps Dot`
* **Method 1 — Full Trigger + Status Control (Custom GPT Actions, Recommended):**
  1. On GitHub, go to **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
  2. Scope it **only** to your `cyber-agent-infra` repository with permissions: **Actions (`Read and write`)**, **Issues (`Read and write`)**, **Pull requests (`Read-only`)**, and **Contents (`Read-only`)**. Copy the token.
  3. In ChatGPT (web), go to **Explore GPTs → + Create** and set **Name** to **`CyberOps Dot`**.
  4. Click **Configure → Create new action**, paste the entire OpenAPI schema from [`docs/chatgpt-dot-openapi.yaml`](docs/chatgpt-dot-openapi.yaml), and set **Authentication** to **API Key → Bearer** with your GitHub token.
  5. Save with visibility **Only me**.
* **Method 2 — Read-Only Repo Chat (No Token Setup):**
  1. In ChatGPT mobile/web, go to **Settings → Connected Apps → GitHub → Connect** and grant access to `cyber-agent-infra`.
  2. Start a new chat or Project named **`CyberOps Dot`**.

#### Step 2: Send This Exact First Text to `Dot`
Open **`CyberOps Dot`** on your phone and send this first message so it knows how to talk to and operate your infrastructure:

```text
You are CyberOps Dot, my remote operations interface for the GitHub repository `ritvikindupuri/cyber-agent-infra` (default branch: `main`, main workflow: `cyber-audit.yml`).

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

## Usage Guide (Click-by-Click Walkthrough)

### 1. Triggering & Inspecting a Cloud Audit in GitHub Actions

1. Open `https://github.com/<YOUR_USERNAME>/cyber-agent-infra` in your desktop browser or the **GitHub Mobile** app.
2. Click the **Actions** tab in the top navigation bar.
3. In the left sidebar, click **Nightly Cyber Agent Audit**.
4. Click the **Run workflow** dropdown button on the right.
5. Leave **Use workflow from** set to `main`:
   * Leave **Validate scope and pipeline without invoking LLM agents** unchecked for a full scan (or check it for a fast dry-run).
6. Click the green **Run workflow** button.
7. Wait ~5 seconds and refresh the page, then click the newest **Nightly Cyber Agent Audit** run to watch live job steps (`Build hardened cyber-toolbox container`, `Run deterministic sandbox baseline`, `Run autonomous cyber agent runner`).
8. Once completed, scroll down to the **Artifacts** section at the bottom of the run summary and click **`cyber-audit-reports`** to download all Markdown reports, baseline tool outputs, and `latest.sarif`.
9. *(On public repos or GHAS-enabled repos)* Click the **Security** tab → **Code scanning** to inspect findings imported directly from `latest.sarif`.
10. If `ANTHROPIC_API_KEY` is configured and fixes were generated, click the **Pull requests** tab to review diffs and merge draft PRs from your phone.

---

### 2. Opening an Interactive Cloud Session From Your Phone (GitHub Codespaces)

1. Open your repository on GitHub in your mobile browser.
2. Tap the green **`<> Code`** button.
3. Switch to the **Codespaces** tab.
4. Tap **Create codespace on main**.
5. Wait for the devcontainer (`.devcontainer/devcontainer.json`) to finish building (it automatically installs Docker-in-Docker, Tailscale, T3 Code, and Claude Code).
6. In the integrated terminal inside Codespaces, run:
   ```bash
   docker build -t cyber-toolbox:latest -f docker/Dockerfile.cyber-toolbox docker
   sudo tailscale up
   t3 up --lan
   t3 pair --tailscale
   ```
7. Scan or tap the generated pairing link to steer agents from the T3 Code interface.

---

### 3. Pairing & Using T3 Code Over Tailscale (VPS / WSL2)

1. Install the **Tailscale** app on your phone (iOS / Android) and sign in with the same account used on your host.
2. On your host, run `t3 pair --tailscale`.
3. Open the printed `https://<hostname>.<tailnet>.ts.net` link on your phone browser or scan the `t3code://pair` QR code in the T3 Code app.
4. From the T3 Code UI on your phone, you can:
   * Switch between **Claude Code** and **Antigravity (`agy`)** threads.
   * Assign parallel tasks across isolated Git worktrees without file conflicts.
   * Inspect terminal logs, approve diffs, or stop running commands remotely.

---

### 4. Defining Authorized Scope & Queueing Overnight Tasks

1. Edit `agents/scope.yaml` so **only** your authorized infrastructure is permitted:
   ```yaml
   authorized:
     cidrs:
       - "127.0.0.1/32"
       - "10.0.0.0/8"
     domains:
       - "localhost"
       - "*.internal.lab"
     repos:
       - "/opt/cyber-agent-infra"
   ```
2. Add tasks to `tasks/backlog.yaml`:
   ```yaml
   tasks:
     - id: my-cloud-audit
       role: cloud-sec
       agent: claude
       status: pending
       target: "/opt/cyber-agent-infra"
       prompt: >
         Audit terraform/ manifests using Checkov inside sandbox_ctl.py and fix
         over-permissive IAM policies.
   ```
3. Run a safety check or execute immediately:
   ```bash
   python3 runner/overnight_runner.py --dry-run --worktree
   python3 runner/overnight_runner.py --worktree
   ```

---

### 5. Running Manual Isolated Cyber Sandboxes

* **Check available isolation backends on your machine:**
  ```bash
  python3 sandboxes/sandbox_ctl.py capabilities
  ```
* **Run an IaC/container scan inside a hardened Docker container:**
  ```bash
  python3 sandboxes/sandbox_ctl.py run-once --backend docker --workspace "$PWD" \
    --cmd "trivy config /workspace/labs/vulnerable-stack/container"
  ```
* **Run an offline static/malware audit with zero network egress:**
  ```bash
  python3 sandboxes/sandbox_ctl.py run-once --backend docker --network none --workspace "$PWD" \
    --cmd "bandit -r /workspace/labs/vulnerable-stack/ai-mcp"
  ```
* **Create, inspect, and tear down a persistent KVM MicroVM (on hosts with `/dev/kvm`):**
  ```bash
  python3 sandboxes/sandbox_ctl.py create --backend incus_vm --name sbx-lab
  python3 sandboxes/sandbox_ctl.py exec --backend incus_vm --name sbx-lab --cmd "uname -a"
  python3 sandboxes/sandbox_ctl.py destroy --backend incus_vm --name sbx-lab
  ```

---

### 6. Receiving Morning Reports & Alerts on Your Phone (`ntfy`)

1. Install the **ntfy** app on iOS or Android.
2. Tap **`+`** (Subscribe to topic):
   * **GitHub Cloud mode:** Enter the exact secret name you saved in `NTFY_TOPIC` (server `https://ntfy.sh`).
   * **Private Tailscale mode:** Set server URL to your host's Tailscale endpoint (`http://<tailscale-ip>:8090`) and subscribe to `cyber-agents`.
3. Whenever an overnight run finishes or a task is blocked by `scope.yaml`, you receive an instant push summary linking to the generated report.

---

### 7. Talking to Your Infra via `CyberOps Dot` (ChatGPT Mobile)

Once you've completed **Option C** in Setup, open **`CyberOps Dot`** in the ChatGPT phone app and use natural prompts such as:
* *"Run a `container-sec` audit on `labs/vulnerable-stack/container` and open a draft fix PR."* → `Dot` calls `triggerCyberAudit` with `role: "container-sec"` and your `task_prompt`.
* *"Check the last 3 audit runs — did anything fail?"* → `Dot` calls `listAuditRuns` and reports status + links.
* *"What security fix PRs are waiting for my review?"* → `Dot` calls `listAgentPullRequests` and summarizes each diff.
* *"Queue an `ai-sec` review of `mock_mcp_server.py` for tonight."* → `Dot` calls `createCyberTaskIssue`.

---

## Documentation & Results

* **[Technical Documentation](docs/TECHNICAL_DOCUMENTATION.md):** Deep dive into the 3-tier sandbox security model, scope gatekeeping, worktree/SARIF internals, and topology trade-offs.
* **[Verification & Benchmark Results](docs/RESULTS.md):** Verified local validation checks, benchmark lab targets (`labs/vulnerable-stack/`), and cloud CI run history.

---

## License

Released under the [MIT License](LICENSE). Contributions, security personas, and sandbox adapters are welcome.
