#!/usr/bin/env python3
"""Live container & Firecracker microVM runtime security probe.

Combines structural Dockerfile/Compose/K8s hardening checks with live sandbox
verification (`uid != 0`, `CapEff == 0`, absent `docker.sock`, read-only `/workspace`,
and blocked outbound network egress) across Docker or Perplexity SPACE microVMs.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

INFRA_DIR = Path(__file__).resolve().parent.parent
if str(INFRA_DIR) not in sys.path:
    sys.path.insert(0, str(INFRA_DIR))

from sandboxes.space_client import SpaceClient, SpaceError

SANDBOX_IMAGE = "cyber-toolbox:latest"

LIVE_PROBE_SCRIPT = r"""python3 - <<'PY'
import json, os, socket, subprocess
from pathlib import Path

def _cmd(c):
    p = subprocess.run(c, shell=True, text=True, capture_output=True)
    return (p.stdout or "").strip()

uid = os.getuid()
capsh = _cmd("capsh --print 2>/dev/null || grep CapEff /proc/self/status 2>/dev/null || true")
cap_eff_zero = ("capeff=0000000000000000" in capsh.lower()) or ("0000000000000000" in capsh and "capeff" in capsh.lower()) or ("current:" in capsh.lower() and "current: =" in capsh.lower())
docker_sock_present = Path("/var/run/docker.sock").exists()

egress_blocked = False
try:
    s = socket.create_connection(("192.0.2.1", 443), timeout=1.0)
    s.close()
except OSError:
    egress_blocked = True

workspace_readonly = True
ws = Path("/workspace")
if ws.exists():
    try:
        probe = ws / ".secbox_ro_probe"
        probe.write_text("x", encoding="utf-8")
        probe.unlink(missing_ok=True)
        workspace_readonly = False
    except OSError:
        workspace_readonly = True

print(json.dumps({
    "uid": uid,
    "non_root": uid != 0,
    "cap_eff_zero": cap_eff_zero,
    "docker_sock_absent": not docker_sock_present,
    "egress_blocked": egress_blocked,
    "workspace_readonly": workspace_readonly,
    "kernel_release": os.uname().release,
}))
PY"""


def inspect_container_manifests(workspace: Path) -> list[dict[str, Any]]:
    """Audit Dockerfiles, Compose files, and K8s YAML manifests for container security risks."""
    findings: list[dict[str, Any]] = []
    if not workspace.exists():
        return findings

    skip_dirs = {".git", "node_modules", ".venv", "__pycache__", "reports", "dist"}
    for path in sorted(workspace.rglob("*")):
        if any(p in skip_dirs for p in path.parts) or not path.is_file():
            continue
        name_l = path.name.lower()
        rel = str(path.relative_to(workspace)).replace("\\", "/")
        text = path.read_text(encoding="utf-8", errors="replace")

        if name_l.startswith("dockerfile") or name_l == "containerfile":
            has_user = any(
                re.match(r"^\s*USER\s+\S+", ln, re.I)
                and not re.match(r"^\s*USER\s+(?:root|0)\b", ln, re.I)
                for ln in text.splitlines()
            )
            if not has_user:
                findings.append({"file": rel, "severity": "HIGH", "rule": "CONTAINER_NO_NONROOT_USER", "detail": "Dockerfile lacks a non-root USER instruction."})
            if re.search(r"^\s*FROM\s+\S+:latest\b", text, re.I | re.M):
                findings.append({"file": rel, "severity": "MEDIUM", "rule": "CONTAINER_UNPINNED_LATEST_TAG", "detail": "Base image uses mutable :latest tag."})
            if re.search(r"(curl|wget)[^\n]*\|\s*(sh|bash)\b", text, re.I):
                findings.append({"file": rel, "severity": "HIGH", "rule": "CONTAINER_PIPE_TO_SHELL", "detail": "Remote script piped directly to shell during image build."})

        if name_l.endswith((".yml", ".yaml")) and (
            "docker-compose" in name_l or "apiversion:" in text.lower()
        ):
            if "docker.sock" in text:
                findings.append({"file": rel, "severity": "CRITICAL", "rule": "CONTAINER_DOCKER_SOCK_MOUNT", "detail": "Mounts /var/run/docker.sock inside container."})
            if re.search(r"privileged:\s*true", text, re.I):
                findings.append({"file": rel, "severity": "CRITICAL", "rule": "CONTAINER_PRIVILEGED_MODE", "detail": "Enables privileged: true container execution."})
            if re.search(r"hostNetwork:\s*true|hostPID:\s*true", text, re.I):
                findings.append({"file": rel, "severity": "HIGH", "rule": "CONTAINER_HOST_NAMESPACE", "detail": "Shares hostNetwork or hostPID namespace."})

    return findings


def _parse_probe_json(raw: str) -> dict[str, Any]:
    for line in reversed(raw.splitlines()):
        s = line.strip()
        if s.startswith("{") and s.endswith("}"):
            try:
                parsed = json.loads(s)
                if isinstance(parsed, dict):
                    return parsed
            except json.JSONDecodeError:
                continue
    return {}


def run_runtime_probe(
    workspace: Path,
    out_dir: Path,
    backend: str = "docker",
    dry_run: bool = False,
) -> dict[str, Any]:
    """Run container manifest checks + live runtime isolation probe under docker or SPACE."""
    out_dir.mkdir(parents=True, exist_ok=True)
    manifest_findings = inspect_container_manifests(workspace)

    runtime_checks: dict[str, Any] = {}
    probe_status = "dry-run" if dry_run else "skipped"
    probe_error = ""

    if not dry_run:
        if backend == "space":
            space_url = os.environ.get("SPACE_API_URL", "").strip()
            if not space_url:
                probe_status = "unavailable"
                probe_error = "SPACE_API_URL is unset; configure SPACE_API_URL & SPACE_API_TOKEN for Firecracker microVMs."
            else:
                sbx_name = f"secbox-probe-{uuid.uuid4().hex[:8]}"
                client = SpaceClient(space_url)
                sbx_id = ""
                try:
                    template = os.environ.get("SPACE_TEMPLATE", SANDBOX_IMAGE)
                    sbx = client.create_sandbox(template=template, name=sbx_name)
                    sbx_id = str(sbx.get("id") or sbx.get("sandbox_id") or sbx_name)
                    rc, stdout, stderr = client.exec_command(sbx_id, LIVE_PROBE_SCRIPT)
                    runtime_checks = _parse_probe_json(stdout)
                    probe_status = "passed" if (rc == 0 and runtime_checks) else "failed"
                    if stderr and probe_status != "passed":
                        probe_error = stderr[:400]
                except SpaceError as exc:
                    probe_status = "error"
                    probe_error = str(exc)
                finally:
                    if sbx_id:
                        try:
                            client.delete_sandbox(sbx_id)
                        except SpaceError:
                            pass
        else:
            cmd = [
                "docker",
                "run",
                "--rm",
                "--cap-drop=ALL",
                "--security-opt=no-new-privileges:true",
                "--pids-limit=128",
                "--memory=512m",
                "--cpus=1",
                "--network",
                "none",
                "-v",
                f"{workspace.resolve()}:/workspace:ro",
                SANDBOX_IMAGE,
                "bash",
                "-lc",
                LIVE_PROBE_SCRIPT,
            ]
            session_id = os.environ.get("SECBOX_SESSION_ID", "").strip()
            if session_id:
                cmd[4:4] = ["--label", f"secbox.session={session_id}"]
            proc = subprocess.run(cmd, text=True, capture_output=True, check=False)
            runtime_checks = _parse_probe_json(proc.stdout or "")
            probe_status = "passed" if (proc.returncode == 0 and runtime_checks) else "failed"
            if probe_status != "passed":
                probe_error = (proc.stderr or proc.stdout or "")[:400]

    report = {
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "backend": backend,
        "workspace": str(workspace),
        "probe_status": probe_status,
        "probe_error": probe_error,
        "runtime_checks": runtime_checks,
        "manifest_findings": manifest_findings,
    }
    (out_dir / "runtime-probe.json").write_text(json.dumps(report, indent=2), encoding="utf-8")

    lines = [
        "# Container Runtime & Hardening Probe",
        "",
        f"- **Backend:** `{backend}`",
        f"- **Probe Status:** `{probe_status}`",
        f"- **Container Manifest Findings:** `{len(manifest_findings)}`",
    ]
    if probe_error:
        lines.append(f"- **Probe Note:** `{probe_error}`")
    if runtime_checks:
        lines.extend(
            [
                "",
                "## Live Sandbox Isolation Assertions",
                "",
                f"- Non-root UID (`{runtime_checks.get('uid')}`): `{runtime_checks.get('non_root')}`",
                f"- Zero Effective Capabilities (`CapEff=0`): `{runtime_checks.get('cap_eff_zero')}`",
                f"- Docker Socket Absent: `{runtime_checks.get('docker_sock_absent')}`",
                f"- Egress Blocked (`--network none` / policy): `{runtime_checks.get('egress_blocked')}`",
                f"- Read-Only `/workspace`: `{runtime_checks.get('workspace_readonly')}`",
                f"- Guest Kernel: `{runtime_checks.get('kernel_release')}`",
            ]
        )
    if manifest_findings:
        lines.extend(["", "## Container Manifest Hardening Findings", ""])
        for item in manifest_findings[:15]:
            lines.append(f"- **[{item['severity']}]** `{item['file']}` (`{item['rule']}`): {item['detail']}")

    (out_dir / "runtime-probe.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    return report


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="SecBox Container Runtime & SPACE MicroVM Probe")
    parser.add_argument("--workspace", type=Path, required=True)
    parser.add_argument("--out-dir", type=Path, default=INFRA_DIR / "reports")
    parser.add_argument("--backend", default="docker", choices=["docker", "space"])
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args(argv)
    report = run_runtime_probe(args.workspace, args.out_dir, backend=args.backend, dry_run=args.dry_run)
    print(json.dumps(report, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
