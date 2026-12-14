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

* **Built-In Practice & Benchmark Lab:**
  Includes intentionally flawed Cloud, Container, and AI tool targets so you can safely test workflows offline before pointing SecBox at real projects.

---

## System Architecture

<p align="center">
  <img src="docs/assets/architecture.png" alt="SecBox Autonomous Security Operations Architecture" width="100%" />
</p>

### Step-by-Step Architecture Flow

1. **Trigger From Your Phone or Schedule (`1`):** A workflow begins either on a nightly timer (`01:30 UTC`) or when you send a request from your phone or browser. You can message **`SecBox Dot`** in ChatGPT, tap **Run workflow** in GitHub Mobile, open a **Codespace**, or connect directly over **Tailscale** or **Cloudflare Zero-Trust**. Because these channels either send outbound API triggers or travel inside encrypted tunnels, you never have to open public SSH or web ports to the internet.

2. **Target & Policy Loading (`2`):** The target you want checked (a repository folder, cloud manifest, container setup, authorized staging domain, or the built-in `labs/vulnerable-stack/` benchmark targets) is placed into the **Task Backlog** alongside your explicit allowlist policy (`agents/scope.yaml`).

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

5. **Done:** `.github/workflows/cyber-audit.yml` runs nightly at `01:30 UTC` and can be triggered anytime from your phone.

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
You are SecBox Dot, my remote operations interface for the GitHub repository `ritvikindupuri/secbox` (default branch: `main`, main workflow: `cyber-audit.yml`).

Follow these rules on every request:
1. Specialists available: `cloud-sec` (Terraform/IAM), `container-sec` (Docker/K8s), `ai-sec` (MCP/LLM safety), `red-team` (authorized recon), `blue-team` (Falco/Sigma/YARA detections), and `purple-team` (simulation + detection validation).
2. Security guardrail: Never suggest or dispatch scans against unauthorized external targets; everything must comply with `agents/scope.yaml`.
3. When I ask you to run an audit or task, map my request to the closest specialist `role` and a clear `task_prompt`, then call `triggerCyberAudit` on `cyber-audit.yml` (`ref: "main"`).
4. When I ask for status, call `listAuditRuns` and summarize run state, duration, and conclusions concisely.
5. When I ask what fixes are ready, call `listAgentPullRequests` and summarize open PR titles, branches, and risk level so I can review or merge from my phone.
6. When I brainstorm an overnight task for later, call `createCyberTaskIssue` to log it cleanly in GitHub Issues.
7. When I ask you to pick a repository or inspect files (like `agents/scope.yaml`, Terraform, Dockerfiles, or AI code), call `listUserRepos` and `getRepoContents` (read-only) first before dispatching any workflow.

Reply with "SecBox Dot online" and list the quick commands I can send you.
```

---

## Usage Guide (Talking to `SecBox Dot`)

Once **`SecBox Dot`** is configured and initialized in your ChatGPT mobile or web app, you operate SecBox using natural-language prompts with no terminal commands required.

### How Much Context Do You Need to Give `Dot`?

Because your setup message already pins the `ritvikindupuri/secbox` repository and `cyber-audit.yml` workflow:

* **No extra context is needed** to check run status, list open pull requests, or audit files already inside `secbox` (such as `labs/vulnerable-stack/`).
* **You must name the exact target and reachability** whenever you want an agent to work on something outside `secbox`:
  * **Another GitHub repo (`cloud-sec`, `container-sec`, `ai-sec`):** include the repo URL or `<owner>/<repo>` (and list it in `agents/scope.yaml`). For private repos or live cloud account audits, read-only tokens or cloud credentials must also exist in GitHub Secrets.
  * **A container or image (`container-sec`, `purple-team`):** include a public registry image and tag (for example, `nginx:1.25` or `ghcr.io/org/app:latest`), or point to a `Dockerfile` inside a GitHub repository so the runner can build it. SecBox in GitHub Actions cannot reach containers running strictly locally on your laptop unless you push the image or its `Dockerfile` to GitHub.
  * **An authorized network or domain (`red-team`):** include the exact domain or CIDR and add it to `agents/scope.yaml`. In GitHub Actions cloud mode, targets must be publicly reachable over the internet; private LAN or tailnet targets (`10.0.0.0/8`, `*.internal.lab`) require a self-hosted Option B node inside that network.
  * **Logs, PCAPs, or specific files (`blue-team`, `ai-sec`, `cloud-sec`):** name the exact file or folder path inside the repo (for example, `infra/terraform/`, `logs/alerts.json`, or `captures/sample.pcap`).

### What Happens Behind the Scenes

1. **You text or speak to `SecBox Dot` on your phone** with the target and goal.
2. **`Dot` dispatches the job and finishes in ~2 seconds:** ChatGPT does **not** run scanners or Docker inside ChatGPT's own sandbox and does **not** stay open burning your ChatGPT usage. `Dot` simply passes your `role` and `task_prompt` to GitHub Actions (`cyber-audit.yml`).
3. **GitHub's cloud runs the Docker containers and Gemini CLI:** GitHub spins up a fresh cloud Ubuntu VM, launches the isolated **`cyber-toolbox` Docker container**, runs the security tools and **Gemini CLI**, opens a draft PR with fixes, and tears down the VM automatically.
4. **You review results on your phone:** Ask `Dot` for status or PR summaries anytime, or wait for `ntfy` and GitHub Mobile alerts.

---

### 1. Run Cloud, Container & AI Security Audits

Replace the `<PLACEHOLDER>` values with your target path, image, or repository (or use the built-in `labs/vulnerable-stack/` examples):

* **Cloud & IAM Security (`cloud-sec`):**
  > *"Run a `cloud-sec` audit on `<TERRAFORM_OR_IAC_PATH>` (for example, `labs/vulnerable-stack/terraform/main.tf`) in `<GITHUB_OWNER/REPO>` (default: `secbox`), flag any wildcard IAM permissions or public exposure, and open a draft PR with least-privilege fixes."*

* **Container & Kubernetes Security (`container-sec`):**
  > *"Run a `container-sec` scan on `<DOCKERFILE_OR_K8S_PATH>` (for example, `labs/vulnerable-stack/container/`), check for root users, privileged flags, and host socket mounts, and open a draft PR with hardened configs."*

* **Container Image Vulnerability Scan (`container-sec`):**
  > *"Run a `container-sec` Trivy vulnerability scan on the container image `<IMAGE_NAME:TAG>` (for example, `python:3.11-slim`) inside Docker, and report any critical CVEs and a safer base image."*

* **AI & MCP Security (`ai-sec`):**
  > *"Run an `ai-sec` audit on `<MCP_OR_AGENT_FILE_PATH>` (for example, `labs/vulnerable-stack/ai-mcp/mock_mcp_server.py`), check for command injection, path traversal, and hardcoded secrets, and open a draft PR with patched code."*

* **Audit an External Repository (must be allowlisted in `agents/scope.yaml`):**
  > *"Clone `<https://github.com/OWNER/REPO>` inside an isolated Docker sandbox, run a `cloud-sec` and `container-sec` audit on `<FOLDER_PATH>`, and summarize any high-severity issues."*

* **Secrets, Supply-Chain SBOM & Code SAST (`cloud-sec` / `container-sec`):**
  > *"Scan `<TARGET_REPO_OR_FOLDER>` inside Docker using `gitleaks`, `trivy`, and `semgrep` to catch leaked API keys, vulnerable dependencies, and insecure code patterns, then open a draft PR with fixes."*

---

### 2. Run Red, Blue & Purple Team Workflows (Across Cloud, Container & AI)

* **Red Team (`red-team`, authorized targets in `agents/scope.yaml` only):**
  * **Cloud & Perimeter Exposure** (public targets for GitHub Cloud, or private LAN targets on self-hosted Option B):
    > *"Run a `red-team` check against `<AUTHORIZED_DOMAIN_OR_CIDR>` (for example, `<authorized-staging.example.com>`) using `httpx` and `nuclei` for `<SEVERITY_LEVELS>` (`high,critical`) issues and exposed cloud endpoints."*
  * **Container Breakout / Misconfig Simulation:**
    > *"Run a `red-team` audit against `<DOCKERFILE_OR_K8S_PATH>` inside an isolated sandbox to prove whether `<POD_OR_CONTAINER_NAME>` allows privilege escalation or host socket access."*
  * **AI / Agentic Red-Teaming:**
    > *"Run a `red-team` prompt-injection and tool-abuse test against `<AI_APP_OR_MCP_PATH>` in an offline `--network none` sandbox to test for command injection or secret leakage."*

* **Blue Team (`blue-team`):**
  * **Cloud Audit & IAM Anomaly Detection:**
    > *"Ask `blue-team` to inspect `<CLOUD_LOG_OR_TRAIL_PATH>` (for example, `logs/cloudtrail.json`) and draft Sigma or alert rules for `<IAM_OR_CLOUD_ACTIVITY>` (such as wildcard role changes or public bucket exposure)."*
  * **Container Runtime & Network Containment:**
    > *"Ask `blue-team` to inspect `<CONTAINER_LOG_OR_ALERT_PATH>` or draft least-privilege Falco rules and a zero-trust Kubernetes `NetworkPolicy` for `<CONTAINER_OR_SERVICE_NAME>` in `<K8S_NAMESPACE>`."*
  * **AI Tool & Secret-Egress Detection:**
    > *"Ask `blue-team` to write YARA and audit rules for `<AI_REPO_OR_LOG_PATH>` to detect suspicious outbound tool calls, encoded secret exfiltration, or prompt-injection markers."*

* **Purple Team (`purple-team`):**
  * **Cloud Policy Verification:**
    > *"Run a `purple-team` check against `<TERRAFORM_OR_POLICY_PATH>` using `checkov` and our policy rules to prove that `<INSECURE_CLOUD_PATTERN>` (for example, public S3 ACLs or `*:*` IAM) is caught automatically."*
  * **Container Hardening Verification** (uses `cyber-toolbox:latest` built by the workflow, a `Dockerfile` in a repo, or a public registry image inside the runner's Docker daemon):
    > *"Run a `purple-team` verification inside an offline `--network none` Docker container using `<IMAGE_TAG_OR_DOCKERFILE_PATH>` (default: `cyber-toolbox:latest`, or `<OWNER/REPO:Dockerfile>`) to confirm non-root execution (`id`) and dropped Linux capabilities (`capsh --print`)."*
  * **AI Guardrail Simulation:**
    > *"Run a `purple-team` test inside an offline `--network none` sandbox feeding `<TEST_INJECTION_PAYLOAD_OR_PATH>` to `<MCP_OR_AGENT_PATH>` to verify input validation blocks shell execution and file traversal."*

---

### 3. Check Live Runs, Findings & Pull Requests

Because `Dot` already knows your `<GITHUB_OWNER/REPO>` (`ritvikindupuri/secbox`), these prompts only need placeholders when filtering:

* **Live Run Status:**
  > *"Check the status of the latest `cyber-audit.yml` run on branch `<BRANCH_NAME>` (default: `main`). Is it still running, or did anything fail?"*

* **Recent Run History:**
  > *"List the last `<COUNT>` (for example, `5`) runs of `cyber-audit.yml` with their status, conclusion, and links."*

* **Review Open Fix Pull Requests:**
  > *"List all open PRs in `<GITHUB_OWNER/REPO>` (default: `secbox`) created by our agents and summarize what files `<PR_NUMBER_OR_ALL>` changes."*

* **Dry-Run Scope Check:**
  > *"Trigger `cyber-audit.yml` with `dry_run: true` on `<BRANCH_NAME>` (default: `main`) to verify `agents/scope.yaml` and `tasks/backlog.yaml` before running live."*

---

### 4. Queue Tasks for Overnight Execution

Log specific targets and instructions into GitHub Issues for scheduled runs:

* **Queue a Specific Cloud Audit:**
  > *"Create a GitHub Issue for `cloud-sec` to audit `<REPO_OR_FOLDER_PATH>` for `<CHECK_FOCUS>` (for example, `S3 bucket policies and 0.0.0.0/0 SSH ingress`) during tonight's run."*

* **Queue a Detection Rule Task:**
  > *"Create a GitHub Issue for `blue-team` to write `<RULE_TYPE>` rules (for example, `YARA and Falco`) detecting `<BEHAVIOR_TO_DETECT>` in `<CONTAINER_OR_WORKLOAD_NAME>`."*

---

### 5. Offline Isolation, MicroVMs & GPU Bursts

* **Offline Zero-Network Mode (Works in GitHub Actions & Self-Hosted):**
  > *"Run the `<ROLE_NAME>` (for example, `ai-sec`) audit on `<TARGET_PATH>` inside Docker with `--network none` so the sandbox has zero outbound internet access."*

* **KVM MicroVMs & Modal GPU Bursts (Self-Hosted / VPS Only):**
  Standard GitHub Actions runners use Docker containers only. If you have deployed Option B on a KVM-capable Linux host or configured a Modal token, tell `Dot` to log a task specifying that backend:
  > *"Create a task issue to analyze `<UNTRUSTED_SAMPLE_PATH>` inside an `incus_vm` KVM MicroVM (or run `<GPU_COMMAND>` on `modal` with `--gpu <GPU_TYPE>`, such as `T4`) on our self-hosted node."*

---

### 6. Morning Briefings & Scope Checks

* **Verify Scope Allowlist:**
  > *"Check `agents/scope.yaml` in `<GITHUB_OWNER/REPO>` (default: `secbox`) and tell me if `<TARGET_DOMAIN_CIDR_OR_REPO>` is currently authorized."*

* **Morning Summary:**
  > *"Check the latest completed runs and open PRs in `<GITHUB_OWNER/REPO>` (default: `secbox`) from the last `<TIME_WINDOW>` (for example, `12 hours`), and give me a 3-bullet summary of what ran, what got blocked, and which PR I should review first."*

---

## Technical Documentation

* **[Technical Documentation](docs/TECHNICAL_DOCUMENTATION.md):** Deep dive into the 3-tier sandbox security model, scope gatekeeping, worktree and SARIF internals, benchmark lab targets, and deployment topology trade-offs.
* **[ChatGPT Dot OpenAPI Schema](docs/chatgpt-dot-openapi.yaml):** Ready-to-paste OpenAPI 3.1.0 specification for phone control via ChatGPT Custom GPT Actions.

---

## License

Released under the [MIT License](LICENSE). Contributions, new security personas, and sandbox adapters are welcome.
