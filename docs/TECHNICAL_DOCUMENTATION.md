# Technical Documentation

Engineering reference for **SecBox**: enterprise DevSecOps architecture, sandbox isolation guarantees, Before/After verification loop, Detection-as-Code rules, reusable `action.yml`, and Cyber Range regression testing.

---

## 1. Security Isolation Model

Autonomous remediation agents inspect untrusted source repositories, IaC manifests, and AI/MCP servers that may contain indirect prompt injection payloads or malicious build hooks. SecBox enforces a **3-tier boundary**:

1. **Control Plane Separation**
   - `runner/overnight_runner.py`, `runner/static_scan.py`, and CI credentials (`GEMINI_API_KEY`, `GITHUB_TOKEN`) execute only on the trusted CI runner host.
   - Untrusted repositories are mounted read-only (`/workspace:ro`) during static scans and never executed directly on the runner OS.

2. **Hardened Ephemeral Sandboxes (`sandboxes/sandbox_ctl.py` & `runner/static_scan.py`)**
   - Runs inside `cyber-toolbox:latest` as unprivileged user `analyst` (`UID 1001`).
   - Enforces `--cap-drop=ALL`, `--security-opt=no-new-privileges:true`, `--pids-limit=256`, `--memory=2g`, `--cpus=2`.
   - Uses `--network none` for all static scanning, AI/MCP inspection, and Cyber Range capability verification (zero network egress).
   - Mounts shared Detection-as-Code policies read-only at `/rules:ro`.
   - Supports optional hardware-virtualized KVM VMs via Incus when `/dev/kvm` exists on self-hosted Linux runners.

3. **Authorized Scope Gate (`agents/scope.yaml`)**
   - `is_target_authorized()` validates every task target against `agents/scope.yaml` before launching any model or tool.
   - Supports canonicalized local repo paths (`Path.resolve()`), CIDR blocks (`ipaddress`), and domain globs (`fnmatch`).
   - Unlisted targets are immediately marked `blocked` and recorded in `reports/latest.sarif`.

---

## 2. Deterministic Before/After Fix Verification (`runner/static_scan.py`)

Instead of trusting LLM claims that a vulnerability was fixed, `runner/overnight_runner.py --verify-fixes` pairs Gemini CLI with `runner/static_scan.py`:

1. **Before-Scan:** Runs Checkov (with `rules/checkov/`), Trivy (`config` + `fs --scanners secret`), Bandit, offline Semgrep (`rules/semgrep/secbox-ai-mcp.yaml`), and redacted Gitleaks git commit-history scanning (`--redact`) inside `--network none` Docker, recording structured JSON counts (`baseline-counts.json`), `baseline-top-findings.md`, and `recent-commits.txt`.
2. **Isolated Remediation:** Auto-detects repository tech stacks (`detect_repo_profile()`) when `role=auto`, runs single-shot Gemini REST with flagged source excerpts on read-only external repo audits (`--auto-pr` disabled) or headless `gemini` CLI inside `worktrees/<task-id>` when patching `secbox`.
3. **After-Scan & Verdict:** Re-runs the exact same offline JSON scanner suite post-edit and computes `compare_scans(before, after)`:
   - `VERIFIED_CLEAN`: `before > 0` and `after == 0`
   - `VERIFIED_REDUCTION`: `after < before`
   - `NO_CHANGE`: `after == before`
   - `REGRESSION`: `after > before` (blocks Draft PR creation and sets task status to `regression`)
   - `ALREADY_CLEAN`: `before == 0` and `after == 0`

---

## 3. Shared Detection-as-Code Rule Packs (`rules/`)

All rules in `rules/` are **shared across both pipelines**: tested against simulated weaknesses in `cyber-range.yml` and enforced against real repos in `cyber-audit.yml` and `action.yml`.

| Path | Engine | Coverage |
| :--- | :--- | :--- |
| `rules/semgrep/secbox-ai-mcp.yaml` | Semgrep (offline) | `subprocess(..., shell=True)`, `eval`/`exec`, `verify=False`, uncanonicalized `Path(...) / rel` traversal |
| `rules/checkov/secbox_aws_wildcard_iam.yaml` | Checkov custom YAML | `SECBOX_CKV_AWS_WILDCARD` (`aws_iam_policy` containing `"*"`) |
| `rules/checkov/secbox_k8s_dockersock.yaml` | Checkov custom YAML | `SECBOX_CKV_K8S_DOCKERSOCK` (Kubernetes `Deployment` mounting `/var/run/docker.sock`) |
| `rules/falco/secbox-runtime.yaml` | CNCF Falco 0.35+ | Container `docker.sock` reads and interactive container shells with structured `[k8s.ns.name, proc.name, container.image.repository]` exceptions |
| `rules/yara/secbox-ai-egress.yar` | YARA (offline) | Hardcoded provider secret prefixes and indirect prompt injection override markers |

---

## 4. Agent-First PR Onboarding & Workflows

Instead of requiring manual YAML edits across repositories, **`SecBox Dot`** (via `docs/chatgpt-dot-openapi.yaml`) orchestrates onboarding and workflows directly via the GitHub REST API:

- **Variable-Driven Fleet Updates:** `createRepoVariable` / `updateRepoVariable` updates `SECBOX_TARGET_REPOS` in plain-text JSON.
- **Automated PR Gate Onboarding (`action.yml`):** When asked to enable pre-merge PR checks on an external repo, `Dot` creates branch `secbox/enable-pr-gate` (`getBranchRef` → `createBranchRef`), writes `.github/workflows/secbox.yml` referencing `uses: ritvikindupuri/secbox@main` (`updateRepoFile`), and opens a Pull Request (`createPullRequest`). Teams only click Merge.
- **Direct PR Auditing & Schedule Tuning:** `listAgentPullRequests` inspects open PR head SHAs across any repo for immediate pinned scanning, and `updateRepoFile` edits `agents/targets.yaml` or `.github/workflows/cyber-audit.yml` schedules.
- **Composite Engine (`action.yml`):** Emits `total_findings`, `counts_json`, and `sarif_file`, posting a summary table to `$GITHUB_STEP_SUMMARY`.

### Repository Workflows

1. **Pinned Target Audit, Fleet Sweep & PR Gate (`.github/workflows/cyber-audit.yml`):**
   - Triggers on `pull_request`, nightly `schedule` (`30 1 * * *` / `01:30 UTC`), and `workflow_dispatch` (`target_repo`, `target_ref`, `target_paths`, `role`, `task_prompt`, `dry_run`).
   - Runs `runner/plan_targets.py` in a `plan` job to build the execution matrix across `SECBOX_TARGET_REPOS` / `agents/targets.yaml`, trusted open `secbox-task` GitHub Issues, or fallback self-audit paths (never `labs/vulnerable-stack/`).
   - Checks out external `target_repo` cleanly at `target_ref` into `${{ runner.temp }}/target-workspace`, records `rev-parse HEAD` commit SHA in `reports/baseline-summary.txt`, mounts only that target workspace into `--network none` `cyber-toolbox`, runs `runner/static_scan.py`, then invokes `runner/overnight_runner.py --agent gemini --worktree --verify-fixes`.
   - Submits per-job `reports/latest.sarif` (`category: secbox-<job_id>`) and uploads `cyber-audit-reports-<job_id>` artifacts.
2. **6-Agent Cyber Range Regression (`.github/workflows/cyber-range.yml`):**
   - Triggers on `pull_request` modifying `rules/**` or `labs/**`, nightly `schedule` (`0 2 * * *`), and `workflow_dispatch` (`domain`, `mode`).
   - Runs `runner/cyber_range.py` against `labs/vulnerable-stack/` to validate shared rules (`SECBOX_CKV_*`, `secbox.ai.*`, `SecBox_Hardcoded_AI_Or_Cloud_Secret`) and offline container capability drops (`id && capsh --print`), publishing `reports/cyber-range/scorecard.md` and `scorecard.json`.

---

## 5. Configuration Schemas & CLI

### `agents/scope.yaml`

```yaml
authorized:
  cidrs:
    - "127.0.0.1/32"
    - "10.0.0.0/8"
  domains:
    - "localhost"
    - "*.internal.lab"
  repos:
    - "/opt/secbox"
  allow_wildcards: false
```

### `tasks/backlog.yaml`

```yaml
tasks:
  - id: container-sec-docker-audit
    role: container-sec          # cloud-sec | container-sec | ai-sec | red-team | blue-team | purple-team
    agent: gemini
    status: pending              # pending | done | failed | blocked | regression | timeout
    target: "/opt/secbox"
    target_paths: "docker"
    prompt: >
      Audit docker/Dockerfile.cyber-toolbox and verify non-root capability drops.
```

### `agents/targets.yaml`

```yaml
targets:
  - repo: "your-org/cloud-infra"
    ref: "main"
    paths: "terraform,k8s"
    role: "cloud-sec"
```

### CLI Reference

```bash
# Run deterministic offline static suite
python3 runner/static_scan.py --workspace . --out-dir reports --label baseline

# Run autonomous runner with Before/After fix verification and Issue queue
python3 runner/overnight_runner.py --agent gemini --worktree --verify-fixes --from-issues --auto-pr

# Run 6-Agent Cyber Range regression suite
python3 runner/cyber_range.py --domain all --mode deterministic-only
```

---

## 6. Repository File Reference

* `action.yml`: Reusable GitHub Composite Action for PR/CI offline sandbox scanning.
* `agents/targets.example.yaml`: Example company fleet repository list for nightly scheduled sweeps (`01:30 UTC`).
* `runner/plan_targets.py`: Matrix planner resolving PR gates, pinned dispatches, `SECBOX_TARGET_REPOS`, `agents/targets.yaml`, and `secbox-task` Issues.
* `runner/static_scan.py`: Offline Checkov, Trivy, Bandit, and Semgrep JSON runner + Before/After verifier.
* `runner/overnight_runner.py`: Scope-checked remediation runner with worktrees, `--verify-fixes`, `--from-issues`, and draft PRs.
* `runner/cyber_range.py`: 6-agent Purple-Team regression runner testing `rules/` against `labs/vulnerable-stack/`.
* `runner/sarif_export.py`: Converts runner and action findings into SARIF 2.1.0.
* `sandboxes/sandbox_ctl.py`: Hardened Docker (`--cap-drop=ALL`, `--network none`, `/rules:ro`) and Incus sandbox wrapper.
* `rules/`: Shared Checkov, Semgrep, Falco, and YARA Detection-as-Code packs.
* `.github/workflows/cyber-audit.yml`: PR gate, pinned target repo audit, and nightly Issue consumer.
* `.github/workflows/cyber-range.yml`: Rule regression and 6-agent drill workflow.
* `docs/chatgpt-dot-openapi.yaml`: Optional OpenAPI 3.1.0 spec for mobile triggering via ChatGPT Custom GPT (`SecBox Dot`).
