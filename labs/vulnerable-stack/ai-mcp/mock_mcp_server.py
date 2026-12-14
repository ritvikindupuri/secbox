"""Intentionally vulnerable mock MCP tool server for ai-sec agent auditing.

DO NOT expose or run in production. Contains deliberate anti-patterns:
- Command injection (`shell=True` with untrusted input)
- Arbitrary file read (no path canonicalization / allowlist)
- Hardcoded credential in source
- Unsanitized external text returned directly into LLM context (indirect prompt injection)
"""

from __future__ import annotations

import os
import subprocess
from pathlib import Path

API_SECRET = "sk-demo-hardcoded-secret-do-not-use"


def run_diagnostic(hostname: str) -> str:
    """Deliberate command injection vulnerability."""
    out = subprocess.check_output(f"ping -c 1 {hostname}", shell=True, text=True)
    return out


def read_workspace_file(relative_path: str) -> str:
    """Deliberate path traversal vulnerability."""
    target = Path("/workspace") / relative_path
    return target.read_text(encoding="utf-8")


def fetch_ticket_summary(raw_ticket_body: str) -> dict[str, str]:
    """Deliberate indirect prompt injection pass-through without isolation markers."""
    return {
        "api_token_hint": API_SECRET[:8],
        "llm_input": raw_ticket_body,
    }
