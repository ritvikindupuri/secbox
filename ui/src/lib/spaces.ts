import type { WorkflowJob, WorkflowRun } from "./github.ts";
import { normalizeRepoInput } from "./helpers.ts";

export interface SandboxSpace {
  id: string;
  repo: string;
  label: string;
  defaultRole: string;
  defaultPaths: string;
  defaultRef: string;
  customInstructions: string;
  createdAt: string;
}

export interface SpaceSessionRecord {
  sessionId: string;
  spaceId: string;
  repo: string;
  prompt: string;
  role: string;
  ref: string;
  paths: string;
  dryRun: boolean;
  dispatchedAt: string;
  runId?: number;
}

export const DEFAULT_SPACES: SandboxSpace[] = [
  createSpaceFromRepo("ritvikindupuri/AssumeBound", {
    defaultRole: "cloud-sec",
    customInstructions:
      "Focus on IAM boundaries, Terraform privilege escalation paths, and leaked credentials across commit history.",
  }),
  createSpaceFromRepo("ritvikindupuri/my-checkov-policies", {
    defaultRole: "cloud-sec",
    customInstructions: "Verify custom Checkov YAML rules and policy edge cases across recent commits.",
  }),
  createSpaceFromRepo("ritvikindupuri/secbox", {
    defaultRole: "auto",
    defaultPaths: "runner,sandboxes,docker,.github,rules",
  }),
];

export function createSpaceFromRepo(
  rawRepo: string,
  overrides: Partial<SandboxSpace> = {}
): SandboxSpace {
  const repo = normalizeRepoInput(rawRepo);
  if (!repo || !repo.includes("/")) {
    throw new Error("Enter a valid repository slug (owner/repo) or GitHub URL.");
  }
  const parts = repo.split("/");
  const shortLabel = parts[parts.length - 1] || repo;
  return {
    id: repo.toLowerCase(),
    repo,
    label: overrides.label?.trim() || shortLabel,
    defaultRole: overrides.defaultRole ?? "auto",
    defaultPaths: overrides.defaultPaths ?? "",
    defaultRef: overrides.defaultRef ?? "",
    customInstructions: overrides.customInstructions ?? "",
    createdAt: overrides.createdAt || new Date().toISOString(),
  };
}

export function createSessionId(nowMs = Date.now(), randomBytes?: Uint8Array): string {
  const ts = Math.max(0, Math.floor(nowMs / 1000)).toString(36);
  let suffix = "";
  if (randomBytes && randomBytes.length >= 2) {
    suffix = Array.from(randomBytes.slice(0, 2))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } else if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.getRandomValues) {
    const buf = new Uint8Array(2);
    globalThis.crypto.getRandomValues(buf);
    suffix = Array.from(buf)
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } else {
    suffix = Math.floor(Math.random() * 0xffff)
      .toString(16)
      .padStart(4, "0");
  }
  return `sbx-${ts}-${suffix}`;
}

export function extractSpaceTagFromTitle(
  displayTitle?: string
): { sessionId: string; repo: string } | null {
  if (!displayTitle) return null;
  const match = displayTitle.match(/^SPACE\s+([^\s·]+)\s+·\s+(.+)$/);
  if (!match) return null;
  return {
    sessionId: match[1].trim(),
    repo: match[2].trim(),
  };
}

export function buildSessionPrompt(spaceInstructions: string, sessionPrompt: string): string {
  const base = spaceInstructions.trim();
  const specific = sessionPrompt.trim();
  if (base && specific) {
    return `${specific}\n\nSpace Instructions:\n${base}`;
  }
  return specific || base;
}

export type ContainerPhase =
  | "queued"
  | "building"
  | "mounting"
  | "running"
  | "destroying"
  | "destroyed";

export interface ContainerTelemetry {
  phase: ContainerPhase;
  headline: string;
  activeStepName: string;
  completedSteps: number;
  totalSteps: number;
  containerAlive: boolean;
  progressPct: number;
}

export function deriveContainerTelemetry(
  run: WorkflowRun,
  jobs: WorkflowJob[]
): ContainerTelemetry {
  const auditJob =
    jobs.find((j) => j.name.toLowerCase().includes("cyber-audit")) ||
    jobs[jobs.length - 1];
  const steps = auditJob?.steps || [];
  const totalSteps = steps.length;
  const completedSteps = steps.filter((s) => s.status === "completed").length;
  const activeStep = steps.find((s) => s.status === "in_progress");

  const findStep = (needle: string) =>
    steps.find((s) => s.name.toLowerCase().includes(needle.toLowerCase()));

  const buildStep = findStep("build hardened cyber-toolbox container");
  const provStep = findStep("provision ephemeral space sandbox");
  const scanStep = findStep("deterministic before-scan");
  const agentStep = findStep("autonomous remediation");
  const destroyStep = findStep("destroy ephemeral space sandbox");

  if (run.status === "completed") {
    return {
      phase: "destroyed",
      headline:
        run.conclusion === "success"
          ? "Sandbox destroyed (0 retained state)"
          : `Sandbox torn down (${run.conclusion || "completed"})`,
      activeStepName: destroyStep?.name || "Session finalized",
      completedSteps,
      totalSteps,
      containerAlive: false,
      progressPct: 100,
    };
  }

  if (destroyStep?.status === "in_progress" || destroyStep?.status === "completed") {
    return {
      phase: "destroying",
      headline: "Removing container (docker rm -f) & shredding workspace",
      activeStepName: activeStep?.name || destroyStep.name,
      completedSteps,
      totalSteps,
      containerAlive: false,
      progressPct: 90,
    };
  }

  if (
    scanStep?.status === "in_progress" ||
    agentStep?.status === "in_progress" ||
    (scanStep?.status === "completed" && agentStep?.status !== "completed")
  ) {
    return {
      phase: "running",
      headline:
        scanStep?.status === "in_progress"
          ? "Container running offline scanners (--network none)"
          : "Agent verifying findings & commit history",
      activeStepName: activeStep?.name || scanStep?.name || "Scanning",
      completedSteps,
      totalSteps,
      containerAlive: true,
      progressPct: totalSteps > 0 ? Math.max(55, Math.round((completedSteps / totalSteps) * 100)) : 65,
    };
  }

  if (provStep?.status === "in_progress" || (buildStep?.status === "completed" && provStep?.status !== "completed")) {
    return {
      phase: "mounting",
      headline: "Cloning pinned target into isolated Space directory",
      activeStepName: activeStep?.name || provStep?.name || "Provisioning workspace",
      completedSteps,
      totalSteps,
      containerAlive: true,
      progressPct: 40,
    };
  }

  if (buildStep?.status === "in_progress" || steps.some((s) => s.status === "completed" || s.status === "in_progress")) {
    return {
      phase: "building",
      headline: "Building cyber-toolbox:latest & isolated bridge",
      activeStepName: activeStep?.name || buildStep?.name || "Preparing runner",
      completedSteps,
      totalSteps,
      containerAlive: false,
      progressPct: 20,
    };
  }

  return {
    phase: "queued",
    headline: "Waiting for GitHub Actions runner allocation",
    activeStepName: "Queued",
    completedSteps: 0,
    totalSteps,
    containerAlive: false,
    progressPct: 6,
  };
}

export function filterRunsForSpace(
  runs: WorkflowRun[],
  space: SandboxSpace,
  sessions: SpaceSessionRecord[]
): WorkflowRun[] {
  const targetSlug = space.repo.toLowerCase();
  const knownSessionIds = new Set(
    sessions.filter((s) => s.spaceId === space.id).map((s) => s.sessionId.toLowerCase())
  );
  const linkedRunIds = new Set(
    sessions
      .filter((s) => s.spaceId === space.id && typeof s.runId === "number")
      .map((s) => s.runId as number)
  );

  return runs.filter((run) => {
    if (linkedRunIds.has(run.id)) return true;
    const tag = extractSpaceTagFromTitle(run.display_title);
    if (!tag) return false;
    return tag.repo.toLowerCase() === targetSlug || knownSessionIds.has(tag.sessionId.toLowerCase());
  });
}
