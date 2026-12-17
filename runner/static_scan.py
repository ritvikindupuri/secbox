#!/usr/bin/env python3
"""Deterministic offline static scanner and Before/After fix verifier.

Runs Checkov (+ custom rules), Trivy (config + secrets/misconfig), Bandit, and
offline Semgrep rules inside hardened `--network none` Docker sandboxes and
parses JSON tool output for exact Before vs. After remediation verification.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

INFRA_DIR = Path(__file__).resolve().parent.parent
DEFAULT_RULES_DIR = INFRA_DIR / "rules"
SANDBOX_IMAGE = "cyber-toolbox:latest"
DEFAULT_SELF_PATHS = ("runner", "sandboxes", "docker", ".github", "rules")


def _extract_json(raw: str) -> Any:
    """Parse first valid JSON object or array from CLI output, ignoring noise before/after."""
    text = raw.strip()
    if not text:
        return None
    decoder = json.JSONDecoder()
    for idx, ch in enumerate(text):
        if ch in ("{", "["):
            try:
                obj, _ = decoder.raw_decode(text[idx:])
                return obj
            except json.JSONDecodeError:
                continue
    return None


def _run_docker_tool(workspace: Path, rules_dir: Path, inner_cmd: str, dry_run: bool = False) -> str:
    cmd = [
        "docker",
        "run",
        "--rm",
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges:true",
        "--pids-limit=256",
        "--memory=2g",
        "--cpus=2",
        "--tmpfs",
        "/tmp:rw,noexec,nosuid,size=512m",
        "--network",
        "none",
        "-v",
        f"{workspace.resolve()}:/workspace:ro",
    ]
    session_id = os.environ.get("SECBOX_SESSION_ID", "").strip()
    target_label = os.environ.get("SECBOX_TARGET_LABEL", "").strip()
    if session_id:
        cmd.extend(["--label", f"secbox.session={session_id}"])
    if target_label:
        cmd.extend(["--label", f"secbox.target={target_label}"])
    if rules_dir.exists():
        cmd.extend(["-v", f"{rules_dir.resolve()}:/rules:ro"])
    cmd.extend([SANDBOX_IMAGE, "bash", "-lc", inner_cmd])
    if dry_run:
        return ""
    proc = subprocess.run(cmd, text=True, capture_output=True, check=False)
    return (proc.stdout or "") + ("\n" + proc.stderr if proc.stderr else "")


def normalize_target_paths(workspace: Path, raw_paths: str | None, exclude_labs: bool = True) -> list[str]:
    """Normalize comma-separated paths relative to /workspace (excluding labs/ by default)."""
    if not raw_paths or not raw_paths.strip():
        if exclude_labs and workspace.resolve() == INFRA_DIR.resolve():
            return [p for p in DEFAULT_SELF_PATHS if (workspace / p).exists()]
        return ["."]

    selected: list[str] = []
    for item in raw_paths.split(","):
        cleaned = item.strip().strip("/").replace("\\", "/")
        if not cleaned:
            continue
        if exclude_labs and (cleaned == "labs" or cleaned.startswith("labs/")):
            continue
        if cleaned == ".":
            return ["."]
        selected.append(cleaned)
    return selected or ["."]


def _count_checkov(raw: str) -> int:
    data = _extract_json(raw)
    if not data:
        return 0
    blocks = data if isinstance(data, list) else [data]
    return sum(len(b.get("results", {}).get("failed_checks", [])) for b in blocks if isinstance(b, dict))


def _count_trivy(raw: str) -> int:
    data = _extract_json(raw)
    if not isinstance(data, dict):
        return 0
    total = 0
    for result in data.get("Results", []) or []:
        total += len(result.get("Misconfigurations", []) or [])
        total += len(result.get("Secrets", []) or [])
        total += len(result.get("Vulnerabilities", []) or [])
    return total


def _count_bandit(raw: str) -> int:
    data = _extract_json(raw)
    if not isinstance(data, dict):
        return 0
    return len(data.get("results", []) or [])


def _count_semgrep(raw: str) -> int:
    data = _extract_json(raw)
    if not isinstance(data, dict):
        return 0
    return len(data.get("results", []) or [])


def _count_gitleaks(raw: str) -> int:
    data = _extract_json(raw)
    if isinstance(data, list):
        return len(data)
    return 0


def detect_repo_profile(workspace: Path) -> dict[str, Any]:
    """Inspect repository files to infer tech stacks, key files, and optimal DevSecOps role."""
    stacks: set[str] = set()
    domain_scores: dict[str, int] = {"cloud": 0, "container": 0, "ai": 0, "app": 0, "ci": 0}
    key_files: dict[str, list[str]] = {"cloud": [], "container": [], "ai": [], "ci": [], "app": []}

    skip_dirs = {".git", "node_modules", ".venv", "__pycache__", "worktrees", "reports", "dist", "build"}
    if workspace.resolve() == INFRA_DIR.resolve():
        skip_dirs.add("labs")

    def add_key(domain: str, rel_path: str) -> None:
        if len(key_files[domain]) < 8 and rel_path not in key_files[domain]:
            key_files[domain].append(rel_path)

    for path in sorted(workspace.rglob("*")):
        if any(part in skip_dirs for part in path.parts) or not path.is_file():
            continue
        name_l = path.name.lower()
        rel = str(path.relative_to(workspace)).replace("\\", "/")
        rel_l = rel.lower()
        head = ""
        if path.suffix.lower() in {".py", ".ts", ".tsx", ".js", ".yaml", ".yml", ".tf", ".json"}:
            try:
                head = path.read_text(encoding="utf-8", errors="ignore")[:2500].lower()
            except OSError:
                head = ""

        # Cloud / IaC
        if (
            path.suffix in {".tf", ".tfvars", ".bicep"}
            or "iam" in name_l
            or "terraform" in rel_l
            or "checkov" in rel_l
            or "aws_iam" in head
            or "awstemplateformatversion" in head
        ):
            stacks.add("cloud")
            domain_scores["cloud"] += 2 if path.suffix in {".tf", ".bicep"} else 1
            add_key("cloud", rel)

        # Containers / Kubernetes
        if (
            name_l.startswith("dockerfile")
            or name_l == "containerfile"
            or "docker-compose" in name_l
            or "k8s" in rel_l
            or "helm" in rel_l
            or ("apiversion:" in head and "kind:" in head)
            or "docker.sock" in head
        ):
            stacks.add("container")
            domain_scores["container"] += 2 if "dockerfile" in name_l or "apiversion:" in head else 1
            add_key("container", rel)

        # AI / MCP / LLM Agents
        if (
            "mcp" in name_l
            or "agent" in name_l
            or "llm" in name_l
            or any(
                tok in head
                for tok in ("openai", "anthropic", "google.genai", "gemini", "langchain", "modelcontextprotocol", "fastmcp")
            )
        ):
            stacks.add("ai")
            domain_scores["ai"] += 2
            add_key("ai", rel)

        # CI/CD pipelines
        if ".github/workflows/" in rel_l or name_l in {"action.yml", "action.yaml", ".gitlab-ci.yml"}:
            stacks.add("ci")
            domain_scores["ci"] += 1
            add_key("ci", rel)

        # App source / manifests
        if path.suffix in {".py", ".ts", ".tsx", ".js", ".go"} or name_l in {"package.json", "pyproject.toml", "go.mod"}:
            stacks.add("app")
            domain_scores["app"] += 1
            add_key("app", rel)

    specialized = {k: domain_scores[k] for k in ("cloud", "container", "ai") if domain_scores[k] > 0}
    if len(specialized) >= 2:
        # Cross-layer infra/app -> red-team cross-boundary attack surface review
        default_role = "red-team"
    elif "ai" in specialized:
        default_role = "ai-sec"
    elif "cloud" in specialized:
        default_role = "cloud-sec"
    elif "container" in specialized:
        default_role = "container-sec"
    elif "ci" in stacks or "app" in stacks:
        default_role = "red-team"
    else:
        default_role = "red-team"

    return {
        "stacks": sorted(stacks),
        "recommended_role": default_role,
        "scores": domain_scores,
        "key_files": {k: v for k, v in key_files.items() if v},
    }


def _build_top_findings_digest(parsed: dict[str, Any], limit_per_tool: int = 12) -> str:
    """Summarize top deduplicated findings cleanly so LLMs stay within token limits."""
    lines = ["# Deterministic Top Findings Digest", ""]

    def add_section(title: str, rows: list[str]) -> None:
        lines.append(f"## {title} (showing up to {limit_per_tool})")
        if not rows:
            lines.append("- None")
        else:
            seen: set[str] = set()
            for r in rows:
                if r not in seen:
                    seen.add(r)
                    lines.append(f"- {r}")
                if len(seen) >= limit_per_tool:
                    break
        lines.append("")

    # Checkov
    ckv_rows: list[str] = []
    ckv_data = parsed.get("checkov")
    blocks = ckv_data if isinstance(ckv_data, list) else ([ckv_data] if isinstance(ckv_data, dict) else [])
    for b in blocks:
        for f in (b.get("results", {}).get("failed_checks", []) or []):
            ckv_rows.append(f"`{f.get('check_id')}` `{f.get('file_path')}` L{f.get('file_line_range')}: {f.get('check_name')}")
    add_section("Checkov", ckv_rows)

    # Trivy Config & Secrets
    trv_rows: list[str] = []
    for key in ("trivy_config", "trivy_secrets"):
        tdata = parsed.get(key)
        if not isinstance(tdata, dict):
            continue
        for res in tdata.get("Results", []) or []:
            tgt = res.get("Target", "")
            for m in res.get("Misconfigurations", []) or []:
                trv_rows.append(f"`{m.get('ID')}` [{m.get('Severity')}] `{tgt}`: {m.get('Title')}")
            for s in res.get("Secrets", []) or []:
                trv_rows.append(f"`{s.get('RuleID')}` [{s.get('Severity')}] `{tgt}` L{s.get('StartLine')}: {s.get('Title')}")
    add_section("Trivy", trv_rows)

    # Bandit
    bnd_rows: list[str] = []
    bdata = parsed.get("bandit")
    if isinstance(bdata, dict):
        for r in bdata.get("results", []) or []:
            bnd_rows.append(f"`{r.get('test_id')}` [{r.get('issue_severity')}] `{r.get('filename')}` L{r.get('line_number')}: {r.get('issue_text')}")
    add_section("Bandit", bnd_rows)

    # Semgrep
    sg_rows: list[str] = []
    sdata = parsed.get("semgrep")
    if isinstance(sdata, dict):
        for r in sdata.get("results", []) or []:
            ln = (r.get("start") or {}).get("line", "?")
            sg_rows.append(f"`{r.get('check_id')}` `{r.get('path')}` L{ln}")
    add_section("Semgrep", sg_rows)

    # Gitleaks (Git Commit History Secrets, redacted)
    gl_rows: list[str] = []
    gdata = parsed.get("gitleaks")
    if isinstance(gdata, list):
        for r in gdata:
            commit_short = str(r.get("Commit", ""))[:8] or "working-tree"
            gl_rows.append(f"`{r.get('RuleID')}` `{r.get('File')}` L{r.get('StartLine', '?')} (commit `{commit_short}`)")
    add_section("Gitleaks (Commit History)", gl_rows)

    return "\n".join(lines)[:8000]


def run_suite(
    workspace: Path,
    out_dir: Path,
    label: str = "baseline",
    target_paths: str | None = None,
    rules_dir: Path = DEFAULT_RULES_DIR,
    exclude_labs: bool = True,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Run Checkov, Trivy, Bandit, and offline Semgrep rules; return finding counts."""
    out_dir.mkdir(parents=True, exist_ok=True)
    rel_paths = normalize_target_paths(workspace, target_paths, exclude_labs=exclude_labs)
    container_paths = ["/workspace" if p == "." else f"/workspace/{p}" for p in rel_paths]
    joined_paths = " ".join(container_paths)
    checkov_dirs = " ".join(f"-d {p}" for p in container_paths)
    ext_checkov = " --external-checks-dir /rules/checkov" if (rules_dir / "checkov").exists() else ""
    semgrep_cfg = "/rules/semgrep/secbox-ai-mcp.yaml"

    tools: list[tuple[str, str, Any]] = [
        ("checkov", f"checkov {checkov_dirs}{ext_checkov} --output json --soft-fail", _count_checkov),
        ("trivy_config", f"trivy config --format json {container_paths[0]}" if len(container_paths) == 1 else "trivy config --format json /workspace", _count_trivy),
        ("trivy_secrets", f"trivy fs --scanners secret --format json {container_paths[0]}" if len(container_paths) == 1 else "trivy fs --scanners secret --format json /workspace", _count_trivy),
        ("bandit", f"bandit -r {joined_paths} -f json -q || true", _count_bandit),
        ("semgrep", f"semgrep --config {semgrep_cfg} --json --quiet {joined_paths} || true", _count_semgrep),
        (
            "gitleaks",
            "git config --global --add safe.directory /workspace >/dev/null 2>&1 || true; "
            "(gitleaks git --no-banner --redact --report-format json --report-path /tmp/gl.json --exit-code 0 /workspace >/dev/null 2>&1 "
            "|| gitleaks detect --source /workspace --no-banner --redact --report-format json --report-path /tmp/gl.json --exit-code 0 >/dev/null 2>&1 || true); "
            "[ -f /tmp/gl.json ] && cat /tmp/gl.json || echo '[]'",
            _count_gitleaks,
        ),
    ]

    counts: dict[str, int] = {}
    parsed_outputs: dict[str, Any] = {}
    for name, inner_cmd, counter in tools:
        # Respect exclude_labs even for multi-dir trivy scans inside secbox self-audit.
        if name.startswith("trivy") and len(container_paths) > 1 and exclude_labs and workspace.resolve() == INFRA_DIR.resolve():
            inner_cmd = f"{inner_cmd.split(' /workspace')[0]} --skip-dirs /workspace/labs /workspace"
        raw = _run_docker_tool(workspace, rules_dir, inner_cmd, dry_run=dry_run)
        (out_dir / f"{label}-{name}.json").write_text(raw, encoding="utf-8")
        counts[name] = 0 if dry_run else counter(raw)
        parsed_outputs[name] = None if dry_run else _extract_json(raw)

    digest_md = _build_top_findings_digest(parsed_outputs)
    (out_dir / f"{label}-top-findings.md").write_text(digest_md, encoding="utf-8")

    summary = {
        "label": label,
        "workspace": str(workspace),
        "scanned_paths": rel_paths,
        "counts": counts,
        "total_findings": sum(counts.values()),
    }
    (out_dir / f"{label}-counts.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


def compare_scans(before: dict[str, Any], after: dict[str, Any]) -> dict[str, Any]:
    """Compare Before vs. After finding counts and return an objective verification verdict."""
    b_total = int(before.get("total_findings", 0))
    a_total = int(after.get("total_findings", 0))
    delta = a_total - b_total

    if b_total == 0 and a_total == 0:
        verdict = "ALREADY_CLEAN"
    elif b_total > 0 and a_total == 0:
        verdict = "VERIFIED_CLEAN"
    elif a_total < b_total:
        verdict = "VERIFIED_REDUCTION"
    elif a_total == b_total:
        verdict = "NO_CHANGE"
    else:
        verdict = "REGRESSION"

    b_counts = before.get("counts", {})
    a_counts = after.get("counts", {})
    all_keys = sorted(set(b_counts) | set(a_counts))
    breakdown = {
        k: {"before": int(b_counts.get(k, 0)), "after": int(a_counts.get(k, 0))}
        for k in all_keys
    }
    return {
        "verdict": verdict,
        "before_total": b_total,
        "after_total": a_total,
        "delta": delta,
        "breakdown": breakdown,
    }


def format_comparison_markdown(comp: dict[str, Any]) -> str:
    """Render Before vs. After scanner delta as clean Markdown."""
    lines = [
        f"### Verification Verdict: `{comp['verdict']}` (`{comp['before_total']}` -> `{comp['after_total']}`, delta `{comp['delta']:+d}`)",
        "",
        "| Scanner | Before | After | Delta |",
        "| :--- | ---: | ---: | ---: |",
    ]
    for scanner, vals in comp["breakdown"].items():
        d = vals["after"] - vals["before"]
        lines.append(f"| `{scanner}` | {vals['before']} | {vals['after']} | {d:+d} |")
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="SecBox Offline Static Scanner & Before/After Verifier")
    parser.add_argument("--workspace", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, default=INFRA_DIR / "reports")
    parser.add_argument("--label", default="baseline")
    parser.add_argument("--paths", default="")
    parser.add_argument("--compare-with", type=Path, default=None, help="Path to before *-counts.json for delta")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)

    summary = run_suite(
        workspace=args.workspace,
        out_dir=args.out_dir,
        label=args.label,
        target_paths=args.paths,
        dry_run=args.dry_run,
    )
    print(json.dumps(summary, indent=2))

    if args.compare_with and args.compare_with.exists():
        before = json.loads(args.compare_with.read_text(encoding="utf-8"))
        comp = compare_scans(before, summary)
        md = format_comparison_markdown(comp)
        (args.out_dir / f"{args.label}-verification.md").write_text(md, encoding="utf-8")
        print(md)
    return 0


if __name__ == "__main__":
    sys.exit(main())
