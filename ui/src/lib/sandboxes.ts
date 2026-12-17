import type { WorkflowJob, WorkflowRun } from "./github.ts";
import { normalizeRepoInput } from "./helpers.ts";

export interface AuditTarget {
  id: string;
  repo: string;
  label: string;
  defaultRole: string;
  defaultPaths: string;
  defaultRef: string;
  customInstructions: string;
  createdAt: string;
}

export interface SandboxSessionRecord {
  sessionId: string;
  targetId: string;
  repo: string;
  prompt: string;
  role: string;
  ref: string;
  paths: string;
  dryRun: boolean;
  dispatchedAt: string;
  runId?: number;
}

export const DEFAULT_TARGETS: AuditTarget[] = [
  createTargetFromRepo("ritvikindupuri/AssumeBound", {
    defaultRole: "cloud-sec",
    customInstructions:
      "Focus on IAM boundaries, Terraform privilege escalation paths, and leaked credentials across commit history.",
  }),
  createTargetFromRepo("ritvikindupuri/my-checkov-policies", {
    defaultRole: "cloud-sec",
    customInstructions: "Verify custom Checkov YAML rules and policy edge cases across recent commits.",
  }),
  createTargetFromRepo("ritvikindupuri/secbox", {
    defaultRole: "auto",
    defaultPaths: "runner,sandboxes,docker,.github,rules",
  }),
];

export function createTargetFromRepo(
  rawRepo: string,
  overrides: Partial<AuditTarget> = {}
): AuditTarget {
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

export function extractSandboxTagFromTitle(
  displayTitle?: string
): { sessionId: string; repo: string } | null {
  if (!displayTitle) return null;
  const match = displayTitle.match(/^(?:SANDBOX|SPACE)\s+([^\s·]+)\s+·\s+(.+)$/);
  if (!match) return null;
  return {
    sessionId: match[1].trim(),
    repo: match[2].trim(),
  };
}

export function buildSessionPrompt(targetInstructions: string, sessionPrompt: string): string {
  const base = targetInstructions.trim();
  const specific = sessionPrompt.trim();
  if (base && specific) {
    if (specific.includes(base)) return specific;
    return `${specific}\n\nTarget Instructions:\n${base}`;
  }
  return specific || base;
}

export interface RepoTreeProfile {
  stacks: string[];
  resolvedRole: "cloud-sec" | "container-sec" | "ai-sec" | "red-team";
  keyFiles: string[];
  summary: string;
}

const SKIP_PATH_SEGMENTS = ["node_modules/", ".git/", "dist/", "build/", "__pycache__/", ".venv/"];

export function inspectRepoProfileFromPaths(paths: string[]): RepoTreeProfile {
  const scores: Record<"cloud" | "container" | "ai" | "ci" | "app", number> = {
    cloud: 0,
    container: 0,
    ai: 0,
    ci: 0,
    app: 0,
  };
  const keyFiles: string[] = [];
  const pushKey = (p: string) => {
    if (keyFiles.length < 14 && !keyFiles.includes(p)) keyFiles.push(p);
  };

  for (const rawPath of paths) {
    const p = rawPath.replace(/\\/g, "/");
    const lower = p.toLowerCase();
    if (SKIP_PATH_SEGMENTS.some((seg) => lower.includes(seg))) continue;
    const base = lower.split("/").pop() || lower;

    if (
      lower.endsWith(".tf") ||
      lower.endsWith(".tfvars") ||
      lower.endsWith(".bicep") ||
      lower.includes("terraform") ||
      lower.includes("iam") ||
      lower.includes("checkov")
    ) {
      scores.cloud += lower.endsWith(".tf") || lower.endsWith(".bicep") ? 2 : 1;
      pushKey(p);
    }

    if (
      base.startsWith("dockerfile") ||
      base === "containerfile" ||
      base.includes("docker-compose") ||
      lower.includes("k8s/") ||
      lower.includes("helm/")
    ) {
      scores.container += 2;
      pushKey(p);
    }

    if (
      base.includes("mcp") ||
      base.includes("agent") ||
      base.includes("llm") ||
      lower.includes("prompts/")
    ) {
      scores.ai += 2;
      pushKey(p);
    }

    if (lower.startsWith(".github/workflows/") || base === "action.yml" || base === "action.yaml") {
      scores.ci += 1;
      pushKey(p);
    }

    if (
      lower.endsWith(".py") ||
      lower.endsWith(".ts") ||
      lower.endsWith(".tsx") ||
      lower.endsWith(".go") ||
      base === "package.json" ||
      base === "pyproject.toml"
    ) {
      scores.app += 1;
      if (base === "package.json" || base === "pyproject.toml") pushKey(p);
    }
  }

  const stacks = (Object.keys(scores) as Array<keyof typeof scores>).filter((k) => scores[k] > 0);
  const specialized = (["cloud", "container", "ai"] as const).filter((k) => scores[k] > 0);

  let resolvedRole: RepoTreeProfile["resolvedRole"] = "red-team";
  if (specialized.length >= 2) {
    resolvedRole = "red-team";
  } else if (specialized[0] === "cloud") {
    resolvedRole = "cloud-sec";
  } else if (specialized[0] === "container") {
    resolvedRole = "container-sec";
  } else if (specialized[0] === "ai") {
    resolvedRole = "ai-sec";
  }

  const summary =
    stacks.length > 0
      ? `${stacks.join(", ")} -> ${resolvedRole}`
      : `general -> ${resolvedRole}`;

  return { stacks, resolvedRole, keyFiles, summary };
}

export function craftFocusPrompt(params: {
  repo: string;
  selectedFocus: string;
  profile: RepoTreeProfile | null;
  targetInstructions: string;
}): string {
  const effectiveFocus =
    params.selectedFocus === "auto"
      ? params.profile?.resolvedRole || "red-team"
      : params.selectedFocus;

  const focusGuidance: Record<string, string> = {
    "cloud-sec":
      "Inspect Terraform/IaC modules, IAM policies, wildcard permissions, public exposure, and Checkov policy coverage.",
    "container-sec":
      "Inspect Dockerfiles, base images, root users, Linux capabilities, docker.sock mounts, and Kubernetes pod security.",
    "ai-sec":
      "Inspect AI/MCP tool handlers, shell/subprocess execution, SSRF/path traversal, prompt-injection boundaries, and secret egress.",
    "red-team":
      "Trace end-to-end attack surface across CI/CD workflows, auth boundaries, secrets in commit history, and exposed execution paths.",
  };

  const parts: string[] = [
    `Perform an in-depth ${effectiveFocus} security audit of ${params.repo}.`,
  ];

  if (params.profile && params.profile.stacks.length > 0) {
    parts.push(`Detected stacks: ${params.profile.stacks.join(", ")}.`);
  }
  if (params.profile && params.profile.keyFiles.length > 0) {
    parts.push(`Prioritize these repository files: ${params.profile.keyFiles.slice(0, 8).join(", ")}.`);
  }

  parts.push(focusGuidance[effectiveFocus] || focusGuidance["red-team"]);
  parts.push("Review recent commits for leaked credentials and cite exact file paths, line numbers, and commit SHAs.");

  const inst = params.targetInstructions.trim();
  if (inst) {
    parts.push(`Target Instructions:\n${inst}`);
  }

  return parts.join("\n\n");
}

export type ContainerPhase =
  | "queued"
  | "building"
  | "mounting"
  | "running"
  | "destroying"
  | "destroyed";

export type StepUiStatus = "pending" | "active" | "done" | "error";

export interface ProvisionChecklistItem {
  id: string;
  label: string;
  detail: string;
  cmd: string;
  status: StepUiStatus;
}

export interface ContainerTelemetry {
  phase: ContainerPhase;
  headline: string;
  activeStepName: string;
  completedSteps: number;
  totalSteps: number;
  containerAlive: boolean;
  progressPct: number;
  checklist: ProvisionChecklistItem[];
}

function stepStatus(
  step: NonNullable<WorkflowJob["steps"]>[number] | undefined,
  runCompleted: boolean
): StepUiStatus {
  if (!step) return runCompleted ? "done" : "pending";
  if (step.status === "in_progress") return "active";
  if (step.status === "completed") {
    return step.conclusion === "failure" ? "error" : "done";
  }
  return "pending";
}

export function deriveContainerTelemetry(
  run: WorkflowRun,
  jobs: WorkflowJob[],
  sessionIdHint?: string,
  targetRepoHint?: string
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

  const checkoutStep = findStep("checkout secbox control plane");
  const pullStep = findStep("pull cached hardened cyber-toolbox");
  const fallbackBuildStep = findStep("build hardened cyber-toolbox container");
  const buildStep =
    fallbackBuildStep &&
    fallbackBuildStep.status !== "queued" &&
    fallbackBuildStep.conclusion !== "skipped"
      ? fallbackBuildStep
      : pullStep || fallbackBuildStep;
  const provStep = findStep("provision ephemeral") || findStep("resolve and checkout");
  const scanStep = findStep("deterministic before-scan");
  const agentStep = findStep("autonomous remediation");
  const destroyStep = findStep("destroy ephemeral");

  const tag = extractSandboxTagFromTitle(run.display_title);
  const sbxId = tag?.sessionId || sessionIdHint || `run-${run.run_number}`;
  const repoSlug = tag?.repo || targetRepoHint || "target";
  const isCompleted = run.status === "completed";

  const checklist: ProvisionChecklistItem[] = [
    {
      id: "alloc",
      label: "Allocate runner & isolated bridge",
      detail: "ubuntu-latest · enable_icc=false",
      cmd: "docker network create --driver bridge --opt com.docker.network.bridge.enable_icc=false cyber-sandbox-net",
      status: checkoutStep ? stepStatus(checkoutStep, isCompleted) : run.status === "queued" ? "active" : "done",
    },
    {
      id: "build",
      label: "Build hardened container image",
      detail: "cyber-toolbox:latest · uid 1001",
      cmd: "docker build -t cyber-toolbox:latest -f docker/Dockerfile.cyber-toolbox docker",
      status: stepStatus(buildStep, isCompleted),
    },
    {
      id: "mount",
      label: "Mount isolated target workspace",
      detail: `/sandboxes/${sbxId} -> /workspace:ro`,
      cmd: `git clone https://github.com/${repoSlug}.git $RUNNER_TEMP/sandboxes/${sbxId}/target-workspace`,
      status: stepStatus(provStep, isCompleted),
    },
    {
      id: "run",
      label: "Execute --network none scanners",
      detail: "Checkov · Trivy · Bandit · Semgrep · Gitleaks",
      cmd: `docker run --rm --cap-drop=ALL --security-opt=no-new-privileges:true --network none --label secbox.session=${sbxId} -v ...:/workspace:ro cyber-toolbox:latest`,
      status:
        scanStep?.status === "in_progress" || agentStep?.status === "in_progress"
          ? "active"
          : agentStep?.status === "completed"
            ? stepStatus(agentStep, isCompleted)
            : stepStatus(scanStep, isCompleted),
    },
    {
      id: "destroy",
      label: "Destroy container & shred workspace",
      detail: "docker rm -f · 0 retained state",
      cmd: `docker ps -aq --filter label=secbox.session=${sbxId} | xargs -r docker rm -f && rm -rf $SANDBOX_ROOT_DIR`,
      status: destroyStep
        ? stepStatus(destroyStep, isCompleted)
        : isCompleted
          ? "done"
          : "pending",
    },
  ];

  if (isCompleted) {
    return {
      phase: "destroyed",
      headline:
        run.conclusion === "success"
          ? "Container destroyed cleanly (0 retained state)"
          : `Container torn down (${run.conclusion || "completed"})`,
      activeStepName: destroyStep?.name || "Session finalized",
      completedSteps,
      totalSteps,
      containerAlive: false,
      progressPct: 100,
      checklist,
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
      progressPct: 92,
      checklist,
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
          ? "Container active · --network none · running static & commit scanners"
          : "Container handoff · Gemini analyzing findings & commit history",
      activeStepName: activeStep?.name || scanStep?.name || "Scanning inside container",
      completedSteps,
      totalSteps,
      containerAlive: true,
      progressPct: totalSteps > 0 ? Math.max(58, Math.round((completedSteps / totalSteps) * 100)) : 68,
      checklist,
    };
  }

  if (provStep?.status === "in_progress" || (buildStep?.status === "completed" && provStep?.status !== "completed")) {
    return {
      phase: "mounting",
      headline: `Staging ${repoSlug} into ephemeral sandbox directory`,
      activeStepName: activeStep?.name || provStep?.name || "Provisioning workspace",
      completedSteps,
      totalSteps,
      containerAlive: true,
      progressPct: 42,
      checklist,
    };
  }

  if (buildStep?.status === "in_progress" || steps.some((s) => s.status === "completed" || s.status === "in_progress")) {
    return {
      phase: "building",
      headline: "Building cyber-toolbox:latest container image",
      activeStepName: activeStep?.name || buildStep?.name || "Preparing runner",
      completedSteps,
      totalSteps,
      containerAlive: false,
      progressPct: 22,
      checklist,
    };
  }

  return {
    phase: "queued",
    headline: "Provisioning GitHub Actions runner for isolated container",
    activeStepName: "Waiting for runner allocation",
    completedSteps: 0,
    totalSteps,
    containerAlive: false,
    progressPct: 8,
    checklist,
  };
}

export function filterRunsForTarget(
  runs: WorkflowRun[],
  target: AuditTarget,
  sessions: SandboxSessionRecord[]
): WorkflowRun[] {
  const targetSlug = target.repo.toLowerCase();
  const knownSessionIds = new Set(
    sessions.filter((s) => s.targetId === target.id).map((s) => s.sessionId.toLowerCase())
  );
  const linkedRunIds = new Set(
    sessions
      .filter((s) => s.targetId === target.id && typeof s.runId === "number")
      .map((s) => s.runId as number)
  );

  return runs.filter((run) => {
    if (linkedRunIds.has(run.id)) return true;
    const tag = extractSandboxTagFromTitle(run.display_title);
    if (!tag) return false;
    return tag.repo.toLowerCase() === targetSlug || knownSessionIds.has(tag.sessionId.toLowerCase());
  });
}
