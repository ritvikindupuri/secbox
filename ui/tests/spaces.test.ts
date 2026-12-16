import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSessionPrompt,
  createSessionId,
  createSpaceFromRepo,
  deriveContainerTelemetry,
  extractSpaceTagFromTitle,
  filterRunsForSpace,
} from "../src/lib/spaces.ts";
import type { WorkflowJob, WorkflowRun } from "../src/lib/github.ts";

test("createSpaceFromRepo builds normalized Space record from URL or slug", () => {
  const space = createSpaceFromRepo("https://github.com/ritvikindupuri/AssumeBound.git");
  assert.equal(space.id, "ritvikindupuri/assumebound");
  assert.equal(space.repo, "ritvikindupuri/AssumeBound");
  assert.equal(space.label, "AssumeBound");
});

test("createSessionId produces sbx-prefixed URL-safe session identifier", () => {
  const id = createSessionId(1760000000000, new Uint8Array([0xab, 0x0f]));
  assert.equal(id.startsWith("sbx-"), true);
  assert.equal(id.endsWith("-ab0f"), true);
  assert.match(id, /^sbx-[a-z0-9]+-[0-9a-f]{4}$/);
});

test("extractSpaceTagFromTitle parses workflow run-name format", () => {
  const parsed = extractSpaceTagFromTitle("SPACE sbx-abc123-ff01 · ritvikindupuri/AssumeBound");
  assert.deepEqual(parsed, {
    sessionId: "sbx-abc123-ff01",
    repo: "ritvikindupuri/AssumeBound",
  });
  assert.equal(extractSpaceTagFromTitle("SecBox DevSecOps Audit & PR Gate"), null);
});

test("buildSessionPrompt merges Space instructions with session task prompt", () => {
  assert.equal(buildSessionPrompt("Check IAM", ""), "Check IAM");
  assert.equal(buildSessionPrompt("", "Audit PR #4"), "Audit PR #4");
  assert.equal(
    buildSessionPrompt("Check IAM", "Audit PR #4"),
    "Audit PR #4\n\nSpace Instructions:\nCheck IAM"
  );
});

test("filterRunsForSpace isolates runs matching Space repo or session ledger", () => {
  const space = createSpaceFromRepo("ritvikindupuri/AssumeBound");
  const runs: WorkflowRun[] = [
    {
      id: 1,
      name: "SecBox DevSecOps Audit & PR Gate",
      display_title: "SPACE sbx-111-aa00 · ritvikindupuri/AssumeBound",
      workflow_id: 1,
      path: ".github/workflows/cyber-audit.yml",
      status: "completed",
      conclusion: "success",
      event: "workflow_dispatch",
      head_branch: "main",
      head_sha: "abc",
      html_url: "https://github.com/test/1",
      created_at: "2026-12-16T00:00:00Z",
      updated_at: "2026-12-16T00:01:00Z",
      run_number: 10,
    },
    {
      id: 2,
      name: "SecBox DevSecOps Audit & PR Gate",
      display_title: "SPACE sbx-222-bb11 · other/repo",
      workflow_id: 1,
      path: ".github/workflows/cyber-audit.yml",
      status: "completed",
      conclusion: "failure",
      event: "workflow_dispatch",
      head_branch: "main",
      head_sha: "def",
      html_url: "https://github.com/test/2",
      created_at: "2026-12-16T00:00:00Z",
      updated_at: "2026-12-16T00:01:00Z",
      run_number: 11,
    },
  ];
  const filtered = filterRunsForSpace(runs, space, []);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 1);
});

test("deriveContainerTelemetry transitions accurately across container build, scan, and teardown", () => {
  const baseRun: WorkflowRun = {
    id: 99,
    name: "SecBox DevSecOps Audit & PR Gate",
    workflow_id: 1,
    path: ".github/workflows/cyber-audit.yml",
    status: "in_progress",
    conclusion: null,
    event: "workflow_dispatch",
    head_branch: "main",
    head_sha: "abc",
    html_url: "https://github.com/test/99",
    created_at: "2026-12-16T00:00:00Z",
    updated_at: "2026-12-16T00:00:30Z",
    run_number: 5,
  };

  assert.equal(deriveContainerTelemetry({ ...baseRun, status: "queued" }, []).phase, "queued");

  const buildingJobs: WorkflowJob[] = [
    {
      id: 1,
      name: "cyber-audit (test)",
      status: "in_progress",
      conclusion: null,
      html_url: "https://github.com/job/1",
      steps: [
        { number: 1, name: "Checkout SecBox control plane", status: "completed", conclusion: "success" },
        { number: 2, name: "Build hardened cyber-toolbox container", status: "in_progress", conclusion: null },
      ],
    },
  ];
  const buildState = deriveContainerTelemetry(baseRun, buildingJobs);
  assert.equal(buildState.phase, "building");
  assert.equal(buildState.containerAlive, false);

  const runningJobs: WorkflowJob[] = [
    {
      id: 1,
      name: "cyber-audit (test)",
      status: "in_progress",
      conclusion: null,
      html_url: "https://github.com/job/1",
      steps: [
        { number: 1, name: "Build hardened cyber-toolbox container", status: "completed", conclusion: "success" },
        { number: 2, name: "Provision ephemeral Space sandbox workspace", status: "completed", conclusion: "success" },
        { number: 3, name: "Run deterministic Before-Scan (Checkov, Trivy, Bandit, SecBox Semgrep)", status: "in_progress", conclusion: null },
      ],
    },
  ];
  const runState = deriveContainerTelemetry(baseRun, runningJobs);
  assert.equal(runState.phase, "running");
  assert.equal(runState.containerAlive, true);

  const doneState = deriveContainerTelemetry({ ...baseRun, status: "completed", conclusion: "success" }, runningJobs);
  assert.equal(doneState.phase, "destroyed");
  assert.equal(doneState.containerAlive, false);
});
