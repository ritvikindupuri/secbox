import type { WorkflowRun } from "./github.ts";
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
