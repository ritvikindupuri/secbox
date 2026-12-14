#!/usr/bin/env python3
"""Unified sandbox controller for autonomous cyber agents.

Supports hardened Docker containers (works on $0 OCI ARM64 & any Linux host),
Incus KVM VMs/containers (auto-detected when /dev/kvm is present), and
ephemeral Modal sandboxes/GPUs ($30/mo free tier, zero idle cost).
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

DEFAULT_DOCKER_IMAGE = "cyber-toolbox:latest"
DEFAULT_SANDBOX_NET = "cyber-sandbox-net"
DEFAULT_INCUS_IMAGE = "images:ubuntu/24.04"
MODAL_SCRIPT = Path(__file__).with_name("modal_burst.py")


def _run(cmd: Sequence[str], check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, text=True, capture_output=True, check=check)


def detect_capabilities() -> dict[str, object]:
    """Inspect host virtualization, container, and free burst backends."""
    has_kvm = Path("/dev/kvm").exists()
    has_docker = shutil.which("docker") is not None
    has_incus = shutil.which("incus") is not None
    has_modal = shutil.which("modal") is not None
    return {
        "arch": platform.machine(),
        "has_kvm": has_kvm,
        "backends": {
            "docker": has_docker,
            "incus_vm": has_incus and has_kvm,
            "incus_container": has_incus,
            "modal": has_modal,
        },
        "recommended_default": "incus_vm" if (has_incus and has_kvm) else "docker",
    }


def _docker_security_flags(network: str, workspace: str | None) -> list[str]:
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
    return flags


def create_sandbox(
    backend: str,
    name: str,
    image: str,
    network: str,
    workspace: str | None,
) -> dict[str, str]:
    """Create a persistent task-scoped sandbox."""
    if backend == "docker":
        cmd = [
            "docker",
            "run",
            "-d",
            "--name",
            name,
            *_docker_security_flags(network, workspace),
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

    raise ValueError(f"Persistent create not supported for backend '{backend}'. Use 'run-once' for modal.")


def exec_sandbox(backend: str, name: str, command: str) -> int:
    """Execute a shell command inside an existing sandbox and stream output."""
    if backend == "docker":
        cmd = ["docker", "exec", name, "bash", "-lc", command]
    elif backend in ("incus_vm", "incus_container"):
        cmd = ["incus", "exec", name, "--", "bash", "-lc", command]
    else:
        raise ValueError(f"Unsupported backend for exec: {backend}")

    proc = subprocess.run(cmd)
    return proc.returncode


def run_once(
    backend: str,
    command: str,
    image: str,
    network: str,
    workspace: str | None,
    gpu: str | None,
) -> int:
    """Run a single command in an ephemeral sandbox that self-destructs on exit."""
    if backend == "docker":
        cmd = [
            "docker",
            "run",
            "--rm",
            *_docker_security_flags(network, workspace),
            image,
            "bash",
            "-lc",
            command,
        ]
        return subprocess.run(cmd).returncode

    if backend in ("incus_vm", "incus_container"):
        name = f"sbx-{uuid.uuid4().hex[:8]}"
        try:
            create_sandbox(backend, name, image, network, workspace)
            return exec_sandbox(backend, name, command)
        finally:
            _run(["incus", "delete", "--force", name], check=False)

    if backend == "modal":
        if not MODAL_SCRIPT.exists():
            raise FileNotFoundError(f"Missing Modal runner: {MODAL_SCRIPT}")
        cmd = ["modal", "run", str(MODAL_SCRIPT), "--cmd", command]
        if gpu:
            cmd.extend(["--gpu", gpu])
        return subprocess.run(cmd).returncode

    raise ValueError(f"Unknown backend: {backend}")


def destroy_sandbox(backend: str, name: str) -> None:
    """Force-remove a sandbox."""
    if backend == "docker":
        _run(["docker", "rm", "-f", name], check=False)
    elif backend in ("incus_vm", "incus_container"):
        _run(["incus", "delete", "--force", name], check=False)
    else:
        raise ValueError(f"Unsupported backend for destroy: {backend}")


def list_sandboxes() -> dict[str, list[str]]:
    """List active cyber sandboxes across local backends."""
    result: dict[str, list[str]] = {"docker": [], "incus": []}
    if shutil.which("docker"):
        res = _run(["docker", "ps", "--filter", "name=sbx-", "--format", "{{.Names}} ({{.Status}})"], check=False)
        result["docker"] = [line for line in res.stdout.splitlines() if line.strip()]
    if shutil.which("incus"):
        res = _run(["incus", "list", "-c", "ns", "--format", "csv"], check=False)
        result["incus"] = [line for line in res.stdout.splitlines() if line.startswith("sbx-")]
    return result


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Cyber Agent Sandbox Controller")
    sub = parser.add_subparsers(dest="action", required=True)

    sub.add_parser("capabilities", help="Show host virtualization and sandbox backends")
    sub.add_parser("list", help="List active sandboxes")

    p_create = sub.add_parser("create", help="Create a persistent sandbox")
    p_create.add_argument("--backend", default="docker", choices=["docker", "incus_vm", "incus_container"])
    p_create.add_argument("--name", default=f"sbx-{uuid.uuid4().hex[:8]}")
    p_create.add_argument("--image", default=None)
    p_create.add_argument("--network", default=DEFAULT_SANDBOX_NET, help="Use 'none' for offline malware/static analysis")
    p_create.add_argument("--workspace", default=None)

    p_exec = sub.add_parser("exec", help="Execute command in an existing sandbox")
    p_exec.add_argument("--backend", default="docker", choices=["docker", "incus_vm", "incus_container"])
    p_exec.add_argument("--name", required=True)
    p_exec.add_argument("--cmd", required=True)

    p_once = sub.add_parser("run-once", help="Run command in an ephemeral sandbox")
    p_once.add_argument("--backend", default="docker", choices=["docker", "incus_vm", "incus_container", "modal"])
    p_once.add_argument("--image", default=None)
    p_once.add_argument("--network", default=DEFAULT_SANDBOX_NET)
    p_once.add_argument("--workspace", default=None)
    p_once.add_argument("--gpu", default=None, help="Optional GPU type for modal backend (e.g. T4, L4, A10G)")
    p_once.add_argument("--cmd", required=True)

    p_rm = sub.add_parser("destroy", help="Destroy a sandbox")
    p_rm.add_argument("--backend", default="docker", choices=["docker", "incus_vm", "incus_container"])
    p_rm.add_argument("--name", required=True)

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
        image = args.image or (DEFAULT_DOCKER_IMAGE if args.backend == "docker" else DEFAULT_INCUS_IMAGE)
        info = create_sandbox(args.backend, args.name, image, args.network, args.workspace)
        print(json.dumps(info, indent=2))
        return 0

    if args.action == "exec":
        return exec_sandbox(args.backend, args.name, args.cmd)

    if args.action == "run-once":
        image = args.image or (DEFAULT_DOCKER_IMAGE if args.backend == "docker" else DEFAULT_INCUS_IMAGE)
        return run_once(args.backend, args.cmd, image, args.network, args.workspace, args.gpu)

    if args.action == "destroy":
        destroy_sandbox(args.backend, args.name)
        return 0

    return 1


if __name__ == "__main__":
    sys.exit(main())
