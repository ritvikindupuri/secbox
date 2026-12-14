#!/usr/bin/env python3
"""Convert overnight cyber agent run results into SARIF 2.1.0 for GitHub Security / SIEMs."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any


def build_sarif(results: list[dict[str, Any]], tool_name: str = "cyber-agent-infra") -> dict[str, Any]:
    """Build a valid SARIF 2.1.0 document from completed task summaries."""
    rules: list[dict[str, Any]] = []
    sarif_results: list[dict[str, Any]] = []
    seen_rules: set[str] = set()

    for item in results:
        rule_id = str(item.get("id", "cyber-finding"))
        role = str(item.get("role", "security"))
        status = str(item.get("status", "unknown"))
        report_rel = str(item.get("report_path", "reports/"))
        target = str(item.get("target", "workspace"))

        if rule_id not in seen_rules:
            seen_rules.add(rule_id)
            rules.append(
                {
                    "id": rule_id,
                    "name": rule_id,
                    "shortDescription": {"text": f"{role} audit task: {rule_id}"},
                    "helpUri": "https://github.com",
                }
            )

        level = "error" if status in ("failed", "blocked") else "note"
        sarif_results.append(
            {
                "ruleId": rule_id,
                "level": level,
                "message": {
                    "text": f"[{role}] Task `{rule_id}` finished with status `{status}` on target `{target}`. See {report_rel}."
                },
                "locations": [
                    {
                        "physicalLocation": {
                            "artifactLocation": {"uri": report_rel},
                            "region": {"startLine": 1},
                        }
                    }
                ],
            }
        )

    return {
        "$schema": "https://json.schemastore.org/sarif-2.1.0.json",
        "version": "2.1.0",
        "runs": [
            {
                "tool": {
                    "driver": {
                        "name": tool_name,
                        "informationUri": "https://github.com",
                        "rules": rules,
                    }
                },
                "results": sarif_results,
            }
        ],
    }


def write_sarif(results: list[dict[str, Any]], output_path: Path) -> Path:
    """Write SARIF 2.1.0 JSON to disk."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    payload = build_sarif(results)
    output_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    return output_path
