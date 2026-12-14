"""Optional $0-idle x86_64 & GPU burst runner via Modal ($30/mo free Starter tier).

Only runs when invoked; costs $0 when idle. Requires `modal token new`.
Examples:
  modal run sandboxes/modal_burst.py --cmd "uname -a && python3 --version"
  modal run sandboxes/modal_burst.py --gpu T4 --cmd "nvidia-smi && hashcat --version"
"""

from __future__ import annotations

import subprocess
import modal

app = modal.App("cyber-agent-burst")

cyber_image = (
    modal.Image.debian_slim(python_version="3.11")
    .apt_install("nmap", "hashcat", "john", "yara", "binutils", "git", "curl", "jq")
    .pip_install("httpx", "pyyaml", "cryptography", "scapy", "semgrep")
)


def _exec_shell(cmd: str) -> dict[str, object]:
    proc = subprocess.run(["bash", "-lc", cmd], text=True, capture_output=True)
    return {
        "returncode": proc.returncode,
        "stdout": proc.stdout,
        "stderr": proc.stderr,
    }


@app.function(image=cyber_image, timeout=1800)
def run_cpu(cmd: str) -> dict[str, object]:
    """Run an isolated x86_64 cyber command on Modal CPU."""
    return _exec_shell(cmd)


@app.function(image=cyber_image, gpu="T4", timeout=1800)
def run_t4(cmd: str) -> dict[str, object]:
    """Run an isolated GPU-accelerated cyber command (e.g. hashcat/LLM eval) on an NVIDIA T4."""
    return _exec_shell(cmd)


@app.local_entrypoint()
def main(cmd: str, gpu: str = "") -> None:
    res = run_t4.remote(cmd) if gpu else run_cpu.remote(cmd)
    if res["stdout"]:
        print(res["stdout"], end="")
    if res["stderr"]:
        print(res["stderr"], end="")
    raise SystemExit(int(res["returncode"]))
