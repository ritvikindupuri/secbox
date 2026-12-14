# Verification & Benchmark Results

This document records the verified local checks, benchmark lab targets, and live cloud CI validation status for **Cyber Agent Infra**.

---

## 1. Benchmark Lab Coverage (`labs/vulnerable-stack/`)

The repository includes an intentionally vulnerable, offline benchmark lab designed to validate **Cloud Security**, **Container Security**, and **AI Security** agent workflows:

| Domain | Benchmark Target | Planted Security Findings | Sandbox Scanner |
| :--- | :--- | :--- | :--- |
| **Cloud Sec** | `labs/vulnerable-stack/terraform/main.tf` | Public S3 bucket (`acl = "public-read"`), wildcard IAM policy (`Action = "*"`, `Resource = "*"`), world-open SSH ingress (`0.0.0.0/0` on port `22`) | `checkov` |
| **Container Sec** | `labs/vulnerable-stack/container/Dockerfile` & `k8s-deployment.yaml` | Unpinned `python:latest` base, root execution (`runAsUser: 0`), `privileged: true`, `hostNetwork: true`, `/var/run/docker.sock` hostPath mount | `trivy config` |
| **AI / MCP Sec** | `labs/vulnerable-stack/ai-mcp/mock_mcp_server.py` | OS command injection (`subprocess.check_output(..., shell=True)`), uncanonicalized path traversal, hardcoded `API_SECRET`, unsanitized indirect prompt-injection pass-through | `bandit` / `semgrep` |

---

## 2. Local Verification Checks

The following automated checks passed cleanly (`exit code 0`) on the current codebase:

* **Python Bytecode Compilation (`py_compile`):**
  * `sandboxes/sandbox_ctl.py` — **Passed**
  * `sandboxes/modal_burst.py` — **Passed**
  * `runner/overnight_runner.py` — **Passed**
  * `runner/sarif_export.py` — **Passed**
* **Configuration Schema Validation:**
  * `.devcontainer/devcontainer.json` (`json.loads`) — **Passed**
  * `.github/workflows/cyber-audit.yml` (`yaml.safe_load`) — **Passed**
* **Sandbox Capability Discovery (`python sandboxes/sandbox_ctl.py capabilities`):**
  * Correctly reported host architecture (`AMD64`), virtualization state (`has_kvm: false`), available backends (`docker: true`), and recommended default (`docker`).
* **End-to-End Runner & SARIF 2.1.0 Dry Run (`python runner/overnight_runner.py --dry-run --worktree --agent claude`):**
  * Validated all 4 tasks in `tasks/backlog.example.yaml` (`cloud-sec-terraform-audit`, `container-sec-k8s-audit`, `ai-sec-mcp-audit`, `blue-team-falco-rules`) against `agents/scope.example.yaml`.
  * Generated valid SARIF 2.1.0 JSON (`$schema: https://json.schemastore.org/sarif-2.1.0.json`, `version: 2.1.0`) at `reports/latest.sarif`.

---

## 3. Cloud CI Validation History

* **Run #1 / Run #2 (`.github/workflows/cyber-audit.yml`):** Caught GitHub Actions startup validation error when `secrets.ANTHROPIC_API_KEY` was referenced inside a step `if:` expression; fixed by passing `ANTHROPIC_API_KEY` through step `env:`.
* **Run #3 ([Actions Run #49368697187](https://github.com/ritvikindupuri/cyber-agent-infra/actions/runs/49368697187)):** Passed workflow validation and triggered `cyber-audit`, failing during `docker build` when `golang:1.23-bookworm` could not satisfy Go module version constraints for latest security tools; updated `docker/Dockerfile.cyber-toolbox` to `golang:bookworm` for current Go toolchain support.

---

## 4. Reproducing Checks Locally

```bash
# 1. Verify Python modules compile cleanly
python3 -m py_compile sandboxes/sandbox_ctl.py sandboxes/modal_burst.py runner/overnight_runner.py runner/sarif_export.py

# 2. Check detected sandbox backends
python3 sandboxes/sandbox_ctl.py capabilities

# 3. Validate scope gating, backlog parsing, and SARIF 2.1.0 generation
python3 runner/overnight_runner.py --dry-run --worktree
```
