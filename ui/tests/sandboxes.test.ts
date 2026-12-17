import test from "node:test";
import assert from "node:assert/strict";
import {
  buildSessionPrompt,
  craftFocusPrompt,
  createSessionId,
  createTargetFromRepo,
  deriveContainerTelemetry,
  extractSandboxTagFromTitle,
  filterRunsForTarget,
  inspectRepoProfileFromPaths,
} from "../src/lib/sandboxes.ts";
import type { WorkflowJob, WorkflowRun } from "../src/lib/github.ts";

test("createTargetFromRepo builds normalized Target record from URL or slug", () => {
  const target = createTargetFromRepo("https://github.com/ritvikindupuri/AssumeBound.git");
  assert.equal(target.id, "ritvikindupuri/assumebound");
  assert.equal(target.repo, "ritvikindupuri/AssumeBound");
  assert.equal(target.label, "AssumeBound");
});

test("createSessionId produces sbx-prefixed URL-safe session identifier", () => {
  const id = createSessionId(1760000000000, new Uint8Array([0xab, 0x0f]));
  assert.equal(id.startsWith("sbx-"), true);
  assert.equal(id.endsWith("-ab0f"), true);
  assert.match(id, /^sbx-[a-z0-9]+-[0-9a-f]{4}$/);
});

test("extractSandboxTagFromTitle parses both SANDBOX and legacy SPACE workflow run-name formats", () => {
  assert.deepEqual(
    extractSandboxTagFromTitle("SANDBOX sbx-abc123-ff01 · ritvikindupuri/AssumeBound"),
    {
      sessionId: "sbx-abc123-ff01",
      repo: "ritvikindupuri/AssumeBound",
    }
  );
  assert.deepEqual(
    extractSandboxTagFromTitle("SPACE sbx-abc123-ff01 · ritvikindupuri/AssumeBound"),
    {
      sessionId: "sbx-abc123-ff01",
      repo: "ritvikindupuri/AssumeBound",
    }
  );
  assert.equal(extractSandboxTagFromTitle("SecBox DevSecOps Audit & PR Gate"), null);
});

test("buildSessionPrompt merges target instructions with session task prompt", () => {
  assert.equal(buildSessionPrompt("Check IAM", ""), "Check IAM");
  assert.equal(buildSessionPrompt("", "Audit PR #4"), "Audit PR #4");
  assert.equal(
    buildSessionPrompt("Check IAM", "Audit PR #4"),
    "Audit PR #4\n\nTarget Instructions:\nCheck IAM"
  );
});

test("filterRunsForTarget isolates runs matching target repo or session ledger", () => {
  const target = createTargetFromRepo("ritvikindupuri/AssumeBound");
  const runs: WorkflowRun[] = [
    {
      id: 1,
      name: "SecBox DevSecOps Audit & PR Gate",
      display_title: "SANDBOX sbx-111-aa00 · ritvikindupuri/AssumeBound",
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
      display_title: "SANDBOX sbx-222-bb11 · other/repo",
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
  const filtered = filterRunsForTarget(runs, target, []);
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 1);
});

test("deriveContainerTelemetry builds 5-stage Kasm-style checklist across build, scan, and teardown", () => {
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

  const queued = deriveContainerTelemetry({ ...baseRun, status: "queued" }, [], "sbx-q1", "org/repo");
  assert.equal(queued.phase, "queued");
  assert.equal(queued.checklist.length, 6);
  assert.equal(queued.checklist[0].status, "active");

  const runningJobs: WorkflowJob[] = [
    {
      id: 1,
      name: "cyber-audit (test)",
      status: "in_progress",
      conclusion: null,
      html_url: "https://github.com/job/1",
      steps: [
        { number: 1, name: "Checkout SecBox control plane", status: "completed", conclusion: "success" },
        { number: 2, name: "Build hardened cyber-toolbox container", status: "completed", conclusion: "success" },
        { number: 3, name: "Provision ephemeral sandbox workspace", status: "completed", conclusion: "success" },
        { number: 4, name: "Run deterministic Before-Scan (Checkov, Trivy, Bandit, SecBox Semgrep)", status: "completed", conclusion: "success" },
        { number: 5, name: "Run autonomous remediation with Before/After verification", status: "failure", conclusion: "failure" },
      ],
    },
  ];
  const running = deriveContainerTelemetry(baseRun, runningJobs);
  assert.equal(running.phase, "running");
  assert.equal(running.containerAlive, true);
  assert.equal(running.checklist[3].status, "done");

  const failedAgentJobs: WorkflowJob[] = [
    {
      ...runningJobs[0],
      steps: [
        ...(runningJobs[0].steps || []).slice(0, 4),
        { number: 5, name: "Run autonomous remediation with Before/After verification", status: "completed", conclusion: "failure" },
        { number: 6, name: "Destroy ephemeral sandbox container", status: "completed", conclusion: "success" },
      ],
    },
  ];
  const done = deriveContainerTelemetry({ ...baseRun, status: "completed", conclusion: "failure" }, failedAgentJobs);
  assert.equal(done.phase, "destroyed");
  assert.equal(done.containerAlive, false);
  assert.equal(done.checklist[3].status, "done");
  assert.equal(done.checklist[4].status, "error");
  assert.equal(done.checklist[5].status, "done");
});

test("inspectRepoProfileFromPaths detects stacks and crafts Focus prompt with Target Instructions", () => {
  const cloudProfile = inspectRepoProfileFromPaths([
    "README.md",
    "terraform/main.tf",
    "terraform/iam.tf",
    ".github/workflows/ci.yml",
  ]);
  assert.equal(cloudProfile.resolvedRole, "cloud-sec");
  assert.deepEqual(cloudProfile.stacks, ["cloud", "ci"]);
  assert.equal(cloudProfile.keyFiles.includes("terraform/main.tf"), true);

  const crafted = craftFocusPrompt({
    repo: "org/cloud-infra",
    selectedFocus: "auto",
    profile: cloudProfile,
    targetInstructions: "Check AWS KMS permissions closely.",
  });
  assert.match(crafted, /cloud-sec/);
  assert.match(crafted, /terraform\/main\.tf/);
  assert.match(crafted, /Check AWS KMS permissions closely\./);
});
