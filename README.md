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

Once **`SecBox Dot`** is configured and initialized in your ChatGPT mobile or web app, you operate SecBox using plain, natural-language prompts with no terminal commands required.

### What Happens When You Message `SecBox Dot`

1. **You text or speak to `SecBox Dot` on your phone** (for example: *"Run a container security audit on our Kubernetes manifests"*).
2. **`Dot` dispatches the job and finishes in ~2 seconds:** ChatGPT does **not** run security tools or Docker inside ChatGPT's own sandbox and does **not** stay open burning your ChatGPT usage. `Dot` simply sends a single GitHub Actions trigger (`cyber-audit.yml`) with your chosen role and prompt.
3. **GitHub's cloud handles all compute and Docker containers:** GitHub spins up a fresh, disposable cloud Ubuntu VM, builds and launches the isolated **`cyber-toolbox` Docker container**, runs the scanners and **Gemini CLI**, exports findings and reports, opens a draft PR with fixes, and tears the VM down automatically.
4. **You check back or get pinged when it finishes:** Ask `Dot` for status or PR summaries anytime, or let `ntfy` and GitHub Mobile notify your phone when fixes are ready to review.

---

### 1. Run Cloud, Container & AI Security Audits

Ask `SecBox Dot` to audit a repository, infrastructure config, container setup, or AI tool server and draft fixes:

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

* **Red Team (`red-team`, authorized targets only):**
  > *"Map the attack surface of our authorized internal lab domain and verify if any high-severity endpoints are exposed."*

* **Blue Team (`blue-team`):**
  > *"Draft least-privilege Falco detection rules to catch unexpected interactive shells or Docker socket access inside our containers."*

* **Purple Team (`purple-team`):**
  > *"Run a safe container-isolation verification drill in an offline sandbox to confirm capability drops and no-new-privileges are enforced."*

---

### 3. Check Live Runs, Findings & Reports

Check progress or ask for plain-English summaries of scan results anytime from your phone:

* **Live Run Status:**
  > *"Check the status of the latest audit run. Is it still running, or did anything fail?"*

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
  > *"Summarize the changes in the container hardening PR. Did it break any ports or startup commands?"*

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

## Technical Documentation

* **[Technical Documentation](docs/TECHNICAL_DOCUMENTATION.md):** Deep dive into the 3-tier sandbox security model, scope gatekeeping, worktree and SARIF internals, benchmark lab targets, and deployment topology trade-offs.
* **[ChatGPT Dot OpenAPI Schema](docs/chatgpt-dot-openapi.yaml):** Ready-to-paste OpenAPI 3.1.0 specification for phone control via ChatGPT Custom GPT Actions.

---

## License

Released under the [MIT License](LICENSE). Contributions, new security personas, and sandbox adapters are welcome.
