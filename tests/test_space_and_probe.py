#!/usr/bin/env python3
"""Unit tests for the Perplexity SPACE Firecracker client, sandbox_ctl, and runtime_probe."""

from __future__ import annotations

import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from runner import runtime_probe
from sandboxes import sandbox_ctl
from sandboxes.space_client import SpaceClient, SpaceError, parse_sse_events


class _FakeHttpResponse:
    def __init__(self, payload: object) -> None:
        self._raw = payload if isinstance(payload, str) else json.dumps(payload)

    def read(self) -> bytes:
        return self._raw.encode("utf-8")

    def __enter__(self) -> "_FakeHttpResponse":
        return self

    def __exit__(self, *_args: object) -> None:
        return None


class SpaceClientTests(unittest.TestCase):
    def test_parse_sse_events_decodes_json_and_text_frames(self) -> None:
        raw = "\n".join(
            [
                "event: message",
                'data: {"stdout": "uid=1001"}',
                "data: plain text chunk",
                "data: [DONE]",
                "",
            ]
        )
        events = parse_sse_events(raw)
        self.assertEqual(events, [{"stdout": "uid=1001"}, {"text": "plain text chunk"}])

    def test_client_requires_base_url(self) -> None:
        with mock.patch.dict(os.environ, {}, clear=True):
            with self.assertRaises(SpaceError):
                SpaceClient()

    def test_sandbox_lifecycle_and_command_execution(self) -> None:
        calls: list[tuple[str, str]] = []

        def fake_urlopen(req: object, timeout: int = 30) -> _FakeHttpResponse:  # noqa: ARG001
            method = getattr(req, "method", "GET")
            url = getattr(req, "full_url", "")
            calls.append((method, url))
            if method == "POST" and url.endswith("/v1/sandboxes"):
                return _FakeHttpResponse({"operation_id": "op-1"})
            if method == "GET" and url.endswith("/v1/operations/op-1"):
                return _FakeHttpResponse({"done": True, "response": {"id": "sbx-vm-1", "status": "READY"}})
            if method == "POST" and url.endswith("/v1/sandboxes/sbx-vm-1/sessions"):
                return _FakeHttpResponse({"id": "sess-9"})
            if method == "GET" and url.endswith("/v1/sandboxes/sbx-vm-1/sessions/sess-9"):
                return _FakeHttpResponse({"status": "COMPLETED", "exit_code": 0, "stdout": "ok\n", "stderr": ""})
            if method == "POST" and url.endswith(":suspend"):
                return _FakeHttpResponse({"status": "SUSPENDED"})
            if method == "POST" and url.endswith(":wake"):
                return _FakeHttpResponse({"status": "RUNNING"})
            if method == "DELETE" and url.endswith("/v1/sandboxes/sbx-vm-1"):
                return _FakeHttpResponse("")
            raise AssertionError(f"Unexpected HTTP call: {method} {url}")

        client = SpaceClient(base_url="https://space.example.test", token="tok-123")
        with mock.patch("sandboxes.space_client.urllib_request.urlopen", side_effect=fake_urlopen):
            created = client.create_sandbox(template="cyber-toolbox:latest", name="sbx-vm-1")
            self.assertEqual(created["id"], "sbx-vm-1")
            rc, stdout, stderr = client.exec_command("sbx-vm-1", "id")
            self.assertEqual((rc, stdout, stderr), (0, "ok\n", ""))
            self.assertEqual(client.suspend_sandbox("sbx-vm-1")["status"], "SUSPENDED")
            self.assertEqual(client.wake_sandbox("sbx-vm-1")["status"], "RUNNING")
            client.delete_sandbox("sbx-vm-1")

        self.assertEqual(
            [c[0] for c in calls],
            ["POST", "GET", "POST", "GET", "POST", "POST", "DELETE"],
        )


class SandboxCtlSpaceTests(unittest.TestCase):
    def test_detect_capabilities_reports_space_microvm(self) -> None:
        with mock.patch.dict(os.environ, {"SPACE_API_URL": "https://space.internal:8080"}, clear=False):
            with mock.patch("sandboxes.sandbox_ctl.shutil.which", return_value=None):
                caps = sandbox_ctl.detect_capabilities()
        self.assertEqual(caps["backends"]["space_microvm"], True)
        self.assertEqual(caps["recommended_default"], "space")

    def test_cli_parser_accepts_space_backend_and_lifecycle_actions(self) -> None:
        parser = sandbox_ctl.build_parser()
        args_once = parser.parse_args(["run-once", "--backend", "space", "--cmd", "id"])
        self.assertEqual(args_once.backend, "space")
        args_sus = parser.parse_args(["suspend", "--name", "sbx-1"])
        self.assertEqual(args_sus.action, "suspend")
        args_wake = parser.parse_args(["wake", "--name", "sbx-1"])
        self.assertEqual(args_wake.action, "wake")

    def test_run_once_space_cleans_up_sandbox(self) -> None:
        fake_client = mock.MagicMock()
        fake_client.create_sandbox.return_value = {"id": "sbx-clean-1"}
        fake_client.exec_command.return_value = (0, "uid=1001", "")

        with mock.patch.dict(os.environ, {"SPACE_API_URL": "https://space.internal:8080"}, clear=False):
            with mock.patch("sandboxes.sandbox_ctl.SpaceClient", return_value=fake_client):
                rc = sandbox_ctl.run_once("space", "id", "cyber-toolbox:latest", "none", None)

        self.assertEqual(rc, 0)
        fake_client.create_sandbox.assert_called_once()
        fake_client.exec_command.assert_called_once_with("sbx-clean-1", "id")
        fake_client.delete_sandbox.assert_called_once_with("sbx-clean-1")


class RuntimeProbeTests(unittest.TestCase):
    def test_inspect_container_manifests_flags_hardening_gaps(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "Dockerfile").write_text(
                "FROM python:latest\nRUN curl -sSL https://example.com/install.sh | bash\n",
                encoding="utf-8",
            )
            (root / "docker-compose.yml").write_text(
                "services:\n  api:\n    privileged: true\n    volumes:\n      - /var/run/docker.sock:/var/run/docker.sock\n",
                encoding="utf-8",
            )
            findings = runtime_probe.inspect_container_manifests(root)
            rules = {f["rule"] for f in findings}
            self.assertIn("CONTAINER_NO_NONROOT_USER", rules)
            self.assertIn("CONTAINER_UNPINNED_LATEST_TAG", rules)
            self.assertIn("CONTAINER_PIPE_TO_SHELL", rules)
            self.assertIn("CONTAINER_DOCKER_SOCK_MOUNT", rules)
            self.assertIn("CONTAINER_PRIVILEGED_MODE", rules)

    def test_run_runtime_probe_dry_run_writes_json_and_markdown(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            ws = root / "ws"
            out = root / "reports"
            ws.mkdir()
            (ws / "Dockerfile").write_text("FROM alpine:3.20\nUSER appuser\n", encoding="utf-8")

            report = runtime_probe.run_runtime_probe(ws, out, backend="docker", dry_run=True)
            self.assertEqual(report["probe_status"], "dry-run")
            self.assertEqual(report["manifest_findings"], [])
            self.assertTrue((out / "runtime-probe.json").exists())
            self.assertTrue((out / "runtime-probe.md").exists())


if __name__ == "__main__":
    unittest.main()
