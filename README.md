<p align="center">
  <img src="docs/assets/logo.png" alt="SecBox Icon" width="110" />
</p>

<h1 align="center">SecBox</h1>

<p align="center">
  <strong>Autonomous Cloud, Container &amp; AI Security Operations: Sandbox-Isolated and Controllable From Your Phone</strong>
</p>

<p align="center">
  <a href="docs/TECHNICAL_DOCUMENTATION.md">Technical Documentation</a> &bull;
  <a href="agents/AGENTS.md">Agent Personas</a> &bull;
  <a href="docs/chatgpt-dot-openapi.yaml">ChatGPT Dot Schema</a> &bull;
  <a href="LICENSE">MIT License</a>
</p>

---

## Overview

**SecBox** is an autonomous security operations and remediation platform built to run **while you sleep**. It works equally well as a personal 24/7 cybersecurity research lab or as an automated DevSecOps pipeline for engineering teams.

Traditional security scanners leave teams buried in thousands of raw alerts with no time to triage or fix them. SecBox bridges that gap. You tell it what to check from your phone (or schedule runs overnight), and it verifies your target against a strict allowlist, runs security checks inside disposable isolated sandboxes, writes concrete code and policy fixes, and delivers review-ready pull requests and morning summaries straight to your phone.

> For internal isolation guarantees, scope-gate mechanics, and deployment trade-offs, read the [Technical Documentation](docs/TECHNICAL_DOCUMENTATION.md).

---

## Key Features

* **Six Specialist Security Personas:**
  * **Cloud Security (`cloud-sec`):** Audits cloud infrastructure configs and IAM policies for over-permissive access and public exposure.
  * **Container Security (`container-sec`):** Inspects Dockerfiles and Kubernetes manifests for root execution, privileged flags, and host socket mounts.
  * **AI & Agentic Security (`ai-sec`):** Audits AI tool servers and LLM workflows for command injection, path traversal, exposed secrets, and prompt injection risks.
  * **Red Team (`red-team`):** Performs authorized attack-surface discovery and safe proof-of-concept validation.
  * **Blue Team (`blue-team`):** Authors high-signal runtime detection rules (Falco, Sigma, YARA) and containment policies.
  * **Purple Team (`purple-team`):** Runs safe verification drills inside isolated sandboxes to confirm security detections actually fire.

* **Isolated Sandbox Execution:**
  All scanners and untrusted targets run inside disposable, unprivileged containers or hardware-isolated microVMs rather than on your host operating system.

* **Strict Target Allowlist Protection:**
  Every job is checked against an explicit allowlist of approved networks, domains, and repositories before execution starts. Unlisted targets are blocked automatically and trigger an instant phone alert.

* **Automated Fix Pull Requests:**
  Instead of stopping at vulnerability logs, agents work on isolated Git branches to draft tested remediation patches and open pull requests ready for one-tap review.

* **Phone-First Control (`SecBox Dot`):**
  Kick off audits, check live run status, review open pull requests, and receive morning briefings directly from the ChatGPT mobile app without needing a VPN.

* **Built-In 6-Agent Cyber Range (Separated From Real Audits):**
  Dedicated nightly (`02:00 UTC`) Purple-Team attack-and-defense drills continuously test Cloud, Container, and AI security detections against intentionally vulnerable targets and output a detection scorecard. Real repository audits run in an isolated workspace and never scan demo lab files.

---

## System Architecture

<p align="center">
  <img src="docs/assets/architecture.png" alt="SecBox Autonomous Security Operations Architecture" width="100%" />
</p>

### Step-by-Step Architecture Flow

1. **Trigger From Your Phone or Schedule (`1`):** A workflow begins either on a nightly timer (`01:30 UTC`) or when you send a request from your phone or browser. You can message **`SecBox Dot`** in ChatGPT, tap **Run workflow** in GitHub Mobile, open a **Codespace**, or connect directly over **Tailscale** or **Cloudflare Zero-Trust**. Because these channels either send outbound API triggers or travel inside encrypted tunnels, you never have to open public SSH or web ports to the internet.

2. **Target & Policy Loading (`2`):** The target you want checked (an external repository checked out at a pinned branch or commit SHA via `target_repo` and `target_ref`, a specific subfolder via `target_paths`, or queued `secbox-task` GitHub Issues) is loaded alongside your explicit allowlist policy (`agents/scope.yaml`). Simulated training drills run separately in the dedicated Cyber Range workflow (`cyber-range.yml`) and never mix into real repo audits.

3. **Control Plane Routing & Branch Isolation (`3`):** Every request enters the Control Plane, where either the **Autonomous Runner** (for unattended cloud or nightly runs) or **T3 Code** (for live interactive sessions) takes over. Before any AI agent reads or edits files, the Control Plane creates an isolated Git worktree and branch for that specific task so multiple agents can work simultaneously without overwriting `main` or stepping on each other.

4. **Mandatory Scope Gate (`4`):** Before an AI model or scanner is allowed to touch a target, the **Scope Gate** checks the requested IP, CIDR range, domain pattern, or repository path against `agents/scope.yaml`.
   * If the target is **allowed**, the task proceeds to agent dispatch.
   * If the target is **unlisted or out of scope**, the Scope Gate blocks execution immediately, marks the task blocked, and routes a red-priority warning directly to **ntfy Alerts** so an unattended run can never scan unauthorized systems.

5. **AI Engine & 1-of-6 Specialist Agent Dispatch (`5`):** Once cleared, the runner launches the AI engine (**Gemini CLI** via Google AI Studio or **Antigravity**) and pairs it with **1 of the 6 specialist agents** defined in `agents/AGENTS.md`. Each specialist carries domain-specific inspection rules, tool choices, and output standards:
   * **`Cloud Sec` (`CLD`):** Inspects Terraform and IAM policies for public exposure, wildcard permissions, and open network ingress.
   * **`Container Sec` (`CTR`):** Audits Dockerfiles and Kubernetes manifests for root users, privileged containers, unpinned images, and host socket mounts.
   * **`AI / MCP Sec` (`AI`):** Reviews AI tool servers and agent code for command injection, path traversal, hardcoded credentials, and indirect prompt injection.
   * **`Red Team` (`RED`):** Maps attack surfaces and validates high-severity exposures against authorized internal targets.
   * **`Blue Team` (`BLU`):** Writes least-privilege runtime detections (Falco, Sigma, YARA) and zero-trust isolation policies.
   * **`Purple Team` (`PRP`):** Runs safe verification drills inside isolated containers to confirm security guardrails and alerts actually fire.

6. **Sandboxed Tool Loop & Burst Compute (`6`):** An agent never runs scanners or untrusted code directly on the host OS. Instead, it works in an observe-scan-fix loop:
   * The agent asks the sandbox controller (`sandbox_ctl.py`) to run a tool (for example, `checkov`, `trivy`, `bandit`, `semgrep`, or `nuclei`) inside an ephemeral, non-root **Docker** container with dropped Linux capabilities and optional `--network none` offline isolation (or inside a **KVM MicroVM** on self-hosted Linux).
   * If a job needs extra x86_64 power or a GPU (such as hash auditing), it bursts on demand to **Modal** and tears down immediately afterward.
   * The tool output returns to the agent, which verifies whether each finding is real before writing a patch in its isolated branch.

7. **Reports, SARIF & Draft Pull Requests (`7`):** Once the agent finishes and verifies its changes, SecBox packages the results into three outputs: standardized **SARIF 2.1.0** alerts (imported into GitHub Code Scanning), human-readable Markdown reports, and an isolated **Draft Pull Request** containing the exact code or policy fixes.

8. **Mobile Summary & Review Loop (`8`):** When the run completes, **ntfy** and GitHub push a concise summary and PR links back to your phone. You can wake up, ask **`SecBox Dot`** what changed, inspect the diff in GitHub Mobile, and merge verified fixes with one tap.

For implementation details, sandbox flags, and filesystem layout, see [docs/TECHNICAL_DOCUMENTATION.md](docs/TECHNICAL_DOCUMENTATION.md).

---

## Tech Stack

| Layer | Technologies & Components |
| :--- | :--- |
| **Control Plane & AI Agents** | T3 Code, Google Gemini CLI (`gemini-4-hydrogen`), Google Antigravity CLI (`agy`) |
| **Sandboxing & Compute** | Docker, Incus (KVM MicroVMs), Modal (on-demand GPU burst) |
| **Cloud & CI/CD** | GitHub Actions, GitHub Codespaces, Oracle Cloud Always Free, Ubuntu 24.04 / WSL2 |
| **Access & Notifications** | ChatGPT Custom GPT (`SecBox Dot`), Tailscale, Cloudflare Tunnel, `ntfy` |
| **Security Toolkit** | Trivy, Checkov, Semgrep, Bandit, Gitleaks, Nuclei, httpx, Subfinder, ffuf, Nmap, YARA, Radare2, Scapy |
| **Reporting & Standards** | SARIF 2.1.0, Git Worktrees, GitHub Draft Pull Requests, Markdown Reports |

---

## Setup Instructions

Choose the deployment path that fits your workflow. All options work on free tiers with **\$0** infrastructure cost.

### Option A: Free Cloud (GitHub Actions + Codespaces, No Credit Card)

1. **Fork or clone the repository:**

   ```bash
   git clone https://github.com/ritvikindupuri/secbox.git
   cd secbox
   ```

2. **Push to your GitHub account** (skip if you forked directly in the GitHub UI):

   ```bash
   git remote set-url origin https://github.com/<YOUR_USERNAME>/secbox.git
   git push -u origin main
   ```

3. **Generate a free Gemini API Key (Google AI Studio, no credit card required):**
   * Visit **[aistudio.google.com/apikey](https://aistudio.google.com/apikey)** and sign in with your Google account.
   * Click **Create API key** to generate a free-tier key for `gemini-4-hydrogen` (or `gemini-3.8-flash`) and copy the key.

4. **Add GitHub Repository Secrets** (enables live AI fix PRs and phone alerts):
   * Open **Settings → Secrets and variables → Actions → New repository secret** in your repository:
     * `GEMINI_API_KEY`: Paste your Google AI Studio key (uses `gemini-4-hydrogen` by default; optionally add a repository variable `GEMINI_MODEL` to override).
     * `NTFY_TOPIC`: Any unique private topic name (for example, `secbox-alerts-9482`) for phone push notifications.

5. **Done:** Two separated cloud workflows are now active:
   * **Pinned Target Repo Audits (`cyber-audit.yml`):** Runs nightly at `01:30 UTC` on queued `secbox-task` GitHub Issues and infrastructure files (never `labs/`), or runs anytime from your phone against a pinned `target_repo` and commit SHA (`target_ref`).
   * **6-Agent Cyber Range (`cyber-range.yml`):** Runs nightly at `02:00 UTC` (or on demand) to drill all 6 agents on simulated Cloud, Container, and AI/MCP attacks and output a scored detection report (`reports/cyber-range/scorecard.md`).

### What the Overnight Pipelines Run and Find by Default

* **Overnight Repo Audit (`01:30 UTC`):** Consumes trusted open GitHub Issues labeled `secbox-task` (queued via `SecBox Dot`) plus infrastructure self-checks (`runner/`, `sandboxes/`, `docker/`, `bootstrap/`, `.github/`), scanning for IAM/CI permission risks (`checkov`), container/secret misconfigs (`trivy config`, `trivy fs`), and unsafe Python/agent patterns (`bandit`). Outputs go to `reports/baseline-*.txt`, `reports/<task-id>.md`, `reports/latest.sarif`, and draft PRs.
* **Overnight Cyber Range (`02:00 UTC`):** Trains and validates the 6 agents offline against `labs/vulnerable-stack/` (public S3 ACLs, wildcard IAM `*`, open SSH `0.0.0.0/0`, privileged/root containers with `docker.sock`, OS command injection, hardcoded secrets, and prompt injection) and verifies sandbox capability drops (`uid=1001`, `--cap-drop=ALL`), publishing `reports/cyber-range/scorecard.md` and `scorecard.json`.

---

### Option B: Always-Free Cloud VPS (Oracle Cloud) or Local Linux / WSL2

1. **Provision Ubuntu 24.04** on an Oracle Cloud Always Free ARM64 VM (`VM.Standard.A1.Flex`), a spare Linux machine, or Windows WSL2.

2. **Clone into `/opt/secbox` and run the one-shot installer:**

   ```bash
   sudo git clone https://github.com/ritvikindupuri/secbox.git /opt/secbox
   cd /opt/secbox
   sudo bash bootstrap/setup-all.sh
   ```

   This installs Tailscale, Docker, Node.js, T3 Code, and Gemini CLI, configures the firewall, initializes your config templates, builds the sandbox container image, enables background services, and prints your Tailscale pairing QR code.

3. **Configure Gemini CLI & Antigravity (one time):**

   ```bash
   export GEMINI_API_KEY="your-key-here"   # Or place in .env from https://aistudio.google.com/apikey
   agy
   ```

4. **Verify your local setup:**

   ```bash
   python3 sandboxes/sandbox_ctl.py capabilities
   python3 runner/overnight_runner.py --dry-run --worktree
   ```

*(Optional)* Enable on-demand GPU burst via Modal:

```bash
modal token new
python3 sandboxes/sandbox_ctl.py run-once --backend modal --gpu T4 --cmd "nvidia-smi"
```

---

### Option C: Talk to SecBox From Your Phone via ChatGPT (`SecBox Dot`)

Control `secbox` directly from the **ChatGPT mobile app** without a VPN using a bot named **`SecBox Dot`**.

#### Step 1: Create `SecBox Dot`

* **Recommended Bot Name:** `SecBox Dot`

* **Method 1: Full Workflow Trigger, Repo Inspection, Status & PR Control (Custom GPT Actions, Recommended):**
  1. On GitHub, open **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
  2. Set **Repository access** to `secbox` (or **All repositories** if you want `Dot` to inspect and pick across your other repos) with permissions: **Actions (`Read and write`)**, **Issues (`Read and write`)**, **Pull requests (`Read-only`)**, **Contents (`Read-only`)**, and **Metadata (`Read-only`)**. Copy the token.
  3. In ChatGPT (web), go to **Explore GPTs → + Create** and set **Name** to **`SecBox Dot`**.
  4. Click **Configure → Create new action**, paste the OpenAPI schema from [`docs/chatgpt-dot-openapi.yaml`](docs/chatgpt-dot-openapi.yaml), and set **Authentication** to **API Key → Bearer** with your GitHub token.
  5. Save with visibility **Only me**.

* **Method 2: Read-Only Repo Chat (Zero Token Setup):**
  1. In ChatGPT, go to **Settings → Connected Apps → GitHub → Connect** and grant access to `secbox`.
  2. Create a chat or Project named **`SecBox Dot`**.

#### Step 2: Send This Exact First Text to `Dot`

Open **`SecBox Dot`** on your phone and paste this first message:

```text
You are SecBox Dot, my remote security operations assistant for `ritvikindupuri/secbox` (defaults: `owner="ritvikindupuri"`, `repo="secbox"`, `workflow_id="cyber-audit.yml"`, `ref="main"`, `dry_run="false"`). Never ask me for these defaults or for specific CLI tool names unless I explicitly ask to override them.

Follow these rules on every request:
1. Specialists available: `cloud-sec` (Terraform/IAM), `container-sec` (Docker/K8s/images), `ai-sec` (MCP/LLM safety), `red-team` (authorized recon/simulations), `blue-team` (detections/logs/containment), and `purple-team` (control & guardrail verification).
2. Security guardrail: Never dispatch active scans against unauthorized external targets; everything must comply with `agents/scope.yaml`.
3. When I ask to audit a repository or path in plain English, infer the best `role`, ALWAYS populate `target_repo` (exact `owner/repo`), `target_ref` (if I ask to pin a commit or branch, call `listRepoCommits` first to fetch the exact SHA), optional `target_paths`, and `task_prompt`, then call `triggerCyberAudit` immediately.
4. If I ask you to pick one of my repos or don't name a target, call `listUserRepos` (skip `secbox` unless I mention it), `getRepoContents`, and `listRepoCommits` first to choose the repo and latest commit SHA, tell me which repo and commit you pinned, and dispatch `triggerCyberAudit` with `target_repo` and `target_ref`.
5. When I ask to run or test the 6-agent attack training drills (Cloud, Container, or AI Cyber Range), call `triggerCyberRange` with `domain` (`all`, `cloud`, `container`, or `ai`) and report results concisely.
6. When I ask how runs are going, call `listAuditRuns` and summarize status, conclusions, and links concisely (distinguishing repo audits from Cyber Range drills).
7. When I ask about fixes or PRs, call `listAgentPullRequests` and summarize open PR titles, changed files, and risk level for quick phone review.
8. When I ask to save or queue a task for tonight's run, call `createCyberTaskIssue` with label `secbox-task` and include `role:`, `target_repo:`, `target_ref:`, and `target_paths:` lines in the issue body so `overnight_runner.py --from-issues` executes it automatically at 01:30 UTC.

Reply with "SecBox Dot online" and keep replies concise and phone-friendly.
```

---

## Usage Guide (Talking to `SecBox Dot`)

Once **`SecBox Dot`** is configured and initialized in your ChatGPT mobile or web app, you operate SecBox using natural-language prompts with no terminal commands required.

### How Much Context Do You Need to Give `Dot`?

Because your setup message already pins the `ritvikindupuri/secbox` repository and both workflows (`cyber-audit.yml` and `cyber-range.yml`):

* **No extra context is needed** to check run status, list open pull requests, trigger a 6-agent Cyber Range training drill, or audit `secbox` infrastructure files.
* **You must name the exact target and reachability** whenever you want an agent to work on something outside `secbox`:
  * **Another GitHub repo (`cloud-sec`, `container-sec`, `ai-sec`):** include the repo URL or `<owner>/<repo>` (plus optional branch/commit SHA if you want `Dot` to pin `target_ref` and optional subfolder `target_paths`). GitHub Actions checks out only that pinned target workspace and runs offline deterministic scanners directly against it without scanning demo lab files.
  * **A container or image (`container-sec`, `purple-team`):** include a public registry image and tag (for example, `nginx:1.25` or `ghcr.io/org/app:latest`), or point to a `Dockerfile` inside a GitHub repository so the runner can build it. SecBox in GitHub Actions cannot reach containers running strictly locally on your laptop unless you push the image or its `Dockerfile` to GitHub.
  * **An authorized network or domain (`red-team`):** include the exact domain or CIDR and add it to `agents/scope.yaml`. In GitHub Actions cloud mode, targets must be publicly reachable over the internet; private LAN or tailnet targets (`10.0.0.0/8`, `*.internal.lab`) require a self-hosted Option B node inside that network.
  * **Logs, PCAPs, or specific files (`blue-team`, `ai-sec`, `cloud-sec`):** name the exact file or folder path inside the repo (for example, `infra/terraform/`, `logs/alerts.json`, or `captures/sample.pcap`).

### What Happens Behind the Scenes

1. **You text or speak to `SecBox Dot` on your phone** with the target and goal.
2. **`Dot` dispatches the job and finishes in ~2 seconds:** ChatGPT does **not** run scanners or Docker inside ChatGPT's own sandbox and does **not** stay open burning your ChatGPT usage. `Dot` simply passes `target_repo`, pinned `target_ref`, `role`, and `task_prompt` to `cyber-audit.yml` (or `domain` to `cyber-range.yml`).
3. **GitHub's cloud isolates the exact target in Docker:** For repo audits, GitHub checks out only your pinned `target_repo` commit into a clean workspace, runs static tools (`checkov`, `trivy`, `bandit`) and **Gemini CLI** inside `cyber-toolbox` with `--network none`, writes Markdown + SARIF reports, and tears down the VM.
4. **You review results on your phone:** Ask `Dot` for status, Cyber Range detection scorecards, or PR summaries anytime, or wait for `ntfy` and GitHub Mobile alerts.

---

### 1. Run Cloud, Container & AI Security Audits

Just text `SecBox Dot` what you want checked and swap in `<PLACEHOLDERS>` only when naming a specific target:

* **Auto-Pick From Your Repos:**
  > *"Pick one of my repos that needs a cloud, container, or AI security review and scan it."*

* **Cloud & IAM Security (`cloud-sec`):**
  > *"Audit `<REPO_OR_FOLDER>` for excessive IAM access, public storage, or open ingress and draft fixes."*

* **Container & Kubernetes Security (`container-sec`):**
  > *"Scan `<REPO_OR_IMAGE:TAG>` for root containers, privileged flags, or critical CVEs and draft hardened configs."*

* **AI & MCP Security (`ai-sec`):**
  > *"Check `<AI_REPO_OR_FILE>` for command injection, prompt injection, and leaked secrets, then open a fix PR."*

* **Secrets & Supply-Chain Scan:**
  > *"Scan `<REPO_OR_FOLDER>` for leaked credentials, vulnerable dependencies, and insecure code."*

---

### 2. Run Red, Blue & Purple Team Workflows (Cloud, Container & AI)

* **Red Team (`red-team`, authorized targets in `agents/scope.yaml` only):**
  * **Cloud & Perimeter:** *"Check `<AUTHORIZED_DOMAIN_OR_CIDR>` for exposed endpoints or cloud misconfigs."*
  * **Container:** *"Test `<REPO_OR_K8S_PATH>` in a sandbox for container privilege-escalation risks."*
  * **AI / Agentic:** *"Red-team `<AI_REPO_OR_FILE>` offline for prompt injection and secret exfiltration."*

* **Blue Team (`blue-team`):**
  * **Cloud:** *"Inspect `<CLOUD_LOG_PATH>` and write IAM anomaly detection rules."*
  * **Container:** *"Inspect `<CONTAINER_LOG_PATH>` or write Falco and network isolation rules for `<SERVICE_NAME>`."*
  * **AI:** *"Write YARA and egress detection rules for `<AI_REPO_OR_LOG>` to catch tool abuse or secret leaks."*

* **Purple Team (`purple-team`):**
  * **Cloud:** *"Verify our policy checks catch `<CLOUD_MISCONFIG>` in `<TERRAFORM_PATH>`."*
  * **Container:** *"Verify `<IMAGE_OR_DOCKERFILE>` runs non-root with dropped capabilities in an offline sandbox."*
  * **AI:** *"Test `<AI_REPO_OR_FILE>` offline with a sample injection payload to verify our guardrails block it."*

---

### 3. Check Runs, Pull Requests & Dry Runs

No extra context needed (`Dot` already knows `secbox`):

* **Live Status:** *"How did the latest run go? Did anything fail?"*
* **Run History:** *"Summarize my last `<COUNT>` security runs."*
* **Review Fixes:** *"What fix PRs are open right now, and what did they change?"*
* **Dry-Run Scope Check:** *"Do a dry-run on `<BRANCH_NAME>` to verify our scope rules."*

---

### 4. Run 6-Agent Cyber Range Training Drills

* **Full 6-Agent Purple-Team Drill:** *"Run the 6-agent Cyber Range across all Cloud, Container, and AI scenarios and report the detection scorecard."*
* **Domain-Specific Drill:** *"Run a `<cloud | container | ai>` Cyber Range drill to test our detection rules and sandbox guardrails."*

---

### 5. Queue Overnight Tasks

* **Cloud Audit Later:** *"Queue a cloud security audit on `<REPO>` (pinned to `<COMMIT_OR_BRANCH>`) for tonight's 01:30 UTC run."*
* **Detection Task Later:** *"Log a Blue Team `secbox-task` for `<WORKLOAD_NAME>` tonight."*

---

### 6. Offline Isolation, MicroVMs & GPU Bursts

* **Strict Offline Run:** *"Run a `<ROLE>` audit on `<TARGET_PATH>` completely offline with no network access."*
* **KVM MicroVMs & Modal GPU (Self-Hosted / VPS Only):** *"Queue a task to run `<SAMPLE_OR_JOB>` in a KVM MicroVM (or on Modal with a `<GPU_TYPE>` GPU) on my self-hosted node."*

---

### 7. Morning Briefings & Scope Checks

* **Check Scope:** *"Is `<DOMAIN_CIDR_OR_REPO>` allowed in our scope right now?"*
* **Morning Summary:** *"Give me a quick morning summary of what ran overnight, what got blocked, and which PRs I should review first."*

---

## Technical Documentation

* **[Technical Documentation](docs/TECHNICAL_DOCUMENTATION.md):** Deep dive into the 3-tier sandbox security model, scope gatekeeping, worktree and SARIF internals, benchmark lab targets, and deployment topology trade-offs.
* **[ChatGPT Dot OpenAPI Schema](docs/chatgpt-dot-openapi.yaml):** Ready-to-paste OpenAPI 3.1.0 specification for phone control via ChatGPT Custom GPT Actions.

---

## License

Released under the [MIT License](LICENSE). Contributions, new security personas, and sandbox adapters are welcome.
