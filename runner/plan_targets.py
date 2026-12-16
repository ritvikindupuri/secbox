#!/usr/bin/env python3
"""Plan the GitHub Actions execution matrix for SecBox audits.

Supports:
- PR gate runs (`pull_request`)
- Single pinned repo / ad-hoc dispatches (`workflow_dispatch`)
- Nightly company fleet sweeps (`schedule`) across SECBOX_TARGET_REPOS,
  committed agents/targets.yaml, and trusted `secbox-task` GitHub Issues.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path
from typing import Any

import yaml

RUNNER_DIR = Path(__file__).resolve().parent
INFRA_DIR = RUNNER_DIR.parent
if str(RUNNER_DIR) not in sys.path:
    sys.path.insert(0, str(RUNNER_DIR))

from overnight_runner import load_issue_tasks

DEFAULT_TARGETS_FILE = INFRA_DIR / "agents" / "targets.yaml"
DEFAULT_SELF_PATHS = "runner,sandboxes,docker,.github,rules"


def _slug(value: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "-", value.strip()).strip("-")
    return cleaned[:48] or "target"


def normalize_repo_slug(raw: str) -> str:
    """Accept owner/repo or https://github.com/owner/repo(.git) URLs cleanly."""
    val = raw.strip()
    if not val:
        return ""
    m = re.search(r"(?:https?://)?github\.com/([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)", val)
    if m:
        val = m.group(1)
    return val.removesuffix(".git").rstrip("/.,;:)")


def _parse_var_repos(raw: str) -> list[dict[str, str]]:
    """Parse SECBOX_TARGET_REPOS (comma/newline list of owner/repo or owner/repo@ref)."""
    items: list[dict[str, str]] = []
    for token in re.split(r"[\s,]+", raw.strip()):
        entry = token.strip()
        if not entry or "/" not in entry:
            continue
        repo, ref = (entry.split("@", 1) + [""])[:2]
        items.append({"repo": repo.strip(), "ref": ref.strip(), "paths": ".", "role": "container-sec"})
    return items


def _load_yaml_targets(path: Path) -> list[dict[str, str]]:
    if not path.exists():
        return []
    data = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    items: list[dict[str, str]] = []
    for t in data.get("targets", []) or []:
        if not isinstance(t, dict) or not t.get("repo"):
            continue
        items.append(
            {
                "repo": str(t["repo"]).strip(),
                "ref": str(t.get("ref", "")).strip(),
                "paths": str(t.get("paths", ".")).strip() or ".",
                "role": str(t.get("role", "container-sec")).strip() or "container-sec",
            }
        )
    return items


def build_matrix(
    *,
    event_name: str,
    self_repo: str,
    input_repo: str = "",
    input_ref: str = "",
    input_paths: str = "",
    input_role: str = "",
    input_prompt: str = "",
    env_repos: str = "",
    targets_file: Path = DEFAULT_TARGETS_FILE,
    gh_token: str | None = None,
    max_fleet: int = 10,
) -> list[dict[str, Any]]:
    """Build matrix entries with unique job_id values for GitHub Actions."""
    if event_name == "pull_request":
        return [
            {
                "job_id": "pr-gate",
                "mode": "pr",
                "target_repo": self_repo,
                "target_ref": "",
                "target_paths": input_paths.strip() or DEFAULT_SELF_PATHS,
                "role": "container-sec",
                "task_prompt": "",
                "issue_number": "",
            }
        ]

    if input_repo.strip() or input_prompt.strip():
        repo_val = normalize_repo_slug(input_repo)
        if not repo_val and input_prompt:
            m = re.search(r"https://github\.com/([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)", input_prompt)
            if m:
                repo_val = normalize_repo_slug(m.group(1))
        repo_val = repo_val or self_repo
        return [
            {
                "job_id": _slug(repo_val.split("/")[-1]),
                "mode": "dispatch",
                "target_repo": repo_val,
                "target_ref": input_ref.strip(),
                "target_paths": input_paths.strip() or ("." if repo_val.lower() != self_repo.lower() else DEFAULT_SELF_PATHS),
                "role": input_role.strip() or "auto",
                "task_prompt": input_prompt.strip(),
                "issue_number": "",
            }
        ]

    # Schedule or blank dispatch: sweep configured fleet repos + trusted secbox-task Issues.
    entries: list[dict[str, Any]] = []
    seen_keys: set[tuple[str, str, str]] = set()

    for item in _load_yaml_targets(targets_file) + _parse_var_repos(env_repos):
        key = (item["repo"].lower(), item["ref"], item["paths"])
        if key in seen_keys:
            continue
        seen_keys.add(key)
        entries.append(
            {
                "job_id": _slug(f"{len(entries) + 1}-{item['repo'].split('/')[-1]}"),
                "mode": "fleet",
                "target_repo": item["repo"],
                "target_ref": item["ref"],
                "target_paths": item["paths"],
                "role": item["role"],
                "task_prompt": "",
                "issue_number": "",
            }
        )

    local_issues = False
    for issue in load_issue_tasks(self_repo, gh_token) if gh_token else []:
        issue_repo = str(issue.get("target_repo", "")).strip()
        if issue_repo and issue_repo.lower() != self_repo.lower():
            entries.append(
                {
                    "job_id": _slug(f"issue-{issue['issue_number']}-{issue_repo.split('/')[-1]}"),
                    "mode": "issue",
                    "target_repo": issue_repo,
                    "target_ref": str(issue.get("target_ref", "")).strip(),
                    "target_paths": str(issue.get("target_paths", "")).strip() or ".",
                    "role": str(issue.get("role", "container-sec")).strip(),
                    "task_prompt": str(issue.get("prompt", "")).strip(),
                    "issue_number": str(issue["issue_number"]),
                }
            )
        else:
            local_issues = True

    if local_issues or not entries:
        entries.append(
            {
                "job_id": "secbox-control-plane",
                "mode": "self-audit",
                "target_repo": self_repo,
                "target_ref": "",
                "target_paths": DEFAULT_SELF_PATHS,
                "role": "container-sec",
                "task_prompt": "",
                "issue_number": "",
            }
        )

    return entries[:max_fleet]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Plan SecBox target execution matrix")
    parser.add_argument("--event", default=os.environ.get("GITHUB_EVENT_NAME", "schedule"))
    parser.add_argument("--self-repo", default=os.environ.get("GITHUB_REPOSITORY", "ritvikindupuri/secbox"))
    parser.add_argument("--target-repo", default=os.environ.get("INPUT_TARGET_REPO", ""))
    parser.add_argument("--target-ref", default=os.environ.get("INPUT_TARGET_REF", ""))
    parser.add_argument("--target-paths", default=os.environ.get("INPUT_TARGET_PATHS", ""))
    parser.add_argument("--role", default=os.environ.get("INPUT_ROLE", ""))
    parser.add_argument("--task-prompt", default=os.environ.get("INPUT_PROMPT", ""))
    parser.add_argument("--fleet-repos", default=os.environ.get("SECBOX_TARGET_REPOS", ""))
    parser.add_argument("--targets-file", type=Path, default=DEFAULT_TARGETS_FILE)
    args = parser.parse_args(argv)

    token = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN")
    matrix = build_matrix(
        event_name=args.event,
        self_repo=args.self_repo,
        input_repo=args.target_repo,
        input_ref=args.target_ref,
        input_paths=args.target_paths,
        input_role=args.role,
        input_prompt=args.task_prompt,
        env_repos=args.fleet_repos,
        targets_file=args.targets_file,
        gh_token=token,
    )
    payload = {"include": matrix}
    print(json.dumps(payload, indent=2))

    gh_out = os.environ.get("GITHUB_OUTPUT")
    if gh_out:
        with Path(gh_out).open("a", encoding="utf-8") as fh:
            fh.write(f"matrix={json.dumps(payload)}\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
