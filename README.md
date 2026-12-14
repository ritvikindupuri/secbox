<p align="center">
  <img src="docs/assets/logo.png" alt="SecBox Icon" width="110" />
</p>

<h1 align="center">SecBox</h1>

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

**SecBox** (`ritvikindupuri/secbox`) is an open-source, autonomous cybersecurity operations and remediation platform built to run **while you sleep** — both as a personal 24/7 cyber lab and as a company-ready DevSecOps automation pipeline.

Instead of dumping raw scanner noise, SecBox pairs frontier Google AI agents (**Gemini CLI** via free Google AI Studio API keys and **Google Antigravity**) with isolated execution sandboxes (**Docker**, **Incus KVM MicroVMs**, and **Modal** on-demand burst compute), strict target-scope gating, isolated Git worktree remediation, **SARIF 2.1.0** reporting, draft pull requests, and instant mobile control — deployable across **GitHub Actions + Codespaces**, **WSL2 / local Linux**, or **Oracle Cloud Always Free**.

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
  * Operate everything from your phone via **ChatGPT (`SecBox Dot`)**, **GitHub Mobile**, **GitHub Codespaces**, **T3 Code** over **Tailscale**, **Antigravity Remote Control**, or **Cloudflare Tunnel**, with instant push alerts via **ntfy**.
* **Built-In Vulnerable Benchmark Lab (`labs/vulnerable-stack/`):**
  * Pre-loaded with intentionally flawed Cloud, Container, and AI/MCP targets to benchmark scanner coverage and agent remediation quality safely. See [Benchmark Results](docs/RESULTS.md).

---

## System Architecture

<p align="center">
  <img src="docs/assets/architecture.png" alt="SecBox — Autonomous Security Operations Architecture" width="100%" />
</p>

### Step-by-Step Architecture Flow

1. **Operator Intent & Zero-Exposure Entry (`1`):** A workflow begins either when a nightly schedule fires automatically (`01:30 UTC`) or when you send a request from your phone—by chatting with **`SecBox Dot`** in ChatGPT, tapping **Run workflow** in GitHub Mobile, opening a **Codespace**, or connecting over **Tailscale / Cloudflare Zero-Trust**. Because every access path is either outbound-authenticated or encrypted inside your private tailnet, no SSH or web UI ports ever need to be exposed to the public internet.
2. **Target & Backlog Registration (`2`):** Your target environments—application repositories, Terraform/Kubernetes configs, internal lab hosts, or the built-in `labs/vulnerable-stack/` benchmark targets—are queued as pending tasks alongside an explicit list of authorized assets (`agents/scope.yaml`).
3. **Control Plane Routing & Workspace Isolation (`3`):** The incoming request reaches the control plane (**Autonomous Runner** for scheduled/headless jobs or **T3 Code** for live interactive sessions). Before any AI agent touches code, the runner checks out a separate **Git worktree** and branch (`agent/<task-id>`) so multiple agents can audit and patch different targets in parallel without overwriting `main` or colliding with each other.
4. **Mandatory Scope Gate Check (`4`):** Before launching any AI model or scanner, the **Scope Gate** parses each task's target IP, CIDR block, domain wildcard, or repository path and compares it against `agents/scope.yaml`. If a target is not explicitly authorized, execution is **immediately aborted**, the task is marked `blocked`, and a high-priority warning is sent to your phone—preventing accidental scans against out-of-scope infrastructure.
5. **Persona Selection & Agent Dispatch (`5`):** Once a target passes the Scope Gate, the orchestrator loads the operational rules from `agents/AGENTS.md` and dispatches **Gemini CLI** (or **Antigravity**) wearing the exact specialist role requested (`cloud-sec`, `container-sec`, `ai-sec`, `red-team`, `blue-team`, or `purple-team`). The agent inspects the codebase or target metadata and decides which verification tools and remediation steps are required.
6. **Sandboxed Tool Execution & On-Demand Burst (`6`):** The agent never runs scanners, untrusted scripts, or exploits directly on the host machine. Instead, it delegates every command to `sandbox_ctl.py`, which spins up an ephemeral, non-root **Docker** container (with all Linux capabilities dropped, memory/PID caps, no host Docker socket, and `--network none` for offline static/AI audits), a hardware-isolated **KVM MicroVM** when running on KVM hosts, or an on-demand **Modal** cloud GPU burst when heavy compute is needed.
7. **Verification, Patching & Standardized Output (`7`):** Tool outputs return to the agent inside its isolated worktree. Rather than stopping at raw scanner logs, the agent verifies real issues, writes concrete fixes (such as least-privilege IAM, hardened non-root Dockerfiles, patched MCP tool boundaries, or Falco detection rules), exports findings into **SARIF 2.1.0** (`reports/latest.sarif` for GitHub Code Scanning) plus per-task Markdown reports, and opens an isolated **Draft Pull Request** with the diff.
8. **Morning Summary & Mobile Feedback Loop (`8`):** As soon as the batch completes (or if any task fails or gets scope-blocked), **ntfy** and GitHub send a concise summary notification straight to your phone. You can wake up, review the draft PR diffs or download the `cyber-audit-reports` artifact from your phone, and merge verified fixes with one tap.

For full isolation guarantees, filesystem layout, and protocol details, see [docs/TECHNICAL_DOCUMENTATION.md](docs/TECHNICAL_DOCUMENTATION.md).

---

## Tech Stack

| Layer | Technologies & Components |
| :--- | :--- |
| **Control Plane & Agents** | T3 Code (`pingdotgg/t3code`), Google Gemini CLI (`@google/gemini-cli`, `gemini-4-hydrogen`), Google Antigravity CLI (`agy`) |
| **Sandboxing & Virtualization** | Docker (non-root, `--cap-drop=ALL`), Incus (KVM MicroVMs & system containers), Boat / E2B compatible pattern, Modal (on-demand T4 GPU / x86_64 burst) |
| **Cloud & CI/CD** | GitHub Actions, GitHub Codespaces (`.devcontainer`), Oracle Cloud Always Free (`VM.Standard.A1.Flex`), Ubuntu 24.04 / WSL2 |
| **Zero-Trust Access & Chat** | ChatGPT Custom GPT (`SecBox Dot`), Tailscale (`tailscale serve` + MagicDNS), Cloudflare Tunnel, UFW + Fail2ban, `ntfy` |
| **Security & Auditing Toolkit** | Trivy, Checkov, Semgrep, Bandit, Gitleaks, Nuclei, httpx, Subfinder, ffuf, Nmap, YARA, Radare2, Scapy |
| **Reporting & Standards** | SARIF 2.1.0, Git Worktrees, GitHub Draft Pull Requests (`gh`), Markdown Audit Summaries |

---

## Setup Instructions

Choose the deployment path that fits your workflow (all options work on free tiers with **\$0** infrastructure cost):

### Option A — Free Cloud (GitHub Actions + Codespaces, No Credit Card)

1. **Fork or clone the repository:**
   ```bash
   git clone https://github.com/ritvikindupuri/secbox.git
   cd secbox
   ```
2. **Push to your GitHub account** (skip if forked directly in the GitHub UI):
   ```bash
   git remote set-url origin https://github.com/<YOUR_USERNAME>/secbox.git
   git push -u origin main
   ```
3. **Generate a free Gemini API Key (Google AI Studio — no credit card required):**
   * Visit **[aistudio.google.com/apikey](https://aistudio.google.com/apikey)** and sign in with your Google account.
   * Click **Create API key** (creates a free-tier project key for `gemini-4-hydrogen` / `gemini-3.8-flash` at zero cost) and copy the `AIza...` key.
4. **Add GitHub Repository Secrets** (for live AI auto-PRs and phone alerts):
   * Go to **Settings** → **Secrets and variables** → **Actions** → **New repository secret**:
     * `GEMINI_API_KEY`: Paste your Google AI Studio `AIza...` key (runs `gemini-4-hydrogen` by default; optionally set a repository variable `GEMINI_MODEL` to override, e.g. `gemini-3.8-flash`).
     * `NTFY_TOPIC`: Any unique private topic name (e.g., `secbox-alerts-9482`) for phone push notifications.
5. **Done!** `.github/workflows/cyber-audit.yml` runs nightly at `01:30 UTC` and can be triggered manually anytime.

---

### Option B — Always-Free Cloud VPS (Oracle Cloud) or Local Linux / WSL2

1. **Provision Ubuntu 24.04** (Oracle Cloud Always Free `VM.Standard.A1.Flex`, a spare Linux PC, or Ubuntu 24.04 on Windows WSL2).
2. **Clone into `/opt/secbox` and run the one-shot installer:**
   ```bash
   sudo git clone https://github.com/ritvikindupuri/secbox.git /opt/secbox
   cd /opt/secbox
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

### Option C — Talk to SecBox From Your Phone via ChatGPT (`SecBox Dot`)

Control `secbox` directly from the **ChatGPT mobile app** without any VPN using a bot named **`SecBox Dot`**.

#### Step 1: Create `SecBox Dot`
* **Recommended Bot Name:** `SecBox Dot`
* **Method 1 — Full Workflow Trigger + Status + PR Control (Custom GPT Actions, Recommended):**
  1. On GitHub, open **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
  2. Scope it **only** to `secbox` with permissions: **Actions (`Read and write`)**, **Issues (`Read and write`)**, **Pull requests (`Read-only`)**, and **Contents (`Read-only`)**. Copy the token.
  3. In ChatGPT (web), go to **Explore GPTs → + Create** and set **Name** to **`SecBox Dot`**.
  4. Click **Configure → Create new action**, paste the OpenAPI schema from [`docs/chatgpt-dot-openapi.yaml`](docs/chatgpt-dot-openapi.yaml), and set **Authentication** to **API Key → Bearer** with your GitHub token.
  5. Save with visibility **Only me**.
* **Method 2 — Read-Only Repo Chat (Zero Token Setup):**
  1. In ChatGPT, go to **Settings → Connected Apps → GitHub → Connect** and grant access to `secbox`.
  2. Create a chat or Project named **`SecBox Dot`**.

#### Step 2: Send This Exact First Text to `Dot`
Open **`SecBox Dot`** on your phone and paste this first message:

```text
You are SecBox Dot, my remote operations interface for the GitHub repository `ritvikindupuri/secbox` (default branch: `main`, main workflow: `cyber-audit.yml`).

Follow these rules on every request:
1. Specialists available: `cloud-sec` (Terraform/IAM), `container-sec` (Docker/K8s), `ai-sec` (MCP/LLM safety), `red-team` (authorized recon), `blue-team` (Falco/Sigma/YARA detections), and `purple-team` (simulation + detection validation).
2. Security guardrail: Never suggest or dispatch scans against unauthorized external targets; everything must comply with `agents/scope.yaml`.
3. When I ask you to run an audit or task, map my request to the closest specialist `role` and a clear `task_prompt`, then call `triggerCyberAudit` on `cyber-audit.yml` (`ref: "main"`).
4. When I ask for status, call `listAuditRuns` and summarize run state, duration, and conclusions concisely.
5. When I ask what fixes are ready, call `listAgentPullRequests` and summarize open PR titles, branches, and risk level so I can review or merge from my phone.
6. When I brainstorm an overnight task for later, call `createCyberTaskIssue` to log it cleanly in GitHub Issues.

Reply with "SecBox Dot online" and list the quick commands I can send you.
```

---

## Usage Guide (Talking to `SecBox Dot`)

Once **`SecBox Dot`** is configured and initialized in your ChatGPT mobile or web app, you interact with SecBox exclusively using plain, natural-language prompts—no terminal commands required.

### What Happens When You Message `SecBox Dot`

1. **You text or speak to `SecBox Dot` on your phone** (e.g., *"Run a container security audit on our Kubernetes manifests"*).
2. **`Dot` dispatches the job and stops immediately (~2 seconds):** ChatGPT does **not** run security tools or Docker inside ChatGPT's own sandbox and does **not** stay open burning your ChatGPT usage. `Dot` simply sends a single GitHub Actions trigger (`cyber-audit.yml`) with your chosen `role` and `task_prompt`.
3. **GitHub's cloud handles all compute & Docker containers:** GitHub spins up a fresh, disposable cloud Ubuntu VM (`ubuntu-latest`), builds and launches the hardened **`cyber-toolbox` Docker container** (non-root, dropped capabilities, `--network none` isolation), runs the scanners and **Gemini CLI** (`gemini-4-hydrogen`), exports `latest.sarif` + reports, opens a draft PR with fixes, and tears the VM down automatically.
4. **You check back or get pinged when it finishes:** Ask `Dot` for status/PR summaries anytime, or let `ntfy` / GitHub Mobile alert your phone when the PR is ready to review.

---

### 1. Run Cloud, Container & AI Security Audits
Ask `SecBox Dot` to audit a target repository, IaC stack, container setup, or AI/MCP tool server and draft fixes:

* **Cloud & IAM Security (`cloud-sec`):**
  > *"Run a cloud security audit on our Terraform configs, flag any wildcard IAM permissions or public exposure, and open a draft PR with least-privilege fixes."*
* **Container & Kubernetes Security (`container-sec`):**
  > *"Scan the Dockerfiles and Kubernetes manifests in the benchmark lab for root containers, privileged flags, and host socket mounts, then draft hardened replacements."*
* **AI & MCP Security (`ai-sec`):**
  > *"Audit our MCP tool server for command injection, path traversal, hardcoded secrets, and indirect prompt injection, and propose a patched version."*
* **Full Stack Sweep:**
  > *"Run tonight's full security audit across Cloud, Container, and AI Security on main and notify me when the draft PRs are ready."*

---

### 2. Run Red, Blue & Purple Team Workflows
* **Red Team (`red-team` — authorized targets only):**
  > *"Map the attack surface of our authorized internal lab domain and verify if any high-severity endpoints are exposed."*
* **Blue Team (`blue-team`):**
  > *"Draft least-privilege Falco detection rules to catch unexpected interactive shells or Docker socket access inside our containers."*
* **Purple Team (`purple-team`):**
  > *"Run a safe container-isolation verification drill in an offline sandbox to confirm capability drops and no-new-privileges are enforced."*

---

### 3. Check Live Runs, Findings & SARIF Reports
Check progress or ask for plain-English summaries of scan results anytime from your phone:

* **Live Run Status:**
  > *"Check the status of the latest audit run—is it still running or did anything fail?"*
* **Recent History:**
  > *"Summarize the last 5 security runs and tell me which checks passed or errored."*
* **Findings Breakdown:**
  > *"What were the highest-severity Cloud and Container security findings from the latest run?"*

---

### 4. Review & Manage Agent Fix Pull Requests
Inspect code remediations generated by Gemini CLI in isolated branches before merging:

* **List Pending Fixes:**
  > *"What security fix PRs are currently open and waiting for my review?"*
* **Risk & Diff Summary:**
  > *"Summarize the changes in the container hardening PR—did it break any ports or startup commands?"*
* **Targeted Follow-Up:**
  > *"Re-run the AI security audit in dry-run mode to verify our scope rules before I merge."*

---

### 5. Queue Tasks for Overnight Execution
Brainstorm work during the day and queue it cleanly into GitHub Issues for your overnight runs:

* **Queue a Future Audit:**
  > *"Queue a cloud security task for tonight to check our S3 bucket policies and SSH security group rules."*
* **Queue a Detection Rule Task:**
  > *"Log an issue for Blue Team to write YARA and Falco rules for suspicious outbound curl activity from worker containers."*

---

### 6. Request Offline Sandboxes, MicroVMs & GPU Bursts
Tell `SecBox Dot` when a task needs stricter isolation or extra compute:

* **Strict Offline Isolation:**
  > *"Run the AI security audit inside an offline zero-network sandbox so nothing can make outbound calls."*
* **KVM MicroVM Isolation:**
  > *"Execute this untrusted script analysis inside a hardware-isolated KVM MicroVM instead of a shared-kernel container."*
* **On-Demand GPU Burst:**
  > *"Queue a GPU-accelerated burst job on Modal for heavy hash auditing and tear it down as soon as it finishes."*

---

### 7. Enforce Scope & Morning Briefings
* **Verify Scope Boundaries:**
  > *"Check if `10.0.0.0/8` and `*.internal.lab` are authorized in our scope allowlist before running any active scans."*
* **Test Safety Guardrails:**
  > *"What happens if a task tries to scan an external domain that isn't listed in scope?"*
* **Morning Briefing:**
  > *"Give me a 3-bullet morning summary of what SecBox scanned overnight, what got blocked, and which PRs I should review first."*

---

## Documentation & Results

* **[Technical Documentation](docs/TECHNICAL_DOCUMENTATION.md):** Deep dive into the 3-tier sandbox security model, scope gatekeeping, worktree/SARIF internals, and topology trade-offs.
* **[Verification & Benchmark Results](docs/RESULTS.md):** Verified local validation checks, benchmark lab targets (`labs/vulnerable-stack/`), and cloud CI run history.
* **[ChatGPT Dot OpenAPI Schema](docs/chatgpt-dot-openapi.yaml):** Ready-to-paste OpenAPI 3.1.0 specification for phone control via ChatGPT Custom GPT Actions.

---

## License

Released under the [MIT License](LICENSE). Contributions, new cyber personas, and sandbox adapters are welcome.
