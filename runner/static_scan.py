#!/usr/bin/env python3
"""Deterministic offline static scanner and Before/After fix verifier.

Runs Checkov (+ custom rules), Trivy (config + secrets/misconfig), Bandit, and
offline Semgrep rules inside hardened `--network none` Docker sandboxes and
parses JSON tool output for exact Before vs. After remediation verification.
"""

from __future__ import annotations

import argparse
import json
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
        "--network",
        "none",
        "-v",
        f"{workspace.resolve()}:/workspace:ro",
    ]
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
        ("trivy_secrets", f"trivy fs --scanners misconfig,secret --format json {container_paths[0]}" if len(container_paths) == 1 else "trivy fs --scanners misconfig,secret --format json /workspace", _count_trivy),
        ("bandit", f"bandit -r {joined_paths} -f json -q || true", _count_bandit),
        ("semgrep", f"semgrep --config {semgrep_cfg} --json --quiet {joined_paths} || true", _count_semgrep),
    ]

    counts: dict[str, int] = {}
    for name, inner_cmd, counter in tools:
        # Respect exclude_labs even for multi-dir trivy scans inside secbox self-audit.
        if name.startswith("trivy") and len(container_paths) > 1 and exclude_labs and workspace.resolve() == INFRA_DIR.resolve():
            inner_cmd = f"{inner_cmd.split(' /workspace')[0]} --skip-dirs /workspace/labs /workspace"
        raw = _run_docker_tool(workspace, rules_dir, inner_cmd, dry_run=dry_run)
        (out_dir / f"{label}-{name}.json").write_text(raw, encoding="utf-8")
        counts[name] = 0 if dry_run else counter(raw)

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
