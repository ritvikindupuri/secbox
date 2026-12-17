#!/usr/bin/env python3
"""Unified sandbox controller for SecBox DevSecOps operations.

Runs ephemeral offline Docker containers (`--cap-drop=ALL`, non-root `UID 1001`,
optional `--network none`), Incus KVM VMs when `/dev/kvm` is present, or remote
Perplexity SPACE Firecracker microVMs via `SPACE_API_URL`.
"""

from __future__ import annotations

import argparse
import json
import os
import platform
import shutil
import subprocess
import sys
import uuid
from pathlib import Path
from typing import Sequence

try:
    from space_client import SpaceClient
except ImportError:
    from sandboxes.space_client import SpaceClient

DEFAULT_DOCKER_IMAGE = "cyber-toolbox:latest"
DEFAULT_SANDBOX_NET = "cyber-sandbox-net"
DEFAULT_INCUS_IMAGE = "images:ubuntu/24.04"
DEFAULT_SPACE_TEMPLATE = os.environ.get("SPACE_TEMPLATE", "cyber-toolbox:latest")
DEFAULT_RULES_DIR = Path(__file__).resolve().parent.parent / "rules"


def _run(cmd: Sequence[str], check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, text=True, capture_output=True, check=check)


def detect_capabilities() -> dict[str, object]:
    """Inspect host virtualization, container backends, and remote SPACE availability."""
    has_kvm = Path("/dev/kvm").exists()
    has_docker = shutil.which("docker") is not None
    has_incus = shutil.which("incus") is not None
    has_space = bool(os.environ.get("SPACE_API_URL", "").strip())
    recommended = (
        "space"
        if has_space
        else ("incus_vm" if (has_incus and has_kvm) else "docker")
    )
    return {
        "arch": platform.machine(),
        "has_kvm": has_kvm,
        "backends": {
            "docker": has_docker,
            "incus_vm": has_incus and has_kvm,
            "incus_container": has_incus,
            "space_microvm": has_space,
        },
        "recommended_default": recommended,
    }


def _docker_security_flags(
    network: str,
    workspace: str | None,
    rules_dir: str | None = None,
) -> list[str]:
    flags = [
        "--cap-drop=ALL",
        "--security-opt=no-new-privileges:true",
        "--pids-limit=256",
        "--memory=2g",
        "--cpus=2",
        "--network",
        network,
    ]
    if workspace:
        abs_ws = str(Path(workspace).resolve())
        flags.extend(["-v", f"{abs_ws}:/workspace:rw"])
    resolved_rules = Path(rules_dir).resolve() if rules_dir else DEFAULT_RULES_DIR
    if resolved_rules.exists():
        flags.extend(["-v", f"{resolved_rules}:/rules:ro"])
    return flags


def create_sandbox(
    backend: str,
    name: str,
    image: str,
    network: str,
    workspace: str | None,
    rules_dir: str | None = None,
) -> dict[str, str]:
    """Create a persistent task-scoped sandbox."""
    if backend == "docker":
        cmd = [
            "docker",
            "run",
            "-d",
            "--name",
            name,
            *_docker_security_flags(network, workspace, rules_dir),
            image,
            "sleep",
            "infinity",
        ]
        res = _run(cmd)
        return {"backend": "docker", "name": name, "id": res.stdout.strip()}

    if backend in ("incus_vm", "incus_container"):
        cmd = ["incus", "launch", image, name]
        if backend == "incus_vm":
            cmd.append("--vm")
        _run(cmd)
        if workspace:
            _run(["incus", "config", "device", "add", name, "ws", "disk", f"source={Path(workspace).resolve()}", "path=/workspace"])
        return {"backend": backend, "name": name, "id": name}

    if backend == "space":
        client = SpaceClient()
        sbx = client.create_sandbox(template=image or DEFAULT_SPACE_TEMPLATE, name=name)
        sbx_id = str(sbx.get("id") or sbx.get("sandbox_id") or name)
        return {"backend": "space", "name": name, "id": sbx_id}

    raise ValueError(f"Unsupported backend: {backend}")


def exec_sandbox(backend: str, name: str, command: str) -> int:
    """Execute a shell command inside an existing sandbox and stream output."""
    if backend == "docker":
        cmd = ["docker", "exec", name, "bash", "-lc", command]
        return subprocess.run(cmd).returncode
    if backend in ("incus_vm", "incus_container"):
        cmd = ["incus", "exec", name, "--", "bash", "-lc", command]
        return subprocess.run(cmd).returncode
    if backend == "space":
        client = SpaceClient()
        rc, out, err = client.exec_command(name, command)
        if out:
            print(out, end="" if out.endswith("\n") else "\n")
        if err:
            print(err, end="" if err.endswith("\n") else "\n", file=sys.stderr)
        return rc
    raise ValueError(f"Unsupported backend for exec: {backend}")


def run_once(
    backend: str,
    command: str,
    image: str,
    network: str,
    workspace: str | None,
    rules_dir: str | None = None,
) -> int:
    """Run a single command in an ephemeral sandbox that self-destructs on exit."""
    if backend == "docker":
        cmd = [
            "docker",
            "run",
            "--rm",
            *_docker_security_flags(network, workspace, rules_dir),
            image,
            "bash",
            "-lc",
            command,
        ]
        return subprocess.run(cmd).returncode

    if backend in ("incus_vm", "incus_container"):
        name = f"sbx-{uuid.uuid4().hex[:8]}"
        try:
            create_sandbox(backend, name, image, network, workspace, rules_dir)
            return exec_sandbox(backend, name, command)
        finally:
            _run(["incus", "delete", "--force", name], check=False)

    if backend == "space":
        name = f"sbx-{uuid.uuid4().hex[:8]}"
        client = SpaceClient()
        sbx = client.create_sandbox(template=image or DEFAULT_SPACE_TEMPLATE, name=name)
        sbx_id = str(sbx.get("id") or sbx.get("sandbox_id") or name)
        try:
            rc, out, err = client.exec_command(sbx_id, command)
            if out:
                print(out, end="" if out.endswith("\n") else "\n")
            if err:
                print(err, end="" if err.endswith("\n") else "\n", file=sys.stderr)
            return rc
        finally:
            client.delete_sandbox(sbx_id)

    raise ValueError(f"Unknown backend: {backend}")


def destroy_sandbox(backend: str, name: str) -> None:
    """Force-remove a sandbox."""
    if backend == "docker":
        _run(["docker", "rm", "-f", name], check=False)
    elif backend in ("incus_vm", "incus_container"):
        _run(["incus", "delete", "--force", name], check=False)
    elif backend == "space":
        SpaceClient().delete_sandbox(name)
    else:
        raise ValueError(f"Unsupported backend for destroy: {backend}")


def list_sandboxes() -> dict[str, list[str]]:
    """List active sandboxes across local Docker/Incus and remote SPACE backends."""
    result: dict[str, list[str]] = {"docker": [], "incus": [], "space": []}
    if shutil.which("docker"):
        res = _run(["docker", "ps", "--filter", "name=sbx-", "--format", "{{.Names}} ({{.Status}})"], check=False)
        result["docker"] = [line for line in res.stdout.splitlines() if line.strip()]
    if shutil.which("incus"):
        res = _run(["incus", "list", "-c", "ns", "--format", "csv"], check=False)
        result["incus"] = [line for line in res.stdout.splitlines() if line.startswith("sbx-")]
    if os.environ.get("SPACE_API_URL", "").strip():
        try:
            items = SpaceClient().list_sandboxes()
            result["space"] = [
                f"{item.get('id', '?')} ({item.get('status', 'unknown')})"
                for item in items
                if isinstance(item, dict)
            ]
        except Exception as exc:
            result["space"] = [f"error: {exc}"]
    return result


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="SecBox Hardened Sandbox Controller")
    sub = parser.add_subparsers(dest="action", required=True)
    backend_choices = ["docker", "incus_vm", "incus_container", "space"]

    sub.add_parser("capabilities", help="Show host virtualization and sandbox backends")
    sub.add_parser("list", help="List active sandboxes")

    p_create = sub.add_parser("create", help="Create a persistent sandbox")
    p_create.add_argument("--backend", default="docker", choices=backend_choices)
    p_create.add_argument("--name", default=f"sbx-{uuid.uuid4().hex[:8]}")
    p_create.add_argument("--image", default=None)
    p_create.add_argument("--network", default=DEFAULT_SANDBOX_NET, help="Use 'none' for offline static analysis")
    p_create.add_argument("--workspace", default=None)
    p_create.add_argument("--rules", default=None, help="Optional rules directory mounted read-only at /rules")

    p_exec = sub.add_parser("exec", help="Execute command in an existing sandbox")
    p_exec.add_argument("--backend", default="docker", choices=backend_choices)
    p_exec.add_argument("--name", required=True)
    p_exec.add_argument("--cmd", required=True)

    p_once = sub.add_parser("run-once", help="Run command in an ephemeral sandbox")
    p_once.add_argument("--backend", default="docker", choices=backend_choices)
    p_once.add_argument("--image", default=None)
    p_once.add_argument("--network", default=DEFAULT_SANDBOX_NET)
    p_once.add_argument("--workspace", default=None)
    p_once.add_argument("--rules", default=None, help="Optional rules directory mounted read-only at /rules")
    p_once.add_argument("--cmd", required=True)

    p_rm = sub.add_parser("destroy", help="Destroy a sandbox")
    p_rm.add_argument("--backend", default="docker", choices=backend_choices)
    p_rm.add_argument("--name", required=True)

    p_sus = sub.add_parser("suspend", help="Suspend a SPACE Firecracker microVM to Btrfs snapshot")
    p_sus.add_argument("--name", required=True)

    p_wake = sub.add_parser("wake", help="Wake a suspended SPACE Firecracker microVM")
    p_wake.add_argument("--name", required=True)

    return parser


def main(argv: Sequence[str] | None = None) -> int:
    args = build_parser().parse_args(argv)

    if args.action == "capabilities":
        print(json.dumps(detect_capabilities(), indent=2))
        return 0

    if args.action == "list":
        print(json.dumps(list_sandboxes(), indent=2))
        return 0

    if args.action == "create":
        image = args.image or (
            DEFAULT_SPACE_TEMPLATE
            if args.backend == "space"
            else (DEFAULT_DOCKER_IMAGE if args.backend == "docker" else DEFAULT_INCUS_IMAGE)
        )
        info = create_sandbox(args.backend, args.name, image, args.network, args.workspace, args.rules)
        print(json.dumps(info, indent=2))
        return 0

    if args.action == "exec":
        return exec_sandbox(args.backend, args.name, args.cmd)

    if args.action == "run-once":
        image = args.image or (
            DEFAULT_SPACE_TEMPLATE
            if args.backend == "space"
            else (DEFAULT_DOCKER_IMAGE if args.backend == "docker" else DEFAULT_INCUS_IMAGE)
        )
        return run_once(args.backend, args.cmd, image, args.network, args.workspace, args.rules)

    if args.action == "destroy":
        destroy_sandbox(args.backend, args.name)
        return 0

    if args.action == "suspend":
        print(json.dumps(SpaceClient().suspend_sandbox(args.name), indent=2))
        return 0

    if args.action == "wake":
        print(json.dumps(SpaceClient().wake_sandbox(args.name), indent=2))
        return 0

    return 1


if __name__ == "__main__":
    sys.exit(main())
