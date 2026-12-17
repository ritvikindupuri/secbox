<p align="center">
  <img src="docs/assets/logo.png" alt="SecBox Icon" width="110" />
</p>

<h1 align="center">SecBox</h1>

<p align="center">
  <strong>DevSecOps Repository &amp; Commit Security Runner: 1-Input Repo Audits, Redacted Gitleaks Commit Scanning &amp; Verified Fixes</strong>
</p>

<p align="center">
  <a href="docs/TECHNICAL_DOCUMENTATION.md">Technical Documentation</a> &bull;
  <a href="rules/semgrep/secbox-ai-mcp.yaml">Detection Rules</a> &bull;
  <a href="agents/AGENTS.md">Agent Personas</a> &bull;
  <a href="docs/chatgpt-dot-openapi.yaml">Optional Agent API Schema</a> &bull;
  <a href="LICENSE">MIT License</a>
</p>

---

## Overview

**SecBox** is an open-source DevSecOps security testing and remediation platform built for Cloud infrastructure, Containers/Kubernetes, CI workflows, and AI/MCP repositories.

Give SecBox a single GitHub repository (`owner/repo` or full URL). It clones the repository into an isolated workspace, inspects recent commits, detects which tech stacks are present, runs deterministic offline scanners including **redacted `Gitleaks` git commit-history scanning** inside an air-gapped Docker container, summarizes top findings and code excerpts with Gemini, verifies any file patches **Before vs. After**, and delivers SARIF 2.1.0 alerts and Markdown reports.

> Scope note: SecBox performs static repository, commit-history, IaC, container, and code/attack-surface testing inside `--network none` sandboxes, rather than active runtime pentesting against live external web endpoints. For isolation mechanics and schemas, see the [Technical Documentation](docs/TECHNICAL_DOCUMENTATION.md).

---

## Key Capabilities

* **One-Input Audits & Local Control Console:** Audit any public or private repository from the local console (`http://localhost:5173`) or a single workflow input (`owner/repo` or URL), with live container provisioning telemetry and automated commit-history checks.
* **Air-Gapped Sandbox Isolation & SPACE MicroVMs:** Untrusted repositories run inside ephemeral, non-root `--network none` Docker containers (`cyber-toolbox:latest`) or optional self-hosted `perplexityai/SPACE` Firecracker microVMs (`--backend space` with `:suspend`/`:wake` snapshots), dropping all Linux capabilities and destroying temporary workspaces on exit.
* **Live Container Hardening & Manifest Probe:** `runner/runtime_probe.py` validates `uid != 0`, `CapEff == 0`, absent `docker.sock`, read-only `/workspace`, and blocked outbound egress live while flagging non-root `USER`, `:latest`, `docker.sock`, and `privileged: true` risks in Dockerfiles, Compose, and Kubernetes manifests.
* **2-Pass AI Threat Correlation & Verified Fixes:** Combines deterministic scanner baselines with repo-aware Gemini reasoning (`GEMINI_MODEL`) to trace cross-file privilege escalation, craft Focus-tailored audit plans, and verify patches **Before vs. After** so regressions never become Draft PRs.
* **Company Fleet Automation & GitHub-Native Reporting:** Audits multiple repositories in parallel on a configurable schedule (`01:30 UTC`), consumes `secbox-task` issues, and delivers SARIF 2.1.0 alerts directly to GitHub Code Scanning.
* **Scheduled Rule & Sandbox Self-Test:** Independently verifies shared Detection-as-Code rules (`rules/`) and container isolation guarantees at `02:00 UTC` without polluting production repository reports.

### Stack-Aware Security Coverage

| Domain | Scope Inspected | Engines & Rule Packs |
| :--- | :--- | :--- |
| **Cloud & IaC** | Terraform, Bicep, wildcard IAM roles, storage & ingress policies | Checkov (+ custom YAML policies), Trivy (`config`) |
| **Containers & K8s** | Dockerfiles, non-root users, Linux capabilities, `docker.sock`, K8s manifests, live runtime probe | Trivy, Checkov, `runner/runtime_probe.py`, Falco 0.35+ |
| **AI, Code & Secrets** | MCP/LLM tool handlers, shell/path risks, prompt injection, git commit secrets | Semgrep (offline rules), Bandit, YARA, Gitleaks (`--redact`) |

---

## System Architecture

<p align="center">
  <img src="docs/assets/architecture.png" alt="SecBox DevSecOps Repo & Commit Security Architecture" width="100%" />
</p>

### Step-by-Step Architecture Flow

#### Main Audit Pipeline (`1` to `6`)

1. **`1` Trigger the Audit or Launch Locally:** Run the **Local React Console** (`http://localhost:5173` via `cd ui && npm install && npm run dev`), choose a target, and click **Launch Sandbox** to stream container creation, scanning, and teardown live, or trigger via **GitHub Actions → Run workflow**, the nightly fleet timer (`01:30 UTC` / `8:30 PM EST`), Pull Requests, or optional `SecBox Dot`.
2. **`2` Scope Check, Ephemeral Session Workspace & Stack Routing:** `agents/scope.yaml` verifies authorization, external repositories are cloned into a dedicated session directory (`${{ runner.temp }}/sandboxes/<session_id>/target-workspace`) with git history intact, recent commits (`recent-commits.txt`) are captured, and `detect_repo_profile()` routes the repository to its matching security tracks (`Cloud & IaC`, `Containers & K8s`, or `AI, Code & Secrets`).
3. **`3` Pull/Build Container & Run Offline Scanners (Before):** SecBox pulls the prebuilt `cyber-toolbox:latest` image from GHCR (or builds with Buildx cache), mounts the repository read-only inside an air-gapped `--network none --cap-drop=ALL` container on `cyber-sandbox-net` (or an optional `perplexityai/SPACE` Firecracker microVM) alongside shared `rules/`, runs `Checkov`, `Trivy`, `Bandit`, `Gitleaks --redact`, and offline `Semgrep`, plus `runner/runtime_probe.py` container checks (`runtime-probe.json`, `runtime-probe.md`), generating `baseline-counts.json` and `baseline-top-findings.md`.
4. **`4` Gemini Security Analysis or Patching:** When `GEMINI_API_KEY` is configured:
   * On external repo audits, Gemini (`GEMINI_MODEL`) correlates the baseline digest, recent commits, and flagged source excerpts for the detected stack to deliver an evidence-backed audit report.
   * On `secbox` self-audits with `--auto-pr`, Gemini CLI works inside an isolated task Git worktree (`agent/<task-id>`) to draft code fixes.
5. **`5` Verification Gate & Container Teardown (After):** If repository files were modified, SecBox re-runs the exact same offline scanner suite post-patch (`VERIFIED_CLEAN`, `VERIFIED_REDUCTION`, `NO_CHANGE`, or `REGRESSION`); read-only external audits record a `READ_ONLY_AUDIT` verdict. An `if: always()` teardown step then removes session containers (`docker rm -f`), deletes temporary workspace files, and stamps `destroyed_at` into `reports/sandbox-manifest.json`.
6. **`6` Deliver Outputs & Live Telemetry:** The Web Console tracks live container build, mount, scan, and teardown progress while runs upload `reports/latest.sarif` to GitHub Code Scanning, archive per-repo artifacts (`cyber-audit-reports-<job>` containing `baseline-counts.json`, `baseline-top-findings.md`, `runtime-probe.json`, `runtime-probe.md`, `recent-commits.txt`, `sandbox-manifest.json`, and `audit-*.md`), post PR summaries on Pull Requests, and open Draft PRs on self-audits.

#### Independent Rules & Guardrail Testing (`7`)

7. **`7` Scheduled Rule & Sandbox Self-Test (`02:00 UTC`):** On its own schedule (`02:00 UTC` / `9:00 PM EST`) and on PRs editing `rules/`, `runner/cyber_range.py` verifies shared Checkov, Semgrep, and YARA rules plus kernel capability enforcement (`CapEff: 0000000000000000`, `uid=1001`) against isolated `labs/vulnerable-stack/` fixtures, writing `reports/cyber-range/scorecard.md` separate from real repo reports.

---

## How Workflows and Nightly Cron Schedules Work

* **Audit & Nightly Fleet Workflow (`.github/workflows/cyber-audit.yml`):**
  Runs a fast `plan` job (`runner/plan_targets.py`) followed by parallel isolated `cyber-audit` jobs:
  * **1-Input Dispatch (`workflow_dispatch`):** Accepts `repo` (`owner/repo` or URL), optional `target_ref`, `target_paths`, `role` (defaults to `auto`), `dry_run`, and `task_prompt`.
  * **Pull Request Gate (`pull_request`):** Runs deterministic offline scanners on changes to CI workflows, Docker sandbox configs, `rules/`, or runner scripts and comments findings onto the PR.
  * **Nightly Schedule (`01:30 UTC` / `8:30 PM EST`):** Sweeps in priority order: (1) repos listed in `SECBOX_TARGET_REPOS` or `agents/targets.yaml`, (2) open trusted `secbox-task` GitHub Issues, or (3) default self-audit of `secbox` core folders (`runner/`, `sandboxes/`, `docker/`, `.github/`, `rules/`) when no external targets or open issues exist. Never scans `labs/vulnerable-stack/`.
* **Scheduled Rule Self-Test Workflow (`.github/workflows/cyber-range.yml`):**
  Runs at `02:00 UTC` (`9:00 PM EST`) and on PRs changing `rules/**` or `labs/**` to validate rule hits and container capability drops (`scorecard.md`).

> **GitHub Actions Note:** GitHub executes `cron` schedules on a best-effort queue (typically within 5 to 20 minutes) and pauses schedules after 60 days of repository inactivity.

---

## Tech Stack

| Layer | Technologies & Standards |
| :--- | :--- |
| **Local Control Console** | React 18 + TypeScript + Vite (`ui/`, runs locally at `http://localhost:5173`), Client-Side GitHub REST API |
| **CI/CD & Orchestration** | GitHub Actions (`cyber-audit.yml`, `cyber-range.yml`, `action.yml`), Matrix Fleet Planner (`plan_targets.py`), Git Worktrees |
| **AI Audit & Remediation** | Google Gemini API & Gemini CLI (`GEMINI_MODEL`, default `gemini-4-hydrogen`) |
| **Sandbox Isolation** | Docker (`--cap-drop=ALL`, `no-new-privileges`, `--network none`, `UID 1001`), Optional `perplexityai/SPACE` Firecracker microVMs (`SPACE_API_URL`), Optional Incus KVM VMs |
| **Scanners & Rule Packs** | Checkov (+ custom YAML policies), Trivy, Bandit, Gitleaks (`--redact` commit history), Semgrep (offline custom rules), Falco 0.35+, YARA |
| **Reporting & Issue Queue** | SARIF 2.1.0, Compact Findings Digest, Recent Commit Logs, Draft PRs, Trusted `secbox-task` Issues |
| **Optional Chat Control** | ChatGPT Custom GPT (`SecBox Dot`) via GitHub REST API ([OpenAPI schema](docs/chatgpt-dot-openapi.yaml)) |

---

## Setup (2 Minutes, GitHub Only)

No local servers, VPNs, or ChatGPT integrations are required to run SecBox.

1. **Fork or clone SecBox:**

   ```bash
   git clone https://github.com/ritvikindupuri/secbox.git
   cd secbox
   ```

2. **Add your free Gemini API key** from [aistudio.google.com/apikey](https://aistudio.google.com/apikey) in **Settings → Secrets and variables → Actions → Secrets**:
   * **`GEMINI_API_KEY`**: Enables Gemini security reports (uses `GEMINI_MODEL`, defaulting to `gemini-4-hydrogen`).
   * **`SECBOX_TARGET_TOKEN`** *(optional)*: Read-only token if scanning **private** external repositories.
   * **`NTFY_TOPIC`** *(optional)*: Private `ntfy` topic for push alerts.

3. **Set your nightly fleet repositories (optional):**
   Under **Settings → Secrets and variables → Actions → Variables**, add **`SECBOX_TARGET_REPOS`** with comma-separated repositories (for example, `ritvikindupuri/AssumeBound,ritvikindupuri/my-checkov-policies@master`), or commit `agents/targets.yaml` (from `agents/targets.example.yaml`).

4. **Run the Local React Container Console (`http://localhost:5173`):**
   SecBox keeps its UI strictly local on your machine so each user runs their own isolated browser console instead of exposing a shared public web app:

   ```bash
   cd ui
   npm install
   npm run dev
   ```

   Then open **`http://localhost:5173`** in your browser:
   * **Generate a Session PAT on GitHub:**
     1. Open **GitHub Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
     2. Under **Repository access**, select **All repositories** or **Only select repositories** → pick **`secbox`** *(leaving it on **Public repositories** hides `Actions`, `Secrets`, and `Variables`)*.
     3. Under **Permissions → Repository → `+ Add permissions`**, set **Actions**, **Secrets**, **Variables**, **Contents**, and **Workflows** to **Read and write** *(or create a **Tokens (classic)** PAT with **`repo`** and **`workflow`**)*.
     4. Paste the token under **Settings & Keys → Fine-grained PAT** in the local UI (`http://localhost:5173`) and click **Verify**.
   * **What You Can Run Locally:**
     * **Targets Sidebar:** Group target repositories (`owner/repo`) with saved default paths, focus lenses, and optional target instructions.
     * **Live Container Viewport:** Clicking **Launch Sandbox** opens a live Kasm-style provisioning viewport and command stream driven directly by GitHub Actions job steps as `cyber-toolbox:latest` builds, mounts `/workspace:ro` inside `${{ runner.temp }}/sandboxes/<session_id>/`, runs `--network none --cap-drop=ALL` scanners, and destroys the container (`docker rm -f`), with per-run and bulk deletion for completed runs.
     * **Fleet & Schedule:** Manage `SECBOX_TARGET_REPOS`, customize the UTC cron schedule, inspect rules, and launch Rule & Sandbox Self-Tests.
     * **Settings & Keys:** Configure `GEMINI_MODEL`, optional `perplexityai/SPACE` Firecracker microVM settings (`SPACE_API_URL`, `SPACE_TEMPLATE`, `SPACE_API_TOKEN`) paired with the composer **Runtime** selector, manage your session-only PAT (`sessionStorage`), and encrypt `GEMINI_API_KEY`, `SECBOX_TARGET_TOKEN`, or `SPACE_API_TOKEN` in your browser (Curve25519 + Blake2b sealed box via `tweetnacl` + `blakejs`) straight into GitHub Actions Secrets.

---

## Usage Guide

### 1. Audit Any Repository With 1 Input

1. Open **Actions → SecBox DevSecOps Audit & PR Gate → Run workflow**.
2. Paste a repo slug or full GitHub URL into **`repo`** (for example, `ritvikindupuri/my-checkov-policies` or `https://github.com/ritvikindupuri/AssumeBound`).
3. Leave everything else at defaults (`role: auto`, `target_ref` empty) and click **Run workflow**.
4. Inspect the completed run's **`cyber-audit-reports-<repo>`** artifact for:
   * `baseline-counts.json`, `baseline-top-findings.md` & `runtime-probe.md` (Checkov, Trivy, Bandit, redacted Gitleaks commit hits, Semgrep, and live container probe)
   * `recent-commits.txt` (detected stacks, last 10 commits, and recent file changes)
   * `audit-<run>-<role>.md` (Gemini audit findings and `Verification Verdict`)
   * **Security → Code scanning** alerts (`latest.sarif`)

### 2. Queue Specific Tasks via GitHub Issues

Open an Issue labeled `secbox-task` (by a repo owner or collaborator) with optional metadata:

```markdown
role: auto
target_repo: ritvikindupuri/AssumeBound
target_ref: main

Audit Terraform, CI workflows, and commit history for secret exposure or excessive privileges.
```

The `01:30 UTC` schedule consumes open trusted `secbox-task` Issues automatically, posts a summary comment, and closes completed issues.

### 3. Extend Shared Detection-as-Code Rules (`rules/`)

Add custom rules under `rules/` so both `cyber-range.yml` (regression) and `cyber-audit.yml` / `static_scan.py` (real scans) enforce them automatically:
* [`rules/semgrep/secbox-ai-mcp.yaml`](rules/semgrep/secbox-ai-mcp.yaml): Offline Python/MCP rules (`shell=True`, `eval`/`exec`, `verify=False`, uncanonicalized path joins).
* [`rules/checkov/secbox_aws_wildcard_iam.yaml`](rules/checkov/secbox_aws_wildcard_iam.yaml) & [`rules/checkov/secbox_k8s_dockersock.yaml`](rules/checkov/secbox_k8s_dockersock.yaml): Custom Checkov Terraform IAM and Kubernetes `docker.sock` rules.
* [`rules/falco/secbox-runtime.yaml`](rules/falco/secbox-runtime.yaml): CNCF Falco 0.35+ container runtime rules with least-privilege exceptions.
* [`rules/yara/secbox-ai-egress.yar`](rules/yara/secbox-ai-egress.yar): Offline secret prefix and prompt-injection signatures.

### 4. Local / Self-Hosted Execution (Docker Required)

```bash
docker build -t cyber-toolbox:latest -f docker/Dockerfile.cyber-toolbox docker
pip install pyyaml requests

# Full deterministic offline suite (Checkov, Trivy, Bandit, Gitleaks --redact, Semgrep) + container runtime probe
python3 runner/static_scan.py --workspace /path/to/repo --out-dir reports --label baseline
python3 runner/runtime_probe.py --workspace /path/to/repo --out-dir reports --backend docker

# Or isolate inside a self-hosted perplexityai/SPACE Firecracker microVM
export SPACE_API_URL="https://space.internal:8080"
python3 sandboxes/sandbox_ctl.py run-once --backend space --cmd "id && capsh --print" --workspace /path/to/repo

# Run autonomous runner or Rule & Sandbox Self-Test locally
export GEMINI_API_KEY="your-key"
python3 runner/overnight_runner.py --agent gemini --worktree --verify-fixes --dry-run
python3 runner/cyber_range.py --domain all --mode deterministic-only
```

---

## Appendix: Optional ChatGPT Control (`SecBox Dot`)

SecBox does not require ChatGPT, **but** if you want to trigger 1-input repo audits, check open PRs across repos, edit `SECBOX_TARGET_REPOS` or cron schedules, or open onboarding PRs (`action.yml`) in plain English from ChatGPT mobile/web:

1. Create a Fine-grained GitHub PAT (**All repositories**, permissions: **Actions `R/W`**, **Contents `R/W`**, **Workflows `R/W`**, **Pull requests `R/W`**, **Issues `R/W`**, **Variables `R/W`**, **Metadata `Read-only`**).
2. In ChatGPT (**Explore GPTs → + Create**): enable **Code Interpreter**, paste [`docs/chatgpt-dot-openapi.yaml`](docs/chatgpt-dot-openapi.yaml) under **Actions**, and set **Bearer** auth with your PAT.
3. Initialize **`SecBox Dot`** with this prompt:

```text
You are SecBox Dot, my DevSecOps orchestrator for `ritvikindupuri/secbox` (`owner="ritvikindupuri"`, `repo="secbox"`, `ref="main"`, `dry_run="false"`).

Rules:
1. Immediate repo audit (1 input): When I give you a repo (`owner/repo` or GitHub URL), pass `repo` (plus optional `target_ref` from `listRepoCommits`, `role="auto"` unless specified, and optional `task_prompt`) to `triggerCyberAudit`.
2. Auto-pick repo: If I don't name a repo, call `listUserRepos` (skip `secbox`), `getRepoContents`, and `listRepoCommits`, tell me the repo and SHA, and trigger `triggerCyberAudit`.
3. Check PRs on any repo: Call `listAgentPullRequests` on `{owner}/{repo}`, grab each open PR's `head.sha`, and trigger `triggerCyberAudit` pinned to that PR SHA.
4. Auto-onboard a repo: Update `SECBOX_TARGET_REPOS` via `createRepoVariable` / `updateRepoVariable`, and if `.github/workflows/secbox.yml` is missing in `<owner>/<repo>`, create branch `secbox/enable-pr-gate` and open a PR calling `uses: ritvikindupuri/secbox@main`.
5. Edit schedule or `targets.yaml`: Fetch `sha` via `getRepoContents`, base64-encode updates via Code Interpreter, and save via `updateRepoFile`.
6. Use `triggerRuleSelfTest`, `listAuditRuns`, and `createCyberTaskIssue` (label `secbox-task`) for self-tests, status, and nightly queueing.

Reply with "SecBox Dot online" and keep answers concise.
```

---

## Technical Documentation

* **[Technical Documentation](docs/TECHNICAL_DOCUMENTATION.md):** Sandbox flags, Gitleaks `--redact`, Before/After verdicts, custom rule packs, schemas, and CLI reference.
* **[React Local Console](ui/src/App.tsx):** Client-side React + Vite local console (`Targets`, `Fleet & Schedule`, `Settings & Keys`) at `http://localhost:5173` with live container provisioning stream, run deletion, and browser-encrypted GitHub Secrets setup.
* **[Reusable Action](action.yml):** Composite GitHub Action underlying PR checks (`uses: ritvikindupuri/secbox@main`).
* **[Optional Agent OpenAPI Schema](docs/chatgpt-dot-openapi.yaml):** OpenAPI 3.1.0 spec for ChatGPT Custom GPT orchestration.

---

## License

Released under the [MIT License](LICENSE). Contributions, new Detection-as-Code rules, and sandbox improvements are welcome.
