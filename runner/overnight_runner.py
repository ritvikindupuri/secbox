#!/usr/bin/env python3
"""Autonomous DevSecOps task and remediation runner.

Reads tasks from tasks/backlog.yaml or trusted GitHub Issues (`--from-issues`),
validates target authorization against agents/scope.yaml, runs Gemini CLI (`gemini`),
verifies Before/After finding deltas (`--verify-fixes`), opens Draft PRs, and exports
Markdown + SARIF 2.1.0 reports.
"""

from __future__ import annotations

import argparse
import fnmatch
import ipaddress
import json
import os
import re
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib import error as urllib_error
from urllib import request as urllib_request

import yaml

from sarif_export import write_sarif
from static_scan import compare_scans, format_comparison_markdown, run_suite

INFRA_DIR = Path(__file__).resolve().parent.parent
AGENTS_DOC = INFRA_DIR / "agents" / "AGENTS.md"
DEFAULT_BACKLOG = INFRA_DIR / "tasks" / "backlog.yaml"
DEFAULT_SCOPE = INFRA_DIR / "agents" / "scope.yaml"
REPORTS_DIR = INFRA_DIR / "reports"
WORKTREES_DIR = INFRA_DIR / "worktrees"


def load_yaml(path: Path) -> dict[str, Any]:
    if not path.exists():
        raise FileNotFoundError(f"Required config file not found: {path}")
    with path.open("r", encoding="utf-8") as handle:
        return yaml.safe_load(handle) or {}


def save_yaml(path: Path, data: dict[str, Any]) -> None:
    with path.open("w", encoding="utf-8") as handle:
        yaml.safe_dump(data, handle, sort_keys=False)


def _is_ip_in_cidrs(target: str, cidrs: list[str]) -> bool:
    try:
        ip_obj = ipaddress.ip_address(target)
    except ValueError:
        try:
            net_obj = ipaddress.ip_network(target, strict=False)
            return any(net_obj.subnet_of(ipaddress.ip_network(c, strict=False)) for c in cidrs if net_obj.version == ipaddress.ip_network(c, strict=False).version)
        except ValueError:
            return False

    for cidr in cidrs:
        net = ipaddress.ip_network(cidr, strict=False)
        if ip_obj.version == net.version and ip_obj in net:
            return True
    return False


def is_target_authorized(target: str | None, scope: dict[str, Any]) -> bool:
    """Strictly validate a target (IP, CIDR, domain, or local path) against scope.yaml."""
    if not target:
        return True

    auth = scope.get("authorized", {})
    cidrs = [str(c) for c in auth.get("cidrs", [])]
    domains = [str(d).lower() for d in auth.get("domains", [])]
    repos = [str(Path(r).resolve()) for r in auth.get("repos", [])]

    cleaned = target.strip()
    if _is_ip_in_cidrs(cleaned, cidrs):
        return True

    lowered = cleaned.lower()
    if any(fnmatch.fnmatch(lowered, pat) for pat in domains):
        return True

    try:
        resolved = str(Path(cleaned).resolve())
        if any(resolved == repo or resolved.startswith(repo + os.sep) for repo in repos):
            return True
    except OSError:
        pass

    return False


def notify_phone(title: str, message: str, priority: str = "default") -> None:
    """Send a push notification via ntfy (best-effort, never crashes runner)."""
    ntfy_url = os.environ.get("NTFY_URL", "http://127.0.0.1:8090").rstrip("/")
    topic = os.environ.get("NTFY_TOPIC", "cyber-agents").strip()
    if not topic:
        return
    endpoint = f"{ntfy_url}/{topic}"
    req = urllib_request.Request(
        endpoint,
        data=message.encode("utf-8"),
        headers={"Title": title, "Priority": priority},
        method="POST",
    )
    try:
        with urllib_request.urlopen(req, timeout=5):
            pass
    except Exception as exc:
        print(f"[warn] ntfy notification skipped ({endpoint}): {exc}", file=sys.stderr)


def _gemini_model_candidates() -> list[str]:
    """Return primary model followed by distinct fallback models for daily quota resilience."""
    primary = os.environ.get("GEMINI_MODEL", "gemini-4-hydrogen").strip() or "gemini-4-hydrogen"
    raw_fallbacks = os.environ.get("GEMINI_FALLBACK_MODELS", "gemini-3.8-flash,gemini-3.5-flash-lite")
    models = [primary] + [m.strip() for m in raw_fallbacks.split(",") if m.strip()]
    seen: list[str] = []
    for m in models:
        if m not in seen:
            seen.append(m)
    return seen


def build_agent_command(agent: str, full_prompt: str, model_override: str | None = None) -> list[str]:
    """Construct headless CLI invocation for agy or gemini."""
    if agent == "agy":
        return ["agy", "-p", full_prompt, "--output-format", "text"]
    if agent == "gemini":
        model = model_override or _gemini_model_candidates()[0]
        return ["gemini", "-p", full_prompt, "--model", model, "--output-format", "text", "--yolo", "--skip-trust"]
    raise ValueError(f"Unsupported agent '{agent}'. Use 'agy' or 'gemini'.")


def _github_api(url: str, token: str, method: str = "GET", payload: dict[str, Any] | None = None) -> Any:
    """Call GitHub REST API with bearer auth (best-effort helper)."""
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    req = urllib_request.Request(
        url,
        data=data,
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "User-Agent": "secbox-runner",
        },
        method=method,
    )
    with urllib_request.urlopen(req, timeout=15) as resp:
        raw = resp.read().decode("utf-8")
        return json.loads(raw) if raw else None


def _parse_issue_metadata(body: str) -> dict[str, str]:
    """Extract optional key: value directives from a queued GitHub Issue body."""
    meta: dict[str, str] = {}
    for raw_line in body.splitlines():
        line = raw_line.strip().lstrip("-* ")
        for key in ("role", "target", "target_repo", "target_ref", "target_paths"):
            prefix = f"{key}:"
            if line.lower().startswith(prefix):
                val = line[len(prefix) :].strip().strip("`")
                if val:
                    meta[key] = val
    return meta


def load_issue_tasks(repo: str, token: str | None) -> list[dict[str, Any]]:
    """Fetch open trusted `secbox-task` GitHub Issues as runnable overnight tasks."""
    if not repo or not token:
        return []
    url = f"https://api.github.com/repos/{repo}/issues?state=open&labels=secbox-task&per_page=20"
    try:
        items = _github_api(url, token) or []
    except Exception as exc:
        print(f"[warn] Could not load GitHub Issues from {repo}: {exc}", file=sys.stderr)
        return []

    trusted_roles = {"OWNER", "COLLABORATOR", "MEMBER"}
    tasks: list[dict[str, Any]] = []
    for item in items:
        if "pull_request" in item:
            continue
        if item.get("author_association") not in trusted_roles:
            print(f"[warn] Skipping untrusted issue #{item.get('number')}", file=sys.stderr)
            continue
        number = int(item["number"])
        body = str(item.get("body") or "")
        meta = _parse_issue_metadata(body)
        tasks.append(
            {
                "id": f"issue-{number}",
                "issue_number": number,
                "role": meta.get("role", "container-sec"),
                "agent": "gemini",
                "status": "pending",
                "target": meta.get("target", str(INFRA_DIR)),
                "target_repo": meta.get("target_repo", ""),
                "target_ref": meta.get("target_ref", ""),
                "target_paths": meta.get("target_paths", ""),
                "prompt": f"Queued task from GitHub Issue #{number}: {item.get('title', '').strip()}\n\n{body}".strip(),
            }
        )
    return tasks


def _comment_and_close_issue(repo: str, token: str | None, issue_number: int, status: str, report_md: str) -> None:
    """Post run outcome summary to queued GitHub Issue and close if done."""
    if not repo or not token:
        return
    base = f"https://api.github.com/repos/{repo}/issues/{issue_number}"
    try:
        _github_api(
            f"{base}/comments",
            token,
            method="POST",
            payload={"body": f"SecBox overnight run completed with status `{status}`.\n\n{report_md[:3500]}"},
        )
        if status == "done":
            _github_api(base, token, method="PATCH", payload={"state": "closed"})
    except Exception as exc:
        print(f"[warn] Failed to update issue #{issue_number}: {exc}", file=sys.stderr)


def _collect_flagged_excerpts(target_root: Path, digest_text: str, max_files: int = 3) -> str:
    """Include concise snippets of top flagged files so single-shot audits cite real code."""
    if not target_root.exists():
        return ""
    excerpts: list[str] = []
    seen: set[str] = set()
    for match in re.finditer(r"`/workspace/([^`\s]+)`|`([^`\s]+\.(?:py|tf|yaml|yml|dockerfile|Dockerfile))`", digest_text):
        rel = (match.group(1) or match.group(2) or "").lstrip("/")
        if not rel or rel in seen:
            continue
        candidate = (target_root / rel).resolve()
        if not candidate.is_file() or not str(candidate).startswith(str(target_root.resolve())):
            continue
        seen.add(rel)
        try:
            snippet = "\n".join(candidate.read_text(encoding="utf-8", errors="replace").splitlines()[:60])
        except OSError:
            continue
        excerpts.append(f"### `{rel}` (lines 1-60)\n```\n{snippet[:1800]}\n```")
        if len(excerpts) >= max_files:
            break
    return ("\n## Flagged File Excerpts\n\n" + "\n\n".join(excerpts) + "\n") if excerpts else ""


def build_prompt(task: dict[str, Any]) -> str:
    """Combine role context, AGENTS.md rules, pinned target metadata, and task objective."""
    role = task.get("role", "blue-team")
    target = task.get("target", "none")
    objective = task.get("prompt", "").strip()
    pinned_lines = [f"Authorized target: `{target}`."]
    if task.get("target_repo"):
        pinned_lines.append(f"Pinned Repository: `{task['target_repo']}`")
    if task.get("target_ref"):
        pinned_lines.append(f"Pinned Commit/Ref: `{task['target_ref']}`")
    if task.get("target_paths"):
        pinned_lines.append(f"Target Paths: `{task['target_paths']}`")
    digest_block = ""
    counts_file = REPORTS_DIR / "baseline-counts.json"
    top_file = REPORTS_DIR / "baseline-top-findings.md"
    commits_file = REPORTS_DIR / "recent-commits.txt"
    if counts_file.exists():
        digest_block += f"\nBaseline Counts:\n```json\n{counts_file.read_text(encoding='utf-8')[:1500]}\n```\n"
    top_text = ""
    if top_file.exists():
        top_text = top_file.read_text(encoding="utf-8")[:4500]
        digest_block += f"\nTop Findings Digest:\n{top_text}\n"
    if commits_file.exists():
        digest_block += f"\nRecent Commit History:\n{commits_file.read_text(encoding='utf-8')[:2200]}\n"
    if target and Path(str(target)).exists():
        digest_block += _collect_flagged_excerpts(Path(str(target)), top_text)

    return (
        f"You are acting as the `{role}` specialist (follow `{AGENTS_DOC}`).\n"
        + "\n".join(pinned_lines)
        + "\n"
        "Baseline offline sandbox scans are ALREADY complete (summary below). "
        "Do NOT re-run `sandbox_ctl.py`, Checkov, Trivy, or Bandit unless verifying code changes you wrote. "
        "Return your concise Markdown report immediately.\n"
        + digest_block
        + f"\nTask Objective:\n{objective}\n\n"
        "Return a concise Markdown report citing exact file paths, line numbers, commit SHA, "
        "Evidence, and Recommended Next Actions."
    )


def _prepare_worktree(task_id: str) -> tuple[Path, str | None]:
    """Create an isolated git worktree branch if INFRA_DIR is a git repository."""
    if not (INFRA_DIR / ".git").exists() or shutil.which("git") is None:
        return INFRA_DIR, None

    branch = f"agent/{task_id}"
    wt_path = WORKTREES_DIR / task_id
    WORKTREES_DIR.mkdir(parents=True, exist_ok=True)
    if not wt_path.exists():
        subprocess.run(
            ["git", "worktree", "add", "-B", branch, str(wt_path)],
            cwd=str(INFRA_DIR),
            check=True,
            text=True,
            capture_output=True,
        )
    return wt_path, branch


def _maybe_open_draft_pr(
    wt_path: Path,
    branch: str | None,
    task_id: str,
    role: str,
    verification_md: str = "",
) -> str | None:
    """Commit worktree edits and open a draft GitHub PR if gh CLI is available."""
    if not branch or shutil.which("gh") is None or shutil.which("git") is None:
        return None
    status = subprocess.run(["git", "status", "--porcelain"], cwd=str(wt_path), text=True, capture_output=True)
    if not status.stdout.strip():
        return None
    subprocess.run(["git", "add", "-A"], cwd=str(wt_path), check=True)
    subprocess.run(
        ["git", "commit", "-m", f"security({role}): automated fix for {task_id}"],
        cwd=str(wt_path),
        check=True,
    )
    subprocess.run(["git", "push", "-u", "origin", branch], cwd=str(wt_path), check=False)
    pr_body = f"Generated autonomously by `secbox` (`{task_id}`)."
    if verification_md:
        pr_body += f"\n\n{verification_md}"
    pr = subprocess.run(
        [
            "gh",
            "pr",
            "create",
            "--draft",
            "--title",
            f"[{role}] Automated security fix: {task_id}",
            "--body",
            pr_body,
        ],
        cwd=str(wt_path),
        text=True,
        capture_output=True,
    )
    return pr.stdout.strip() if pr.returncode == 0 else None


def _resolve_verify_workspace(target: Any, workdir: Path) -> Path | None:
    if not target:
        return None
    t_path = Path(str(target))
    if not t_path.exists():
        return None
    return workdir if t_path.resolve() == INFRA_DIR.resolve() else t_path.resolve()


def _gemini_direct_generate(prompt: str, models: list[str], api_key: str) -> tuple[str, str] | None:
    """Single-shot REST generator with 429/503 cooldown retry to avoid multi-turn quota spikes."""
    payload = json.dumps({"contents": [{"parts": [{"text": prompt[:20000]}]}]}).encode("utf-8")
    for model in models:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
        for attempt in range(2):
            req = urllib_request.Request(url, data=payload, headers={"Content-Type": "application/json"}, method="POST")
            try:
                with urllib_request.urlopen(req, timeout=60) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                parts = data["candidates"][0]["content"]["parts"]
                text = "\n".join(p.get("text", "") for p in parts).strip()
                if text:
                    return model, text
                break
            except urllib_error.HTTPError as exc:
                print(f"[warn] Direct REST call on `{model}` returned HTTP {exc.code}: {exc.reason}", file=sys.stderr)
                if attempt == 0 and exc.code == 429:
                    time.sleep(62)
                    continue
                if attempt == 0 and exc.code >= 500:
                    time.sleep(10)
                    continue
                break
            except Exception as exc:
                print(f"[warn] Direct REST call on `{model}` failed: {exc}", file=sys.stderr)
                break
    return None


def _has_git_changes(repo_path: Path) -> bool:
    if not (repo_path / ".git").exists() or shutil.which("git") is None:
        return True
    res = subprocess.run(["git", "status", "--porcelain"], cwd=str(repo_path), text=True, capture_output=True)
    return bool(res.stdout.strip())


def run_task(
    task: dict[str, Any],
    timeout_sec: int,
    dry_run: bool,
    use_worktree: bool = False,
    auto_pr: bool = False,
    agent_override: str | None = None,
    verify_fixes: bool = False,
    before_counts: dict[str, Any] | None = None,
) -> tuple[str, str]:
    """Execute one task, optionally verify Before/After findings, and return (status, markdown)."""
    task_id = str(task.get("id", "unnamed-task"))
    role = str(task.get("role", "unspecified"))
    agent = agent_override or str(task.get("agent", os.environ.get("DEFAULT_AGENT", "gemini")))
    prompt = build_prompt(task)
    cmd = build_agent_command(agent, prompt)

    if dry_run:
        return "dry-run", f"# {task_id} (Dry Run)\n\nCommand: `{' '.join(cmd[:2])} <prompt>`\n"

    workdir, branch = _prepare_worktree(task_id) if use_worktree else (INFRA_DIR, None)
    verify_ws = _resolve_verify_workspace(task.get("target"), workdir) if verify_fixes else None
    pre_scan = before_counts
    if verify_ws and pre_scan is None:
        pre_scan = run_suite(
            verify_ws,
            REPORTS_DIR,
            label=f"{task_id}-before",
            target_paths=str(task.get("target_paths", "")),
        )

    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    models = _gemini_model_candidates() if agent == "gemini" else [None]

    # For read-only / external audits (auto_pr=False), run 1-shot Gemini REST directly so
    # multi-turn CLI loops never exhaust Free-Tier 15 RPM / 250k TPM quotas.
    if agent == "gemini" and not auto_pr and api_key:
        direct = _gemini_direct_generate(prompt, [m for m in models if m], api_key)
        if direct is not None:
            fb_model, out_text = direct
            status = "done"
            err_text = ""
            cli_rc = 0
        else:
            out_text = ""
            err_text = "All Gemini REST models failed or hit quota limits."
            status = "failed"
            cli_rc = 1
    else:
        if shutil.which(cmd[0]) is None:
            return "failed", f"# {task_id} (Failed)\n\nCLI binary `{cmd[0]}` not found in PATH.\n"

        sub_env = os.environ.copy()
        sub_env.setdefault("GEMINI_CLI_TRUST_WORKSPACE", "true")
        proc: subprocess.CompletedProcess[str] | None = None
        for idx, model_name in enumerate(models):
            run_cmd = build_agent_command(agent, prompt, model_override=model_name)
            for attempt in range(2):
                proc = subprocess.run(
                    run_cmd,
                    cwd=str(workdir),
                    env=sub_env,
                    text=True,
                    capture_output=True,
                    timeout=min(timeout_sec, 300),
                )
                combined = (proc.stderr or "") + (proc.stdout or "")
                if proc.returncode == 0:
                    break
                if (
                    "daily quota" in combined.lower()
                    or "free_tier_requests" in combined.lower()
                    or "no longer available" in combined.lower()
                    or "code: 404" in combined.lower()
                ):
                    if idx + 1 < len(models):
                        print(f"[warn] Model `{model_name}` unavailable/quota-exhausted; falling back to `{models[idx + 1]}`...", file=sys.stderr)
                    break
                if attempt == 0 and ("429" in combined or "rate-limit" in combined.lower()):
                    print(f"[warn] Task `{task_id}` hit 429 TPM rate limit; retrying once after 62s...", file=sys.stderr)
                    time.sleep(62)
                    continue
                break
            if proc and proc.returncode == 0:
                break
        assert proc is not None
        out_text = proc.stdout.strip()
        err_text = proc.stderr.strip()
        cli_rc = proc.returncode
        status = "done" if cli_rc == 0 else "failed"

        if status != "done" and agent == "gemini" and api_key:
            print(f"[warn] Waiting 15s then falling back to single-shot Gemini REST after CLI exit {cli_rc}...", file=sys.stderr)
            time.sleep(15)
            direct = _gemini_direct_generate(prompt, [m for m in models if m], api_key)
            if direct is not None:
                fb_model, fb_text = direct
                out_text = f"> Note: Generated via single-shot `{fb_model}` fallback after CLI error.\n\n{fb_text}"
                status = "done"

    if status != "done":
        err_preview = (err_text or out_text)[-1000:]
        print(f"[ERROR] Task `{task_id}` agent exited {cli_rc}: {err_preview}", file=sys.stderr)

    verification_md = ""
    if status == "done" and verify_ws and pre_scan is not None:
        if _has_git_changes(verify_ws):
            post_scan = run_suite(
                verify_ws,
                REPORTS_DIR,
                label=f"{task_id}-after",
                target_paths=str(task.get("target_paths", "")),
            )
            comp = compare_scans(pre_scan, post_scan)
            verification_md = format_comparison_markdown(comp)
            if comp["verdict"] == "REGRESSION":
                status = "regression"
        else:
            verification_md = (
                f"### Verification Verdict: `READ_ONLY_AUDIT` "
                f"(Before: `{pre_scan.get('total_findings', 0)}`, no repository files modified)\n"
            )

    pr_url = (
        _maybe_open_draft_pr(workdir, branch, task_id, role, verification_md)
        if (auto_pr and status == "done")
        else None
    )
    body = (
        f"# Task Report: {task_id}\n"
        f"- **Role:** `{role}`\n"
        f"- **Agent:** `{agent}`\n"
        f"- **Target:** `{task.get('target', 'none')}`\n"
        f"- **Workdir:** `{workdir}`\n"
        f"- **Status:** `{status}` (exit={cli_rc})\n"
        f"- **Timestamp:** `{datetime.now(timezone.utc).isoformat()}`\n"
        + (f"- **Draft PR:** {pr_url}\n" if pr_url else "")
        + (f"\n{verification_md}\n" if verification_md else "")
        + f"\n## Output\n\n{out_text}\n"
    )
    if err_text and status != "done":
        body += f"\n## Stderr\n\n```\n{err_text}\n```\n"
    if status == "done":
        print(f"[DONE] `{task_id}` completed. {verification_md.strip()}")
    return status, body


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Autonomous Overnight Cyber Agent Runner")
    parser.add_argument("--backlog", type=Path, default=DEFAULT_BACKLOG)
    parser.add_argument("--scope", type=Path, default=DEFAULT_SCOPE)
    parser.add_argument("--dry-run", action="store_true", help="Validate scope and print planned runs without executing")
    parser.add_argument("--worktree", action="store_true", help="Isolate each task in its own git worktree branch")
    parser.add_argument("--auto-pr", action="store_true", help="Commit fixes and open draft GitHub PRs via gh CLI")
    parser.add_argument("--agent", default=None, choices=["agy", "gemini"], help="Override agent CLI for all tasks")
    parser.add_argument("--from-issues", action="store_true", help="Also load open `secbox-task` GitHub Issues")
    parser.add_argument("--close-issues", action="store_true", help="Comment and close completed `secbox-task` issues")
    parser.add_argument("--verify-fixes", action="store_true", help="Re-run offline scanners after remediation to verify delta")
    parser.add_argument("--before-counts", type=Path, default=None, help="Pre-computed *-counts.json from static_scan.py")
    parser.add_argument("--github-repo", default=os.environ.get("GITHUB_REPOSITORY", ""), help="owner/repo for issue queue")
    parser.add_argument("--max-tasks", type=int, default=int(os.environ.get("MAX_TASKS_PER_RUN", "5")))
    args = parser.parse_args(argv)

    before_counts_data: dict[str, Any] | None = None
    if args.before_counts and args.before_counts.exists():
        before_counts_data = json.loads(args.before_counts.read_text(encoding="utf-8"))

    backlog_path = args.backlog if args.backlog.exists() else INFRA_DIR / "tasks" / "backlog.example.yaml"
    scope_path = args.scope if args.scope.exists() else INFRA_DIR / "agents" / "scope.example.yaml"

    backlog = load_yaml(backlog_path)
    scope = load_yaml(scope_path)
    tasks = list(backlog.get("tasks", []))

    gh_token = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN")
    if args.from_issues and args.github_repo:
        tasks = load_issue_tasks(args.github_repo, gh_token) + tasks

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    timeout_sec = int(os.environ.get("TASK_TIMEOUT_SEC", "1800"))

    executed = 0
    summary_lines: list[str] = []
    sarif_items: list[dict[str, Any]] = []

    for task in tasks:
        if executed >= args.max_tasks:
            break
        if task.get("status", "pending") != "pending":
            continue

        task_id = str(task.get("id", f"task-{executed + 1}"))
        target = task.get("target")

        if not is_target_authorized(target, scope):
            msg = f"Task `{task_id}` blocked: target `{target}` is not authorized in {scope_path}."
            print(f"[BLOCKED] {msg}", file=sys.stderr)
            summary_lines.append(f"- **{task_id}**: blocked (out of scope: `{target}`)")
            sarif_items.append({"id": task_id, "role": task.get("role", "security"), "status": "blocked", "target": target, "report_path": f"reports/{task_id}.md"})
            if not args.dry_run:
                task["status"] = "blocked"
                notify_phone("Cyber Agent Blocked", msg, priority="high")
            continue

        try:
            status, report_md = run_task(
                task,
                timeout_sec=timeout_sec,
                dry_run=args.dry_run,
                use_worktree=args.worktree,
                auto_pr=args.auto_pr,
                agent_override=args.agent,
                verify_fixes=args.verify_fixes,
                before_counts=before_counts_data,
            )
        except subprocess.TimeoutExpired:
            status = "timeout"
            report_md = f"# Task Report: {task_id}\n\nTimed out after {timeout_sec}s.\n"

        report_file = REPORTS_DIR / f"{task_id}.md"
        report_file.write_text(report_md, encoding="utf-8")
        summary_lines.append(f"- **{task_id}** ({task.get('role')}): `{status}` -> `reports/{task_id}.md`")
        sarif_items.append({"id": task_id, "role": task.get("role", "security"), "status": status, "target": target, "report_path": f"reports/{task_id}.md"})
        if not args.dry_run:
            task["status"] = status
            if args.close_issues and task.get("issue_number") and args.github_repo:
                _comment_and_close_issue(args.github_repo, gh_token, int(task["issue_number"]), status, report_md)
        executed += 1

    if not args.dry_run and backlog_path.name == "backlog.yaml":
        save_yaml(backlog_path, backlog)

    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    summary_text = f"# Overnight Cyber Run ({stamp} UTC)\n\n" + ("\n".join(summary_lines) or "No pending tasks.")
    (REPORTS_DIR / f"summary-{stamp}.md").write_text(summary_text, encoding="utf-8")
    write_sarif(sarif_items, REPORTS_DIR / f"summary-{stamp}.sarif")
    write_sarif(sarif_items, REPORTS_DIR / "latest.sarif")
    print(summary_text)

    if not args.dry_run and summary_lines:
        notify_phone("Overnight Cyber Run Complete", "\n".join(summary_lines))

    has_error = any(item.get("status") in ("failed", "regression", "timeout") for item in sarif_items)
    return 1 if has_error else 0


if __name__ == "__main__":
    sys.exit(main())
