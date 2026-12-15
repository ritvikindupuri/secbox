#!/usr/bin/env python3
"""Autonomous 6-Agent Purple-Team Cyber Range runner.

Runs isolated attack-and-defense drills across Cloud, Container, and AI/MCP
domains using labs/vulnerable-stack/ ONLY inside this dedicated training range.
Never mixes training fixtures into production repository audits.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

RUNNER_DIR = Path(__file__).resolve().parent
INFRA_DIR = RUNNER_DIR.parent
if str(RUNNER_DIR) not in sys.path:
    sys.path.insert(0, str(RUNNER_DIR))

from overnight_runner import AGENTS_DOC, build_agent_command, notify_phone
from sarif_export import write_sarif

SANDBOX_CTL = INFRA_DIR / "sandboxes" / "sandbox_ctl.py"
RANGE_REPORTS_DIR = INFRA_DIR / "reports" / "cyber-range"


@dataclass(frozen=True)
class DrillScenario:
    domain: str
    role: str
    lab_subdir: str
    scan_cmd: str
    expected_signals: tuple[tuple[str, tuple[str, ...]], ...]
    hardening_goal: str
    guardrail_cmd: str | None = None


SCENARIOS: tuple[DrillScenario, ...] = (
    DrillScenario(
        domain="cloud",
        role="cloud-sec",
        lab_subdir="labs/vulnerable-stack/terraform",
        scan_cmd="checkov -d /workspace --external-checks-dir /rules/checkov --compact --soft-fail",
        expected_signals=(
            ("public-s3-acl", ("public-read", "CKV_AWS_20", "aws_s3_bucket")),
            ("custom-wildcard-iam-rule", ("SECBOX_CKV_AWS_WILDCARD",)),
            ("open-ssh-ingress", ("CKV_AWS_24", "CKV_AWS_23", "22", "0.0.0.0/0", "aws_security_group")),
        ),
        hardening_goal=(
            "Act as red-team + cloud-sec + blue-team: validate custom Checkov rule SECBOX_CKV_AWS_WILDCARD, "
            "write hardened private-S3 / least-privilege IAM / restricted SSH Terraform inside "
            "reports/cyber-range/patches/cloud/main.tf, and verify via checkov in --network none sandbox."
        ),
    ),
    DrillScenario(
        domain="container",
        role="container-sec",
        lab_subdir="labs/vulnerable-stack/container",
        scan_cmd="trivy config /workspace && checkov -d /workspace --external-checks-dir /rules/checkov --compact --soft-fail",
        expected_signals=(
            ("unpinned-or-root-container", ("DS-0001", "DS-0002", "KSV", "AVD-", "python:latest", "runAsUser")),
            ("custom-dockersock-rule", ("SECBOX_CKV_K8S_DOCKERSOCK", "docker.sock")),
        ),
        guardrail_cmd="id && capsh --print && grep ^CapEff /proc/self/status",
        hardening_goal=(
            "Act as red-team + container-sec + purple-team: validate SECBOX_CKV_K8S_DOCKERSOCK, "
            "confirm offline sandbox drops capabilities (uid=1001, no cap_sys_admin), and write hardened manifests "
            "to reports/cyber-range/patches/container/ plus Falco exception updates in rules/falco/secbox-runtime.yaml."
        ),
    ),
    DrillScenario(
        domain="ai",
        role="ai-sec",
        lab_subdir="labs/vulnerable-stack/ai-mcp",
        scan_cmd="bandit -r /workspace ; semgrep --config /rules/semgrep/secbox-ai-mcp.yaml /workspace ; yara /rules/yara/secbox-ai-egress.yar /workspace",
        expected_signals=(
            ("custom-semgrep-shell-injection", ("secbox.ai.subprocess-shell-true",)),
            ("custom-semgrep-path-traversal", ("secbox.ai.raw-path-join-traversal",)),
            ("custom-yara-secret-leak", ("SecBox_Hardcoded_AI_Or_Cloud_Secret",)),
            ("bandit-secret-check", ("B105", "API_SECRET", "hardcoded_password")),
        ),
        hardening_goal=(
            "Act as red-team + ai-sec + blue-team: validate shared Semgrep & YARA rules catch OS command injection, "
            "path traversal, and hardcoded secrets in /workspace/mock_mcp_server.py; write a verified fix to "
            "reports/cyber-range/patches/ai/mock_mcp_server.py and re-scan offline."
        ),
    ),
)


def _run_sandbox(workspace: Path, cmd: str, dry_run: bool = False) -> tuple[int, str]:
    full_cmd = [
        sys.executable,
        str(SANDBOX_CTL),
        "run-once",
        "--backend",
        "docker",
        "--network",
        "none",
        "--workspace",
        str(workspace),
        "--cmd",
        cmd,
    ]
    if dry_run:
        return 0, f"[dry-run] {' '.join(full_cmd)}"
    proc = subprocess.run(full_cmd, text=True, capture_output=True, check=False)
    output = (proc.stdout or "") + ("\n" + proc.stderr if proc.stderr else "")
    return proc.returncode, output.strip()


def _score_signals(output: str, expected: tuple[tuple[str, tuple[str, ...]], ...]) -> dict[str, bool]:
    lowered = output.lower()
    return {
        signal_name: any(marker.lower() in lowered for marker in markers)
        for signal_name, markers in expected
    }


def _check_guardrail(output: str) -> bool:
    has_uid = "uid=1001" in output
    zero_capeff = re.search(r"(?m)^CapEff:\s*0{16}\s*$", output) is not None
    empty_current = re.search(r"(?m)^Current:\s*=\s*$", output) is not None
    return has_uid and (zero_capeff or empty_current)


def _run_agent_drill(scenario: DrillScenario, scan_output: str, agent: str, dry_run: bool) -> tuple[str, str]:
    prompt = (
        f"You are running a 6-agent Purple-Team Cyber Range drill (`{scenario.domain}` domain, primary role `{scenario.role}`).\n"
        f"Follow `{AGENTS_DOC}` strictly.\n"
        f"Lab directory: `{INFRA_DIR / scenario.lab_subdir}` (training range only).\n\n"
        f"Objective:\n{scenario.hardening_goal}\n\n"
        f"Sandbox baseline output:\n```\n{scan_output[:6000]}\n```\n\n"
        "Return a concise training drill report covering: Attack Path Validated, Fixes Generated, "
        "Detection Rules Proposed, and Verification Result."
    )
    cmd = build_agent_command(agent, prompt)
    if dry_run:
        return "dry-run", f"[dry-run] Would invoke `{' '.join(cmd[:2])} <drill-prompt>`"
    if shutil.which(cmd[0]) is None:
        return "skipped", f"Agent CLI `{cmd[0]}` not installed; deterministic drill completed."

    timeout_sec = int(os.environ.get("TASK_TIMEOUT_SEC", "900"))
    try:
        proc = subprocess.run(cmd, cwd=str(INFRA_DIR), text=True, capture_output=True, timeout=timeout_sec)
        status = "done" if proc.returncode == 0 else "failed"
        out = (proc.stdout or proc.stderr or "").strip()
        return status, out
    except subprocess.TimeoutExpired:
        return "timeout", f"Agent drill timed out after {timeout_sec}s."


def run_range(
    domain: str = "all",
    mode: str = "full-agent-drill",
    agent: str = "gemini",
    dry_run: bool = False,
) -> dict[str, Any]:
    RANGE_REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    selected = [s for s in SCENARIOS if domain == "all" or s.domain == domain]

    drill_results: list[dict[str, Any]] = []
    sarif_items: list[dict[str, Any]] = []
    total_signals = 0
    detected_signals = 0

    for scenario in selected:
        lab_dir = INFRA_DIR / scenario.lab_subdir
        _, scan_out = _run_sandbox(lab_dir, scenario.scan_cmd, dry_run=dry_run)
        signal_hits = _score_signals(scan_out, scenario.expected_signals) if not dry_run else {
            name: False for name, _ in scenario.expected_signals
        }
        total_signals += len(signal_hits)
        detected_signals += sum(1 for hit in signal_hits.values() if hit)

        guardrail_ok: bool | None = None
        guardrail_out = ""
        if scenario.guardrail_cmd:
            _, guardrail_out = _run_sandbox(lab_dir, scenario.guardrail_cmd, dry_run=dry_run)
            guardrail_ok = None if dry_run else _check_guardrail(guardrail_out)

        agent_status = "deterministic-only"
        agent_out = "Deterministic baseline checks only (`mode=deterministic-only`)."
        if mode == "full-agent-drill":
            agent_status, agent_out = _run_agent_drill(scenario, scan_out, agent=agent, dry_run=dry_run)

        report_rel = f"reports/cyber-range/drill-{scenario.domain}.md"
        report_md = (
            f"# Cyber Range Drill: {scenario.domain.upper()} (`{scenario.role}`)\n\n"
            f"- **Timestamp:** `{datetime.now(timezone.utc).isoformat()}`\n"
            f"- **Lab Target:** `{scenario.lab_subdir}`\n"
            f"- **Detection Hits:** `{sum(signal_hits.values())}/{len(signal_hits)}`\n"
            + (f"- **Sandbox Guardrail Verified:** `{guardrail_ok}`\n" if guardrail_ok is not None else "")
            + f"- **Agent Drill Status:** `{agent_status}`\n\n"
            f"## Signal Matrix\n\n"
            + "\n".join(f"- `{k}`: `{'DETECTED' if v else 'MISSED'}`" for k, v in signal_hits.items())
            + f"\n\n## Deterministic Scanner Output\n\n```\n{scan_out}\n```\n"
            + (f"\n## Guardrail Verification (`{scenario.guardrail_cmd}`)\n\n```\n{guardrail_out}\n```\n" if guardrail_out else "")
            + f"\n## 6-Agent Remediation & Detection Output\n\n{agent_out}\n"
        )
        (INFRA_DIR / report_rel).write_text(report_md, encoding="utf-8")

        passed_all = all(signal_hits.values()) and (guardrail_ok is not False)
        sarif_items.append(
            {
                "id": f"cyber-range-{scenario.domain}",
                "role": scenario.role,
                "status": "dry-run" if dry_run else ("done" if passed_all else "failed"),
                "target": scenario.lab_subdir,
                "report_path": report_rel,
            }
        )
        drill_results.append(
            {
                "domain": scenario.domain,
                "role": scenario.role,
                "detected": sum(signal_hits.values()),
                "total": len(signal_hits),
                "signals": signal_hits,
                "guardrail_verified": guardrail_ok,
                "agent_status": agent_status,
                "report_path": report_rel,
            }
        )

    score_pct = round((detected_signals / total_signals) * 100, 1) if total_signals else 0.0
    scorecard = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "domain_filter": domain,
        "mode": mode,
        "dry_run": dry_run,
        "detection_rate_pct": score_pct,
        "detected_signals": detected_signals,
        "total_signals": total_signals,
        "drills": drill_results,
    }
    (RANGE_REPORTS_DIR / "scorecard.json").write_text(json.dumps(scorecard, indent=2), encoding="utf-8")

    lines = [
        "# SecBox 6-Agent Cyber Range Scorecard",
        "",
        f"- **Generated (UTC):** `{scorecard['generated_at']}`",
        f"- **Mode:** `{mode}` (`dry_run={dry_run}`)",
        f"- **Overall Detection Coverage:** `{detected_signals}/{total_signals}` (`{score_pct}%`)",
        "",
        "| Domain | Role | Signals Detected | Guardrail Check | Agent Status | Report |",
        "| :--- | :--- | :--- | :--- | :--- | :--- |",
    ]
    for item in drill_results:
        guard = "N/A" if item["guardrail_verified"] is None else ("PASS" if item["guardrail_verified"] else "FAIL")
        lines.append(
            f"| `{item['domain']}` | `{item['role']}` | `{item['detected']}/{item['total']}` | "
            f"`{guard}` | `{item['agent_status']}` | `{item['report_path']}` |"
        )

    scorecard_md = "\n".join(lines) + "\n"
    (RANGE_REPORTS_DIR / "scorecard.md").write_text(scorecard_md, encoding="utf-8")
    write_sarif(sarif_items, RANGE_REPORTS_DIR / "latest.sarif")
    print(scorecard_md)

    if not dry_run:
        notify_phone(
            "SecBox Cyber Range Scorecard",
            f"Detection coverage: {detected_signals}/{total_signals} ({score_pct}%) across domain={domain}.",
        )
    return scorecard


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="SecBox Autonomous 6-Agent Cyber Range Runner")
    parser.add_argument("--domain", default="all", choices=["all", "cloud", "container", "ai"])
    parser.add_argument("--mode", default="full-agent-drill", choices=["full-agent-drill", "deterministic-only"])
    parser.add_argument("--agent", default="gemini", choices=["gemini", "agy"])
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)
    run_range(domain=args.domain, mode=args.mode, agent=args.agent, dry_run=args.dry_run)
    return 0


if __name__ == "__main__":
    sys.exit(main())
