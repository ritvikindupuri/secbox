#!/usr/bin/env python3
"""HTTP/SSE client for Perplexity SPACE (Firecracker microVM sandboxes).

Speaks SPACE's `/v1/sandboxes` lifecycle, command sessions, and suspend/wake
snapshot endpoints using Python's standard library (`urllib.request`).
"""

from __future__ import annotations

import json
import os
import time
from typing import Any
from urllib import error as urllib_error
from urllib import request as urllib_request


class SpaceError(RuntimeError):
    """Raised when a SPACE control-plane or data-plane request fails."""


def parse_sse_events(raw_sse: str) -> list[dict[str, Any]]:
    """Parse SSE `data:` frames into structured event dicts or raw text payloads."""
    events: list[dict[str, Any]] = []
    for line in raw_sse.splitlines():
        stripped = line.strip()
        if not stripped.startswith("data:"):
            continue
        payload = stripped[5:].strip()
        if not payload or payload == "[DONE]":
            continue
        try:
            decoded = json.loads(payload)
            if isinstance(decoded, dict):
                events.append(decoded)
            else:
                events.append({"data": decoded})
        except json.JSONDecodeError:
            events.append({"text": payload})
    return events


class SpaceClient:
    """Minimal REST/SSE adapter for self-hosted `perplexityai/SPACE` servers."""

    def __init__(
        self,
        base_url: str | None = None,
        token: str | None = None,
        timeout_sec: int = 30,
    ) -> None:
        raw_url = (base_url or os.environ.get("SPACE_API_URL", "")).strip().rstrip("/")
        if not raw_url:
            raise SpaceError("SPACE_API_URL is not configured.")
        self.base_url = raw_url
        self.token = (token if token is not None else os.environ.get("SPACE_API_TOKEN", "")).strip()
        self.timeout_sec = timeout_sec

    def _request(
        self,
        method: str,
        path: str,
        payload: dict[str, Any] | None = None,
        accept: str = "application/json",
    ) -> Any:
        url = f"{self.base_url}{path}"
        headers = {"Accept": accept, "User-Agent": "secbox-space-ctl"}
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        body = None
        if payload is not None:
            headers["Content-Type"] = "application/json"
            body = json.dumps(payload).encode("utf-8")

        req = urllib_request.Request(url, data=body, headers=headers, method=method)
        try:
            with urllib_request.urlopen(req, timeout=self.timeout_sec) as resp:
                raw = resp.read().decode("utf-8", errors="replace")
        except urllib_error.HTTPError as exc:
            err_body = ""
            try:
                err_body = exc.read().decode("utf-8", errors="replace")[:400]
            except Exception:
                pass
            raise SpaceError(f"SPACE API {method} {path} returned HTTP {exc.code}: {err_body or exc.reason}") from exc
        except urllib_error.URLError as exc:
            raise SpaceError(f"SPACE API {method} {path} unreachable: {exc.reason}") from exc

        if not raw.strip():
            return {}
        if "text/event-stream" in accept:
            return raw
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return {"raw": raw}

    def wait_operation(self, op_id: str, timeout_sec: int = 120) -> dict[str, Any]:
        """Poll `/v1/operations/{id}` until terminal state or timeout."""
        deadline = time.monotonic() + timeout_sec
        while time.monotonic() < deadline:
            op = self._request("GET", f"/v1/operations/{op_id}")
            if not isinstance(op, dict):
                return {}
            status = str(op.get("status", "")).upper()
            done = bool(op.get("done")) or status in {"SUCCEEDED", "COMPLETED", "READY", "FAILED", "ERROR"}
            if done:
                if status in {"FAILED", "ERROR"} or op.get("error"):
                    raise SpaceError(f"SPACE operation {op_id} failed: {op.get('error') or status}")
                return op
            time.sleep(1.0)
        raise SpaceError(f"Timed out waiting for SPACE operation {op_id}.")

    def create_sandbox(
        self,
        template: str,
        name: str | None = None,
        metadata: dict[str, str] | None = None,
    ) -> dict[str, Any]:
        """Provision a Firecracker microVM sandbox from a SPACE template."""
        meta = dict(metadata or {})
        if name:
            meta.setdefault("name", name)
        resp = self._request(
            "POST",
            "/v1/sandboxes",
            {"template": template, "metadata": meta},
        )
        if isinstance(resp, dict):
            op_id = resp.get("operation_id") or (resp.get("operation") or {}).get("id")
            if op_id:
                op = self.wait_operation(str(op_id))
                if isinstance(op.get("response"), dict):
                    return op["response"]
        return resp if isinstance(resp, dict) else {"id": name or "unknown"}

    def get_sandbox(self, sandbox_id: str) -> dict[str, Any]:
        res = self._request("GET", f"/v1/sandboxes/{sandbox_id}")
        return res if isinstance(res, dict) else {}

    def list_sandboxes(self) -> list[dict[str, Any]]:
        res = self._request("GET", "/v1/sandboxes")
        if isinstance(res, dict):
            items = res.get("sandboxes") or res.get("items") or []
            return items if isinstance(items, list) else []
        return res if isinstance(res, list) else []

    def suspend_sandbox(self, sandbox_id: str) -> dict[str, Any]:
        """Checkpoint memory + Btrfs CoW rootfs snapshot and release active VM compute."""
        res = self._request("POST", f"/v1/sandboxes/{sandbox_id}:suspend", {})
        if isinstance(res, dict) and res.get("operation_id"):
            return self.wait_operation(str(res["operation_id"]))
        return res if isinstance(res, dict) else {}

    def wake_sandbox(self, sandbox_id: str) -> dict[str, Any]:
        """Restore a suspended Firecracker microVM sandbox from snapshot."""
        res = self._request("POST", f"/v1/sandboxes/{sandbox_id}:wake", {})
        if isinstance(res, dict) and res.get("operation_id"):
            return self.wait_operation(str(res["operation_id"]))
        return res if isinstance(res, dict) else {}

    def delete_sandbox(self, sandbox_id: str) -> None:
        self._request("DELETE", f"/v1/sandboxes/{sandbox_id}")

    def exec_command(self, sandbox_id: str, command: str, timeout_sec: int = 120) -> tuple[int, str, str]:
        """Run a shell command inside an active SPACE microVM session and collect output."""
        session = self._request(
            "POST",
            f"/v1/sandboxes/{sandbox_id}/sessions",
            {"command": ["bash", "-lc", command]},
        )
        if not isinstance(session, dict):
            return 1, "", "Invalid SPACE session response"

        if "exit_code" in session:
            return (
                int(session.get("exit_code") or 0),
                str(session.get("stdout") or ""),
                str(session.get("stderr") or ""),
            )

        session_id = str(session.get("id") or session.get("session_id") or "")
        if not session_id:
            return 0, json.dumps(session), ""

        deadline = time.monotonic() + timeout_sec
        stdout_chunks: list[str] = []
        stderr_chunks: list[str] = []
        while time.monotonic() < deadline:
            state = self._request("GET", f"/v1/sandboxes/{sandbox_id}/sessions/{session_id}")
            if isinstance(state, dict):
                if state.get("stdout"):
                    stdout_chunks.append(str(state["stdout"]))
                if state.get("stderr"):
                    stderr_chunks.append(str(state["stderr"]))
                status = str(state.get("status", "")).upper()
                if "exit_code" in state or status in {"COMPLETED", "EXITED", "FAILED"}:
                    return (
                        int(state.get("exit_code") or (1 if status == "FAILED" else 0)),
                        "".join(stdout_chunks),
                        "".join(stderr_chunks),
                    )
            time.sleep(0.6)

        raise SpaceError(f"Timed out waiting for SPACE session {session_id} in sandbox {sandbox_id}.")
