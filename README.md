<p align="center">
  <img src="docs/assets/logo.png" alt="SecBox Icon" width="110" />
</p>

<h1 align="center">SecBox</h1>

<p align="center">
  <strong>Enterprise Cloud, Container &amp; AI Security Runner: Isolated Sandbox Scanning, Verified Fixes &amp; Detection-as-Code</strong>
</p>

<p align="center">
  <a href="docs/TECHNICAL_DOCUMENTATION.md">Technical Documentation</a> &bull;
  <a href="action.yml">GitHub Action</a> &bull;
  <a href="rules/semgrep/secbox-ai-mcp.yaml">Detection Rules</a> &bull;
  <a href="agents/AGENTS.md">Agent Personas</a> &bull;
  <a href="LICENSE">MIT License</a>
</p>

---

## Overview

**SecBox** is an open-source DevSecOps platform built for engineering and security teams operating across Cloud infrastructure, Containers/Kubernetes, and AI/MCP agent tool servers.

Instead of flooding pull requests with unverified scanner logs, SecBox runs deterministic security checks inside disposable, network-isolated Docker sandboxes, pairs findings with Gemini CLI in isolated Git branches to draft targeted fixes, **re-runs the same offline scanners after edits to prove findings dropped**, and delivers Pull Request summaries, Draft PRs, and GitHub Security SARIF 2.1.0 alerts.

> For internal isolation controls, custom rule syntax, and Before/After verification mechanics, read the [Technical Documentation](docs/TECHNICAL_DOCUMENTATION.md).

---

## Key Capabilities

* **Drop-In Pull Request Gate (`action.yml`):**
  Add a single GitHub Actions step to any repository to scan Terraform, Dockerfiles, Kubernetes manifests, Python services, and AI/MCP handlers inside an offline sandbox (`--network none`) and emit SARIF 2.1.0 plus structured JSON finding counts.
* **Deterministic Before/After Fix Verification:**
  Every automated remediation task runs Checkov, Trivy, Bandit, and SecBox offline Semgrep rules **before** and **after** agent edits inside an isolated Git worktree, gating Draft PRs on an objective finding delta (`VERIFIED_CLEAN`, `VERIFIED_REDUCTION`, `NO_CHANGE`, or `REGRESSION`).
* **Pinned Commit & Scope-Gated External Audits:**
  Point SecBox at any authorized `target_repo`, exact branch/commit SHA (`target_ref`), and subdirectory list (`target_paths`). External targets are checked out into an isolated temporary workspace and scanned standalone without touching synthetic benchmark files.
* **Shared Detection-as-Code (`rules/`):**
  Maintains custom Checkov IAM/Kubernetes checks, offline Semgrep rules for AI/MCP command injection and path traversal, CNCF Falco 0.35+ runtime rules, and YARA signatures that are regression-tested nightly by the Cyber Range and enforced automatically on real repository scans.
* **Six Specialist Security Roles (`agents/AGENTS.md`):**
  Domain-focused instructions for Cloud Security (`cloud-sec`), Container Security (`container-sec`), AI/MCP Security (`ai-sec`), Red Team (`red-team`), Blue Team (`blue-team`), and Purple Team (`purple-team`).
* **Hardened Sandbox Execution:**
  Every scanner runs inside `cyber-toolbox:latest` as unprivileged user `analyst` (`UID 1001`) with `--cap-drop=ALL`, `--security-opt=no-new-privileges:true`, `--network none`, and zero Docker socket mounts.

---

## System Architecture

<p align="center">
  <img src="docs/assets/architecture.png" alt="SecBox Enterprise DevSecOps Architecture" width="100%" />
</p>

### Step-by-Step Architecture Flow

1. **Triggers (`1`):** SecBox activates automatically on Pull Requests (`pull_request` or reusable `action.yml`), on a nightly `01:30 UTC` schedule (`cyber-audit.yml`), via manual pinned-commit dispatch (`target_repo`, `target_ref`, `target_paths`), or optionally from mobile via `SecBox Dot`.
2. **Scope Gate & Target Isolation (`2`):** `agents/scope.yaml` validates authorization before any model or scanner runs. External repositories are cloned at the exact pinned commit (`git rev-parse HEAD`) into an isolated workspace outside the SecBox control plane, while edits occur in task-scoped Git worktrees (`agent/<task-id>`).
3. **Deterministic Before-Scan (`3`):** `runner/static_scan.py` mounts the target read-only inside an offline Docker sandbox (`--network none`, `--cap-drop=ALL`, `UID 1001`) alongside shared custom policies (`/rules:ro`) and executes Checkov, Trivy (`config` + `fs --scanners misconfig,secret`), Bandit, and SecBox Semgrep rules to record structured Before counts (`baseline-counts.json`).
4. **Gemini CLI Specialist Remediation (`4`):** When `GEMINI_API_KEY` is configured for remediation runs, `runner/overnight_runner.py` invokes headless Gemini CLI (`gemini-4-hydrogen`) paired with the matching specialist persona (`cloud-sec`, `container-sec`, `ai-sec`, `red-team`, `blue-team`, or `purple-team`) to patch verified issues inside the task worktree.
5. **Before/After Verification Gate (`5`):** Whenever edits are produced, SecBox re-runs the exact same offline scanner suite post-patch and compares Before vs. After finding totals. Runs marked `REGRESSION` are blocked from opening Draft PRs.
6. **Enterprise Outputs (`6`):** Verified runs publish `reports/latest.sarif` to GitHub Code Scanning, post scanner tables on Pull Requests, open Draft PRs containing Before/After verification metrics, and archive structured JSON/Markdown artifacts.
7. **Nightly Cyber Range Regression (`7`):** On a separate `02:00 UTC` schedule (`cyber-range.yml`) and on PRs touching `rules/`, `runner/cyber_range.py` tests shared Checkov, Semgrep, and YARA rules plus sandbox capability drops (`id && capsh --print`) against isolated benchmark targets (`labs/vulnerable-stack/`), outputting `reports/cyber-range/scorecard.md` without mixing training data into real repo audits.

---

## How the Workflows and Nightly Cron Schedules Work

SecBox separates **real repository security (`cyber-audit.yml`)** from **Detection-as-Code regression (`cyber-range.yml`)** across two independent GitHub Actions workflows:

### 1. Audit & PR Gate Workflow (`.github/workflows/cyber-audit.yml`)

Every run begins with a fast `plan` job (`runner/plan_targets.py`) that builds the target matrix, followed by one isolated `cyber-audit` job per target repository:

* **Pull Request Trigger (`pull_request`):**
  Runs when changes touch CI workflows, Docker sandbox configs, `rules/`, or runner scripts. Executes deterministic offline scanners (`Checkov`, `Trivy`, `Bandit`, and SecBox `Semgrep`) without invoking Gemini, posts a finding table onto the PR, and uploads `reports/latest.sarif`.
* **On-Demand Pinned Dispatch (`workflow_dispatch`):**
  Checks out only your specified `target_repo` at the exact pinned branch, tag, or commit SHA (`target_ref`) into `${{ runner.temp }}/target-workspace`, runs the deterministic Before-Scan, dispatches Gemini remediation in an isolated worktree, verifies After-Scan finding deltas, and archives per-target artifacts (`cyber-audit-reports-<target>`).
* **Nightly Schedule (`cron: "30 1 * * *"`, `01:30 UTC` / `8:30 PM EST` / `9:30 PM EDT`):**
  `plan` automatically discovers what to scan overnight in strict priority order:
  1. **Company Target Fleet:** Every repository configured in `agents/targets.yaml` or the `SECBOX_TARGET_REPOS` GitHub repository variable (format: `owner/repo` or `owner/repo@branch`). Each repo executes in parallel in its own isolated container and uploads its own artifact (`cyber-audit-reports-<job>`) and SARIF category.
  2. **Queued Overnight Tasks:** Any trusted open GitHub Issues on `secbox` labeled `secbox-task` (created by repo owners/collaborators or `SecBox Dot`). External-repo issues run in their own target job; SecBox posts completion summaries directly onto the Issue and closes completed tasks.
  3. **Fallback Control-Plane Self-Audit:** Only when **neither** company fleet targets **nor** open `secbox-task` Issues exist does the `01:30 UTC` job audit SecBox's own core code (`runner/`, `sandboxes/`, `docker/`, `.github/`, `rules/`). It never scans `labs/vulnerable-stack/`.

### 2. Cyber Range Regression Workflow (`.github/workflows/cyber-range.yml`)

* **Pull Request Trigger (`rules/**`, `labs/**`):**
  Runs `deterministic-only` verification whenever custom rules change, confirming shared Checkov, Semgrep, and YARA rules catch expected Cloud, Container, and AI/MCP flaws.
* **Nightly Schedule (`cron: "0 2 * * *"`, `02:00 UTC` / `9:00 PM EST` / `10:00 PM EDT`):**
  Runs full 6-agent attack-and-defense drills solely against `labs/vulnerable-stack/` plus offline capability verification (`id && capsh --print`), writing `reports/cyber-range/scorecard.md` and `scorecard.json` without affecting any real repo reports.

> **GitHub Actions Note:** GitHub executes `cron` schedules on a best-effort queue (typically within 5 to 20 minutes of the scheduled minute) and pauses schedules after 60 days of repository inactivity.

---

## Tech Stack

| Layer | Technologies & Standards |
| :--- | :--- |
| **CI/CD & Automation** | GitHub Composite Action (`action.yml`), GitHub Actions (`pull_request`, `schedule`, `workflow_dispatch`), Git Worktrees |
| **AI Remediation** | Google Gemini CLI (`@google/gemini-cli`, `gemini-4-hydrogen`) |
| **Sandbox Isolation** | Docker (`--cap-drop=ALL`, `no-new-privileges`, `--network none`, `UID 1001`), Optional Incus KVM VMs |
| **Scanners & Detection Packs** | Checkov (+ custom YAML policies), Trivy, Bandit, Semgrep (offline custom rules), Falco 0.35+, YARA |
| **Reporting & Issue Queue** | SARIF 2.1.0, Structured JSON Counts, GitHub Draft PRs, PR Comments, Trusted `secbox-task` Issues |

---

## Setup & Deployment

### Option 1: Drop SecBox Into Any Team Repository (`action.yml`)

Add this workflow to `.github/workflows/secbox.yml` in any repository to scan Pull Requests and pushes inside the hardened offline Docker sandbox:

```yaml
name: SecBox Security Gate

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read
  security-events: write

jobs:
  secbox:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4

      - name: Run SecBox Offline Scan
        id: secbox
        uses: ritvikindupuri/secbox@main
        with:
          target_paths: "."
          fail_on_findings: "true"

      - name: Upload SARIF to GitHub Security
        if: always() && hashFiles(steps.secbox.outputs.sarif_file) != ''
        uses: github/codeql-action/upload-sarif@v3
        with:
          sarif_file: ${{ steps.secbox.outputs.sarif_file }}
```

---

### Option 2: Run Full SecBox Control Plane (Pinned Audits + Verified PRs + Cyber Range)

1. **Fork or clone SecBox:**

   ```bash
   git clone https://github.com/ritvikindupuri/secbox.git
   cd secbox
   ```

2. **Create a free Gemini API key** at [aistudio.google.com/apikey](https://aistudio.google.com/apikey) to enable autonomous fix synthesis and Before/After verification.

3. **Configure GitHub Secrets and Target Fleet** under **Settings → Secrets and variables → Actions**:
   * **Secrets:**
     * `GEMINI_API_KEY`: Your Google AI Studio key (defaults to `gemini-4-hydrogen`; override via variable `GEMINI_MODEL`).
     * `SECBOX_TARGET_TOKEN` *(optional)*: Fine-grained read token if auditing private repositories outside `secbox`.
     * `NTFY_TOPIC` *(optional)*: Private `ntfy` topic for run notifications.
   * **Variables (for 8:30 PM EST nightly fleet sweeps):**
     * `SECBOX_TARGET_REPOS`: Comma-separated list of real repositories to audit every night (for example, `acme-corp/terraform-live,acme-corp/mcp-server@main`). For per-repo path and specialist role overrides, copy `agents/targets.example.yaml` to `agents/targets.yaml` instead.

4. **Workflows Active Out of the Box:**
   * **Pinned Audits & Nightly Fleet Sweep (`.github/workflows/cyber-audit.yml`):** Runs on Pull Requests, manually with pinned `target_repo` + `target_ref` + `target_paths`, and nightly at `01:30 UTC` (`8:30 PM EST`) across `SECBOX_TARGET_REPOS` / `agents/targets.yaml` plus open `secbox-task` Issues (never `labs/`).
   * **Detection Regression Range (`.github/workflows/cyber-range.yml`):** Runs nightly at `02:00 UTC` (`9:00 PM EST`) and on PRs touching `rules/` to validate Checkov, Semgrep, Falco exceptions, YARA, and sandbox guardrails.

---

### Local / Self-Hosted Execution (Docker Required)

```bash
docker build -t cyber-toolbox:latest -f docker/Dockerfile.cyber-toolbox docker
pip install pyyaml requests

# 1. Run deterministic offline scan against any local repo path
python3 runner/static_scan.py --workspace /path/to/repo --out-dir reports --label baseline

# 2. Run remediation + Before/After verification in dry-run or live Gemini mode
export GEMINI_API_KEY="your-key"
python3 runner/overnight_runner.py --agent gemini --worktree --verify-fixes --dry-run

# 3. Run the isolated 6-agent Cyber Range regression suite
python3 runner/cyber_range.py --domain all --mode deterministic-only
```

---

## Usage Guide

### 1. Audit Any Repository at a Pinned Commit

Run **Actions → SecBox DevSecOps Audit & PR Gate → Run workflow** (or trigger via API):

* **`target_repo`:** `owner/repo` (for example, `ritvikindupuri/AssumeBound`)
* **`target_ref`:** Exact commit SHA, tag, or branch to pin (for example, `main` or `a1b2c3d`)
* **`target_paths`:** Optional comma-separated paths inside `target_repo` (defaults to `.`)
* **`role`:** `cloud-sec`, `container-sec`, `ai-sec`, `red-team`, `blue-team`, or `purple-team`

SecBox checks out only that pinned commit into an isolated temporary workspace, runs Checkov, Trivy, Bandit, and custom Semgrep rules under `--network none`, records `reports/baseline-summary.txt` + `baseline-counts.json`, and uploads `reports/latest.sarif`.

### 2. Verify AI Fixes With Before/After Deltas

When `GEMINI_API_KEY` is present on manual or scheduled runs, `overnight_runner.py --verify-fixes`:
1. Captures the deterministic `Before` scanner counts across all tools.
2. Applies specialist patches inside `worktrees/<task-id>`.
3. Re-runs the exact same offline suite (`After`) and appends a verification table (`VERIFIED_CLEAN`, `VERIFIED_REDUCTION`, `NO_CHANGE`, or `REGRESSION`) to `reports/<task-id>.md`. On self-audits inside `secbox`, verified changes automatically open Draft PRs; external `target_repo` audits output reports, verification deltas, and SARIF inside `secbox` without pushing branches into external repositories.

### 3. Extend Shared Detection-as-Code Rules

Add custom policies under `rules/` so both `cyber-range.yml` (regression) and `cyber-audit.yml` / `action.yml` (production scans) enforce them automatically:
* `rules/semgrep/secbox-ai-mcp.yaml`: Offline Semgrep checks for Python/MCP servers (`shell=True`, `eval`/`exec`, `verify=False`, unsafe `Path` joins).
* `rules/checkov/*.yaml`: Single-document Checkov custom policies (`SECBOX_CKV_AWS_WILDCARD`, `SECBOX_CKV_K8S_DOCKERSOCK`).
* `rules/falco/secbox-runtime.yaml`: CNCF Falco 0.35+ runtime rules with least-privilege exceptions.
* `rules/yara/secbox-ai-egress.yar`: Offline secret prefix and prompt-injection marker YARA rules.

### 4. Queue Nightly Tasks via GitHub Issues

Open an Issue labeled `secbox-task` (by a repo owner or collaborator) with optional structured directives:

```markdown
role: cloud-sec
target_repo: ritvikindupuri/AssumeBound
target_ref: main
target_paths: terraform

Audit IAM policies and S3 public access blocks, citing exact files and lines.
```

The `01:30 UTC` `cyber-audit.yml` schedule automatically loads open trusted `secbox-task` Issues via `--from-issues`, posts the result summary, and closes completed tasks.

---

## Appendix: Optional Mobile Control (`SecBox Dot`)

If you also want to trigger pinned audits, check workflow runs, review PRs, or kick off Cyber Range drills from ChatGPT mobile without a terminal:

1. Create a GitHub Fine-grained PAT with **Actions (`Read and write`)**, **Issues (`Read and write`)**, **Pull requests (`Read-only`)**, and **Contents (`Read-only`)**.
2. In ChatGPT (**Explore GPTs → + Create → Configure → Create new action**), paste [`docs/chatgpt-dot-openapi.yaml`](docs/chatgpt-dot-openapi.yaml), set **Bearer** auth with your PAT, and save as **Only me**.
3. Initialize **`SecBox Dot`** with this first message:

```text
You are SecBox Dot, my SecBox operations assistant for `ritvikindupuri/secbox` (`owner="ritvikindupuri"`, `repo="secbox"`, `ref="main"`, `dry_run="false"`).

Rules:
1. For repo audits, infer `role`, set `target_repo` (`owner/repo`), pin `target_ref` (call `listRepoCommits` first if asked to pin a commit), set optional `target_paths` and `task_prompt`, and call `triggerCyberAudit`.
2. If I don't name a target repo, call `listUserRepos` (skip `secbox`), `getRepoContents`, and `listRepoCommits`, tell me the chosen repo and commit SHA, and call `triggerCyberAudit`.
3. For Detection-as-Code / Cyber Range drills, call `triggerCyberRange`.
4. Use `listAuditRuns`, `listAgentPullRequests`, and `createCyberTaskIssue` (label `secbox-task` with `role:`, `target_repo:`, `target_ref:`, `target_paths:`) for status, PR review, and overnight queuing.

Reply with "SecBox Dot online" and keep answers concise.
```

---

## Technical Documentation

* **[Technical Documentation](docs/TECHNICAL_DOCUMENTATION.md):** Deep dive into isolation flags, Before/After verification verdicts, shared `rules/` formats, `action.yml`, and schemas.
* **[Reusable Action](action.yml):** Composite GitHub Action definition for external repository CI/PR gates.
* **[ChatGPT Dot OpenAPI Schema](docs/chatgpt-dot-openapi.yaml):** Optional OpenAPI 3.1.0 specification for mobile dispatch.

---

## License

Released under the [MIT License](LICENSE). Contributions, custom Detection-as-Code rules, and sandbox improvements are welcome.
