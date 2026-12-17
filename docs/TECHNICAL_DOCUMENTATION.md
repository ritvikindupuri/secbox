# Technical Documentation

Engineering reference for **SecBox**: DevSecOps architecture, sandbox isolation guarantees, Before/After verification loop, Detection-as-Code rules, reusable `action.yml`, and scheduled rule self-testing.

---

## 1. Security Isolation Model

Autonomous remediation agents inspect untrusted source repositories, IaC manifests, and AI/MCP servers that may contain indirect prompt injection payloads or malicious build hooks. SecBox enforces a **3-tier boundary**:

1. **Control Plane Separation**
   - `runner/overnight_runner.py`, `runner/static_scan.py`, and CI credentials (`GEMINI_API_KEY`, `GITHUB_TOKEN`) execute only on the trusted CI runner host.
   - Untrusted repositories are mounted read-only (`/workspace:ro`) during static scans and never executed directly on the runner OS.

2. **Hardened Ephemeral Sandboxes (`sandboxes/sandbox_ctl.py`, `sandboxes/space_client.py` & `runner/static_scan.py`)**
   - Runs inside `cyber-toolbox:latest` as unprivileged user `analyst` (`UID 1001`).
   - Enforces `--cap-drop=ALL`, `--security-opt=no-new-privileges:true`, `--pids-limit=256`, `--memory=2g`, `--cpus=2`.
   - Uses `--network none` for all static scanning, AI/MCP inspection, and rule self-test capability verification (zero network egress).
   - Mounts shared Detection-as-Code policies read-only at `/rules:ro`.
   - Supports optional hardware-virtualized KVM VMs via Incus when `/dev/kvm` exists on self-hosted Linux runners, or self-hosted `perplexityai/SPACE` Firecracker microVMs (`--backend space`, `/v1/sandboxes`, `:suspend`/`:wake`, `/v1/sandboxes/{id}/sessions`) when `SPACE_API_URL` is configured.
   - `runner/runtime_probe.py` audits Dockerfile/Compose/K8s manifests (`inspect_container_manifests()`) and verifies live sandbox isolation (`uid != 0`, `CapEff == 0`, absent `docker.sock`, egress block, read-only `/workspace`) into `reports/runtime-probe.json` and `reports/runtime-probe.md`.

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

## 4. Workflows, Composite Action (`action.yml`), & Optional `SecBox Dot`

1. **Pinned Target Audit, Fleet Sweep & PR Gate (`.github/workflows/cyber-audit.yml`):**
   - Triggers on `workflow_dispatch` (1-input `repo` accepting `owner/repo` or URL, optional `target_label`, `session_id`, `target_ref`, `target_paths`, `role=auto`, `dry_run`, `task_prompt`), nightly `schedule` (`30 1 * * *` / `01:30 UTC`), and `pull_request`.
   - Runs `runner/plan_targets.py` in a `plan` job to build the execution matrix across `SECBOX_TARGET_REPOS` / `agents/targets.yaml`, trusted open `secbox-task` GitHub Issues, or fallback self-audit paths (never `labs/vulnerable-stack/`).
   - Provisions an ephemeral per-session workspace under `${{ runner.temp }}/sandboxes/<session_id>/target-workspace`, records `reports/sandbox-manifest.json`, writes `reports/recent-commits.txt`, runs `runner/static_scan.py` (Checkov, Trivy, Bandit, offline Semgrep, redacted Gitleaks commit scan) inside `--network none --cap-drop=ALL --tmpfs /tmp:rw,noexec,nosuid,size=512m` `cyber-toolbox` labeled with `secbox.session`/`secbox.target`, invokes `runner/overnight_runner.py` using `GEMINI_API_KEY` and `GEMINI_MODEL`, and tears down containers plus workspace files in an `if: always()` teardown step.
   - Submits per-job `reports/latest.sarif` (`category: secbox-<job_id>`) and uploads `cyber-audit-reports-<job_id>` artifacts.
2. **Scheduled Rule & Sandbox Self-Test (`.github/workflows/cyber-range.yml`):**
   - Triggers on `pull_request` modifying `rules/**` or `labs/**`, nightly `schedule` (`0 2 * * *`), and `workflow_dispatch` (`domain`, `mode`).
   - Runs `runner/cyber_range.py` against `labs/vulnerable-stack/` to validate Cloud, Container, and AI/Code rules (`SECBOX_CKV_*`, `secbox.ai.*`, `SecBox_Hardcoded_AI_Or_Cloud_Secret`) plus offline kernel capability drops (`CapEff: 0000000000000000`, `uid=1001`), publishing `reports/cyber-range/scorecard.md` and `scorecard.json`.
3. **Reusable Composite Action (`action.yml`) & Optional `SecBox Dot`:**
   - `action.yml` packages the offline sandbox scanner (`total_findings`, `counts_json`, `sarif_file`) for PR gates; optional `SecBox Dot` (`docs/chatgpt-dot-openapi.yaml`) can automatically open PRs installing `.github/workflows/secbox.yml` or adjust `SECBOX_TARGET_REPOS` / cron schedules via GitHub REST API.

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

# Run Detection Rule & Sandbox Self-Test suite
python3 runner/cyber_range.py --domain all --mode deterministic-only
```

---

## 6. Repository File Reference

* `ui/`: Local client-side React + TypeScript + Vite Container Security Console (`http://localhost:5173`) featuring a `Targets` sidebar, isolated `sbx-*` ephemeral sandbox launcher with `Docker` or `SPACE Firecracker VM` runtime selection, live Kasm-style provisioning viewport & command stream (`ContainerStage`), individual/bulk run deletion, fleet/schedule editor, rule & sandbox self-test runner, `GEMINI_MODEL` / `SPACE_*` configuration, and Curve25519 + Blake2b browser-encrypted GitHub Secrets setup (`tweetnacl` + `blakejs`).
* `action.yml`: Reusable GitHub Composite Action for PR/CI offline sandbox scanning.
* `agents/targets.example.yaml`: Example company fleet repository list for nightly scheduled sweeps (`01:30 UTC`).
* `runner/plan_targets.py`: Matrix planner resolving PR gates, pinned dispatches, `SECBOX_TARGET_REPOS`, `agents/targets.yaml`, and `secbox-task` Issues.
* `runner/static_scan.py`: Offline Checkov, Trivy, Bandit, and Semgrep JSON runner + Before/After verifier.
* `runner/runtime_probe.py`: Live container/SPACE microVM runtime assertions (`uid`, `CapEff`, `docker.sock`, egress, `/workspace:ro`) plus Dockerfile/Compose/K8s hardening checks.
* `runner/overnight_runner.py`: Scope-checked remediation runner with worktrees, `--verify-fixes`, `--from-issues`, and draft PRs.
* `runner/cyber_range.py`: Detection Rule & Sandbox Self-Test runner verifying `rules/` across Cloud, Container, and AI tracks against `labs/vulnerable-stack/`.
* `runner/sarif_export.py`: Converts runner and action findings into SARIF 2.1.0.
* `sandboxes/sandbox_ctl.py`: Hardened Docker (`--cap-drop=ALL`, `--network none`, `/rules:ro`), Perplexity SPACE Firecracker (`--backend space`), and Incus sandbox wrapper.
* `sandboxes/space_client.py`: Stdlib HTTP/SSE client for `perplexityai/SPACE` (`/v1/sandboxes`, `:suspend`, `:wake`, `/v1/sandboxes/{id}/sessions`, `/v1/operations/{id}`).
* `rules/`: Shared Checkov, Semgrep, Falco, and YARA Detection-as-Code packs.
* `.github/workflows/cyber-audit.yml`: PR gate, pinned target repo audit, and nightly Issue consumer.
* `.github/workflows/cyber-range.yml`: Scheduled Detection Rule & Sandbox Self-Test workflow.
* `docs/chatgpt-dot-openapi.yaml`: Optional OpenAPI 3.1.0 spec for mobile triggering via ChatGPT Custom GPT (`SecBox Dot`).
