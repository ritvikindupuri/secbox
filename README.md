<p align="center">
  <img src="docs/assets/logo.png" alt="SecBox Icon" width="110" />
</p>

<h1 align="center">SecBox</h1>

<p align="center">
  <strong>Natural-Language Enterprise DevSecOps: Agent-Orchestrated PR Onboarding, Isolated Sandbox Scanning &amp; Verified Fixes</strong>
</p>

<p align="center">
  <a href="docs/TECHNICAL_DOCUMENTATION.md">Technical Documentation</a> &bull;
  <a href="docs/chatgpt-dot-openapi.yaml">Agent OpenAPI Schema</a> &bull;
  <a href="rules/semgrep/secbox-ai-mcp.yaml">Detection Rules</a> &bull;
  <a href="agents/AGENTS.md">Agent Personas</a> &bull;
  <a href="LICENSE">MIT License</a>
</p>

---

## Overview

**SecBox** is an open-source Cloud, Container, and AI/MCP DevSecOps platform built around **natural-language orchestration**.

Instead of asking engineering teams to manually copy-paste YAML pipelines across repositories or triage raw scanner dumps, you simply talk to **`SecBox Dot`** in plain English. The agent automatically checks open PRs across your repositories, pins exact commit SHAs, installs automated PR security gates via Pull Request when missing, edits target lists and nightly schedules directly via the GitHub API, runs deterministic tools inside `--network none` Docker sandboxes, verifies AI-generated patches **Before vs. After**, and delivers SARIF 2.1.0 alerts and verified reports.

> For sandbox flags, OpenAPI endpoint details, Before/After verdicts, and custom rule syntax, read the [Technical Documentation](docs/TECHNICAL_DOCUMENTATION.md).

---

## Key Capabilities

* **One-Input Repo & Commit-History Security Audits:**
  Provide just a repository (`owner/repo` or full GitHub URL). SecBox automatically clones the repo, detects Cloud/Container/AI/CI stacks, scans **git commit history** with redacted `Gitleaks` for leaked credentials, inspects recent commits and attack-surface exposure inside `--network none` Docker, and generates a prioritized fix report (static/repo assessment rather than live internet runtime pentesting).
* **Zero Manual YAML Onboarding (Agent-Orchestrated):**
  Tell `SecBox Dot` to onboard a repository and it updates `SECBOX_TARGET_REPOS`, checks whether automated PR checks exist, and opens a ready-to-merge Pull Request adding the PR gate to that target repository automatically.
* **Natural-Language Schedule, Fleet & PR Control:**
  Configure target repositories, inspect open PRs across any repository, move the nightly schedule time or weekdays, and queue tasks simply by talking to the agent.
* **Deterministic Before/After Fix Verification:**
  Every remediation run executes Checkov, Trivy, Bandit, Gitleaks, and SecBox offline Semgrep rules **before** and **after** Gemini edits inside an isolated Git worktree, gating Draft PRs on an objective finding delta (`VERIFIED_CLEAN`, `VERIFIED_REDUCTION`, `NO_CHANGE`, or `REGRESSION`).
* **Pinned Commit & Scope-Gated Isolation:**
  Point SecBox at any authorized `target_repo`, commit SHA (`target_ref`), and path filter (`target_paths`). External code checks out into an isolated temporary workspace and runs inside `cyber-toolbox:latest` as `UID 1001` with `--cap-drop=ALL` and `--network none`.
* **Shared Detection-as-Code (`rules/`) + Nightly Cyber Range:**
  Maintains custom Checkov IAM/Kubernetes checks, offline Semgrep rules for AI/MCP servers, CNCF Falco 0.35+ runtime rules, and YARA signatures that are regression-tested every night by the isolated Cyber Range (`02:00 UTC`) and enforced on every real scan.

---

## System Architecture

<p align="center">
  <img src="docs/assets/architecture.png" alt="SecBox Natural-Language DevSecOps Architecture" width="100%" />
</p>

### Step-by-Step Architecture Flow

#### Main Audit Pipeline (`1` to `6`)

1. **`1` Orchestrate in Natural Language (or Trigger Automatically):** You tell `SecBox Dot` what you want (audit a repo, check open PRs, onboard a repo automatically, or change the nightly schedule time). Runs also start automatically on Pull Requests or on the nightly fleet timer (`01:30 UTC` / `8:30 PM EST`).
2. **`2` Approve & Isolate the Code:** Before any tool runs, `agents/scope.yaml` verifies authorization, GitHub Actions checks out the exact pinned target commit into a separate temporary folder, and edits happen in an isolated Git worktree branch so `main` stays safe.
3. **`3` Run Offline Scanners (Before):** SecBox mounts the target read-only inside an air-gapped Docker container (no network egress, dropped Linux capabilities, non-root user) alongside shared `rules/` and records exact Before counts using Checkov, Trivy, Bandit, and offline Semgrep.
4. **`4` Draft Fixes With AI (Optional):** When `GEMINI_API_KEY` is configured for remediation runs, Gemini CLI pairs findings with the matching specialist persona (Cloud, Container, AI/MCP, Red, Blue, or Purple) and patches only the isolated branch.
5. **`5` Re-Scan to Prove the Fix (After):** SecBox immediately runs the exact same offline scanners again on the updated code and compares Before vs. After totals. If findings increase (`REGRESSION`), Draft PR creation is blocked.
6. **`6` Deliver Verified Results:** Verified runs upload SARIF 2.1.0 alerts to GitHub Security, comment finding tables onto Pull Requests, open Draft PRs on self-audits, and store JSON and Markdown artifacts (`cyber-audit-reports-<job>`).

#### Independent Rules & Guardrail Testing (`7`)

7. **`7` Nightly Cyber Range Regression:** On its own schedule (`02:00 UTC` / `9:00 PM EST`) and on PRs changing `rules/`, SecBox tests shared Checkov, Semgrep, and YARA rules plus sandbox capability drops against intentional practice weaknesses (`labs/vulnerable-stack/`). This outputs `scorecard.md` and keeps synthetic test findings completely isolated from real repository reports.

---

## How the Workflows and Nightly Cron Schedules Work

* **Audit & Fleet Sweep (`.github/workflows/cyber-audit.yml`):**
  Every run starts with `plan` (`runner/plan_targets.py`). On Pull Requests or explicit `target_repo` dispatches, it scans that exact target commit. On the nightly `01:30 UTC` (`8:30 PM EST`) schedule, `plan` discovers targets in order:
  1. Repositories stored in `SECBOX_TARGET_REPOS` or `agents/targets.yaml` (parallel isolated jobs).
  2. Trusted open `secbox-task` GitHub Issues (auto-commented and closed when `done`).
  3. Fallback self-audit of SecBox core files (`runner/`, `sandboxes/`, `docker/`, `.github/`, `rules/`) only when no company targets or open tasks exist (never `labs/`).
* **Cyber Range Regression (`.github/workflows/cyber-range.yml`):**
  Runs at `02:00 UTC` (`9:00 PM EST`) and on PRs editing `rules/**` to validate rule hits and container capability enforcement (`id && capsh --print`), writing `reports/cyber-range/scorecard.md`.

> **GitHub Actions Note:** GitHub executes `cron` schedules on a best-effort queue (typically within 5 to 20 minutes) and pauses scheduled runs after 60 days of repository inactivity.

---

## Tech Stack

| Layer | Technologies & Standards |
| :--- | :--- |
| **Natural-Language Control** | ChatGPT Custom GPT (`SecBox Dot`), GitHub REST API (`docs/chatgpt-dot-openapi.yaml`), Fine-grained PAT |
| **CI/CD & Orchestration** | GitHub Actions (`cyber-audit.yml`, `cyber-range.yml`, `action.yml`), Matrix Fleet Planner (`plan_targets.py`), Git Worktrees |
| **AI Remediation** | Google Gemini CLI (`@google/gemini-cli`, `gemini-4-hydrogen`) |
| **Sandbox Isolation** | Docker (`--cap-drop=ALL`, `no-new-privileges`, `--network none`, `UID 1001`), Optional Incus KVM VMs |
| **Scanners & Rule Packs** | Checkov (+ custom YAML policies), Trivy, Bandit, Gitleaks (`--redact` commit scan), Semgrep (offline custom rules), Falco 0.35+, YARA |
| **Reporting & Issue Queue** | SARIF 2.1.0, Structured JSON Counts, Draft PRs, PR Comments, Trusted `secbox-task` Issues |

---

## Setup & Deployment

You never need to copy-paste security workflow YAML into your organization's other repositories manually. Set up the central `secbox` repository and `SecBox Dot` once, then let the agent handle everything else.

### Step 1: Fork & Configure Secrets in `secbox`

1. Fork or clone `https://github.com/ritvikindupuri/secbox` into your GitHub account or organization.
2. Create a free **Gemini API key** at [aistudio.google.com/apikey](https://aistudio.google.com/apikey).
3. In your `secbox` repo, open **Settings → Secrets and variables → Actions → New repository secret**:
   * `GEMINI_API_KEY`: Your Google AI Studio key (defaults to `gemini-4-hydrogen`; override via variable `GEMINI_MODEL`).
   * `SECBOX_TARGET_TOKEN` *(required only if auditing private target repositories)*: Read-only token covering the private target repos you want `cyber-audit.yml` to clone.
   * `NTFY_TOPIC` *(optional)*: Private `ntfy` topic for run alerts.

### Step 2: Connect Your Agent Orchestrator (`SecBox Dot`)

1. **Generate one Fine-grained PAT** (**GitHub Settings → Developer settings → Personal access tokens → Fine-grained tokens**):
   * Set **Repository access** to **All repositories** (or select `secbox` plus the repositories you want `Dot` to onboard and scan).
   * Grant permissions: **Actions (`Read and write`)**, **Contents (`Read and write`)**, **Workflows (`Read and write`)**, **Pull requests (`Read and write`)**, **Issues (`Read and write`)**, **Variables (`Read and write`)**, and **Metadata (`Read-only`)**.
2. **Create `SecBox Dot` in ChatGPT:**
   * Open **Explore GPTs → + Create** and name it **`SecBox Dot`**.
   * Under **Capabilities**, enable **Code Interpreter** (so the agent Base64-encodes YAML cleanly when creating/updating workflow or config files).
   * Under **Actions → Create new action**, paste [`docs/chatgpt-dot-openapi.yaml`](docs/chatgpt-dot-openapi.yaml) and set **Authentication** to **API Key → Bearer** with your PAT. Save as **Only me**.
3. **Initialize `SecBox Dot`** by sending this first message (swap `ritvikindupuri` for your GitHub owner if forked):

```text
You are SecBox Dot, my autonomous DevSecOps orchestrator for `ritvikindupuri/secbox` (`owner="ritvikindupuri"`, `repo="secbox"`, `ref="main"`, `dry_run="false"`).

Rules:
1. Immediate repo audit (1 input): When I give you a repo (`owner/repo` or GitHub URL), pass `repo` (and optional `target_ref` if pinning a commit from `listRepoCommits`, `role="auto"` unless specified, and optional `task_prompt`), then call `triggerCyberAudit`.
2. Auto-pick repo: If I don't name a repo, call `listUserRepos` (skip `secbox`), `getRepoContents`, and `listRepoCommits`, tell me the chosen repo and commit SHA, and trigger `triggerCyberAudit` with `repo`.
3. Check PRs on any repo: Call `listAgentPullRequests` on the requested `{owner}/{repo}`, take each open PR's `head.sha`, and trigger `triggerCyberAudit` pinned to that PR SHA.
4. Automatically onboard a repo (no manual user YAML): When I ask to enable nightly scans or automatic PR checks on `<owner>/<repo>`:
   - Update `SECBOX_TARGET_REPOS` in `secbox` using `createRepoVariable` / `updateRepoVariable` (append `<owner>/<repo>` to the comma-separated list).
   - Check if `.github/workflows/secbox.yml` exists in `<owner>/<repo>` via `getRepoContents`. If missing, use `getBranchRef` -> `createBranchRef` (`refs/heads/secbox/enable-pr-gate`) -> `updateRepoFile` (use Python Code Interpreter to base64-encode a workflow calling `uses: ritvikindupuri/secbox@main`) -> `createPullRequest` so the repo team simply clicks Merge.
5. Configure schedule or `targets.yaml`: When I ask to change nightly audit time/days or `agents/targets.yaml`, fetch the file + `sha` via `getRepoContents`, modify the YAML or `cron:` line cleanly, base64-encode with Code Interpreter, and save via `updateRepoFile`.
6. Cyber Range, status, PRs & queueing: Use `triggerCyberRange` for 6-agent drills, `listAuditRuns` for run status, `listAgentPullRequests` for open PRs, and `createCyberTaskIssue` (label `secbox-task` with `role:`, `target_repo:`, `target_ref:`, `target_paths:`) to queue tasks.

Reply with "SecBox Dot online" and keep answers concise.
```

---

## Natural-Language Usage Guide

Once initialized, control everything in plain English from ChatGPT web or mobile:

* **Onboard a New Company Repo Automatically:**
  *"Onboard `acme-corp/payments-api`: add it to our nightly scans and open a PR installing automatic SecBox PR checks on it."*
* **Scan Open PRs Across a Repo Without Installing Anything First:**
  *"Check open PRs on `ritvikindupuri/AssumeBound` and audit their latest commits."*
* **Change Nightly Schedule Time & Days:**
  *"Move our nightly audit schedule to 10:00 PM EST Monday through Friday."*
* **Audit at a Pinned Commit:**
  *"Pin `ritvikindupuri/AssumeBound` to its latest commit on `main` and run a Cloud Security audit."*
* **Run 6-Agent Cyber Range Drills:**
  *"Run the 6-agent Cyber Range across Cloud, Container, and AI domains and summarize the scorecard."*
* **Check Status, Results & Queue Tasks:**
  *"How did last night's runs finish?"* / *"Queue a container audit on `acme-corp/worker` for tonight."*

### Local / CLI Execution (Optional)

```bash
docker build -t cyber-toolbox:latest -f docker/Dockerfile.cyber-toolbox docker
pip install pyyaml requests

python3 runner/static_scan.py --workspace /path/to/repo --out-dir reports --label baseline
python3 runner/overnight_runner.py --agent gemini --worktree --verify-fixes --dry-run
python3 runner/cyber_range.py --domain all --mode deterministic-only
```

---

## Extending Detection-as-Code Rules (`rules/`)

Custom rules placed under `rules/` are regression-tested every night by `cyber-range.yml` and automatically enforced on real scans:
* [`rules/semgrep/secbox-ai-mcp.yaml`](rules/semgrep/secbox-ai-mcp.yaml): Offline Python/MCP rules (`shell=True`, `eval`/`exec`, `verify=False`, uncanonicalized path joins).
* [`rules/checkov/secbox_aws_wildcard_iam.yaml`](rules/checkov/secbox_aws_wildcard_iam.yaml) & [`rules/checkov/secbox_k8s_dockersock.yaml`](rules/checkov/secbox_k8s_dockersock.yaml): Custom Checkov Terraform IAM and Kubernetes `docker.sock` rules.
* [`rules/falco/secbox-runtime.yaml`](rules/falco/secbox-runtime.yaml): CNCF Falco 0.35+ container runtime rules with least-privilege exceptions.
* [`rules/yara/secbox-ai-egress.yar`](rules/yara/secbox-ai-egress.yar): Offline secret prefix and prompt-injection signatures.

---

## Technical Documentation

* **[Technical Documentation](docs/TECHNICAL_DOCUMENTATION.md):** Deep dive into sandbox boundaries, Before/After verification verdicts, shared `rules/` formats, schemas, and internal workflow mechanics.
* **[Agent OpenAPI Schema](docs/chatgpt-dot-openapi.yaml):** Full OpenAPI 3.1.0 specification for natural-language GitHub orchestration via `SecBox Dot`.

---

## License

Released under the [MIT License](LICENSE). Contributions, new Detection-as-Code rules, and sandbox improvements are welcome.
