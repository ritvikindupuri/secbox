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

1. **Trigger From Your Phone or Schedule (`1`):** A run starts either on a nightly schedule or when you send a message from your phone through **ChatGPT (`SecBox Dot`)**, **GitHub Mobile**, **Tailscale**, or **Cloudflare Zero-Trust**. All remote paths are outbound-authenticated or encrypted inside a private mesh, so no public ports ever have to be exposed.

2. **Load Targets & Backlog (`2`):** Your approved target repositories, cloud configs, internal labs, or built-in practice targets are registered in the task queue alongside your explicit allowlist policy.

3. **Route Through the Control Plane (`3`):** The request reaches the **Autonomous Runner** (for scheduled or cloud jobs) or **T3 Code** (for live interactive sessions). Each task gets its own isolated Git branch and working copy so parallel agents never overwrite `main` or collide with each other.

4. **Verify Target Scope (`4`):** Before any AI model or scanner runs, the **Scope Gate** checks the target IP, domain, or repository against your allowlist. If a target is not explicitly approved, the run stops immediately and sends a high-priority alert to your phone.

5. **Select Specialist Agent (`5`):** Once approved, the runner dispatches **Gemini CLI** (or **Antigravity**) with the instructions for your requested security domain (`cloud-sec`, `container-sec`, `ai-sec`, `red-team`, `blue-team`, or `purple-team`).

6. **Execute Inside Isolated Sandboxes (`6`):** The agent delegates all scanning and validation commands to an ephemeral, unprivileged **Docker** container (with optional zero-network isolation), a **KVM MicroVM**, or an on-demand **Modal** GPU burst when extra compute is needed.

7. **Generate Reports & Fix Pull Requests (`7`):** Rather than leaving raw logs behind, the agent verifies findings, writes concrete code or policy fixes, exports standardized **SARIF 2.1.0** security alerts alongside Markdown summaries, and opens an isolated **Draft Pull Request**.

8. **Deliver Mobile Summaries (`8`):** As soon as the batch finishes, **ntfy** and GitHub send a concise summary to your phone so you can review findings and merge approved pull requests from anywhere.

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

* **Method 1: Full Workflow Trigger, Status & PR Control (Custom GPT Actions, Recommended):**
  1. On GitHub, open **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
  2. Scope it **only** to `secbox` with permissions: **Actions (`Read and write`)**, **Issues (`Read and write`)**, **Pull requests (`Read-only`)**, and **Contents (`Read-only`)**. Copy the token.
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

Reply with "SecBox Dot online" and list the quick commands I can send you.
```

---

## Usage Guide (Talking to `SecBox Dot`)

Once **`SecBox Dot`** is configured and initialized in your ChatGPT mobile or web app, you operate SecBox using natural-language prompts with no terminal commands required.

### How Much Context Do You Need to Give `Dot`?

Because your setup message already pins the `ritvikindupuri/secbox` repository and `cyber-audit.yml` workflow:

* **No extra context is needed** to check run status, list open pull requests, or audit files already inside `secbox` (such as `labs/vulnerable-stack/`).
* **You must name the exact target** whenever you want to audit something external, such as:
  * **Another GitHub repo:** include the repo URL or `<owner>/<repo>` (and make sure it is listed in `agents/scope.yaml`).
  * **A specific container image:** include the image name and tag (for example, `nginx:1.25` or `ghcr.io/org/app:latest`). Note that SecBox in GitHub Actions cannot see containers running privately on your laptop.
  * **An authorized network or domain:** include the exact domain or CIDR (and add it to `agents/scope.yaml`, otherwise the Scope Gate will block the run).
  * **A specific folder or file:** name the exact path inside the repo (for example, `infra/terraform/` or `Dockerfile`).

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

---

### 2. Run Red, Blue & Purple Team Workflows

* **Red Team (`red-team`, authorized targets in `agents/scope.yaml` only):**
  > *"Run a `red-team` check against our authorized target `<AUTHORIZED_DOMAIN_OR_CIDR>` (for example, `staging.internal.lab`) using `httpx` and `nuclei` for `<SEVERITY_LEVELS>` (for example, `high,critical`) issues only."*

* **Blue Team (`blue-team`):**
  > *"Ask `blue-team` to draft least-privilege Falco detection rules for `<CONTAINER_OR_SERVICE_NAME>` (for example, `cyber-toolbox`) in namespace `<K8S_NAMESPACE>` to alert on unexpected interactive shells or `/var/run/docker.sock` access."*

* **Purple Team (`purple-team`):**
  > *"Run a `purple-team` verification inside an offline `--network none` Docker container running `<IMAGE_NAME:TAG>` (default: `cyber-toolbox:latest`) to confirm non-root execution (`id`) and dropped Linux capabilities (`capsh --print`)."*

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
