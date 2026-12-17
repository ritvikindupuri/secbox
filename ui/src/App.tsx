import { FormEvent, KeyboardEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  Eye,
  EyeOff,
  FolderGit2,
  KeyRound,
  Play,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import {
  craftPromptWithGemini,
  GitHubClient,
  GitHubRepo,
  RepoCommit,
  RepoContentItem,
  RepoSecretMeta,
  WorkflowJob,
  WorkflowRun,
} from "./lib/github";
import {
  extractCronFromWorkflowYaml,
  normalizeRepoInput,
  parseTargetReposVar,
  updateCronInWorkflowYaml,
} from "./lib/helpers";
import {
  AuditTarget,
  buildSessionPrompt,
  createSessionId,
  createTargetFromRepo,
  DEFAULT_TARGETS,
  extractSandboxTagFromTitle,
  filterRunsForTarget,
  inspectRepoProfileFromPaths,
  RepoTreeProfile,
  SandboxSessionRecord,
} from "./lib/sandboxes";
import { RunItem } from "./components/RunItem";
import { ContainerStage } from "./components/ContainerStage";

type ViewMode = "target" | "schedule" | "settings";

const MODEL_OPTIONS = [
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
  "gemini-4-hydrogen",
];

const CRON_PRESETS = [
  { label: "Nightly · 01:30 UTC", cron: "30 1 * * *" },
  { label: "Weekdays · 03:00 UTC", cron: "0 3 * * 1-5" },
  { label: "Daily · 06:00 UTC", cron: "0 6 * * *" },
];

const RULE_FOLDERS = ["rules/semgrep", "rules/checkov", "rules/falco", "rules/yara"];

const FOCUS_OPTIONS = [
  { id: "auto", label: "Auto-detect" },
  { id: "red-team", label: "Attack surface" },
  { id: "cloud-sec", label: "Cloud / IAM" },
  { id: "container-sec", label: "Containers / K8s" },
  { id: "ai-sec", label: "AI / MCP" },
];

function loadSavedTargets(): AuditTarget[] {
  try {
    const raw =
      localStorage.getItem("secbox_targets_v2") || localStorage.getItem("secbox_spaces_v1");
    if (raw) {
      const parsed = JSON.parse(raw) as AuditTarget[];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // fall back to default targets
  }
  return DEFAULT_TARGETS;
}

function loadSavedSessions(): SandboxSessionRecord[] {
  try {
    const raw = localStorage.getItem("secbox_sessions_v1");
    if (raw) {
      const parsed = JSON.parse(raw) as SandboxSessionRecord[];
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return [];
}

export default function App() {
  const [controlPlane, setControlPlane] = useState(
    () =>
      localStorage.getItem("secbox_control_plane") ||
      (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_CONTROL_REPO ||
      ""
  );
  const [token, setToken] = useState(() => sessionStorage.getItem("secbox_pat") || "");
  const [showPat, setShowPat] = useState(false);
  const [viewerLogin, setViewerLogin] = useState("");
  const [view, setView] = useState<ViewMode>("target");

  const [banner, setBanner] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [saving, setSaving] = useState(false);

  // Targets & Ephemeral Sandbox Session Ledger
  const [targets, setTargets] = useState<AuditTarget[]>(loadSavedTargets);
  const [activeTargetId, setActiveTargetId] = useState<string>(
    () =>
      localStorage.getItem("secbox_active_target") ||
      localStorage.getItem("secbox_active_space") ||
      loadSavedTargets()[0]?.id ||
      ""
  );
  const [sessions, setSessions] = useState<SandboxSessionRecord[]>(loadSavedSessions);
  const [addingTarget, setAddingTarget] = useState(false);
  const [newTargetInput, setNewTargetInput] = useState("");
  const [runScopeFilter, setRunScopeFilter] = useState<"target" | "all">("target");

  // Session Launcher Controls
  const [sessionPrompt, setSessionPrompt] = useState("");
  const [targetRef, setTargetRef] = useState("");
  const [targetPaths, setTargetPaths] = useState("");
  const [role, setRole] = useState("auto");
  const [runtimeBackend, setRuntimeBackend] = useState<"docker" | "space">("docker");
  const [dryRun, setDryRun] = useState(false);
  const [showInstructions, setShowInstructions] = useState(false);
  const [userRepos, setUserRepos] = useState<GitHubRepo[]>([]);
  const [targetCommits, setTargetCommits] = useState<RepoCommit[]>([]);
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [liveRunJobs, setLiveRunJobs] = useState<Record<number, WorkflowJob[]>>({});
  const [pendingSession, setPendingSession] = useState<SandboxSessionRecord | null>(null);
  const [repoCache, setRepoCache] = useState<
    Record<
      string,
      {
        profile: RepoTreeProfile;
        readme: string;
        fileExcerpts: Array<{ path: string; content: string }>;
        recentCommits: string[];
      }
    >
  >({});
  const [inspectingRepo, setInspectingRepo] = useState(false);
  const [craftingPrompt, setCraftingPrompt] = useState(false);
  const [detectedNote, setDetectedNote] = useState("");

  // Schedule & Fleet
  const [fleetRepos, setFleetRepos] = useState<string[]>([]);
  const [newFleetRepo, setNewFleetRepo] = useState("");
  const [cronInput, setCronInput] = useState("30 1 * * *");
  const [workflowSha, setWorkflowSha] = useState("");
  const [workflowText, setWorkflowText] = useState("");
  const [ruleFiles, setRuleFiles] = useState<RepoContentItem[]>([]);
  const [selectedRulePath, setSelectedRulePath] = useState("");
  const [selectedRuleText, setSelectedRuleText] = useState("");

  // Settings & Encrypted Keys
  const [geminiKeyInput, setGeminiKeyInput] = useState("");
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [cacheGeminiSession, setCacheGeminiSession] = useState(
    () => Boolean(sessionStorage.getItem("secbox_gemini_session"))
  );
  const [sessionGeminiKey, setSessionGeminiKey] = useState(
    () => sessionStorage.getItem("secbox_gemini_session") || ""
  );
  const [targetTokenInput, setTargetTokenInput] = useState("");
  const [showTargetToken, setShowTargetToken] = useState(false);
  const [geminiSecretMeta, setGeminiSecretMeta] = useState<RepoSecretMeta | null>(null);
  const [targetTokenMeta, setTargetTokenMeta] = useState<RepoSecretMeta | null>(null);
  const [spaceTokenInput, setSpaceTokenInput] = useState("");
  const [showSpaceToken, setShowSpaceToken] = useState(false);
  const [spaceTokenMeta, setSpaceTokenMeta] = useState<RepoSecretMeta | null>(null);
  const [spaceApiUrl, setSpaceApiUrl] = useState("");
  const [spaceTemplate, setSpaceTemplate] = useState("cyber-toolbox:latest");
  const [primaryModel, setPrimaryModel] = useState("gemini-3.8-flash");

  const activeTarget = useMemo(
    () => targets.find((t) => t.id === activeTargetId) || targets[0],
    [targets, activeTargetId]
  );

  const [owner, repo] = useMemo(() => {
    const slug = normalizeRepoInput(controlPlane);
    if (!slug || !slug.includes("/")) return ["", ""];
    const parts = slug.split("/");
    return [parts[0] || "", parts[1] || ""];
  }, [controlPlane]);
  const hasControlRepo = Boolean(owner && repo);

  const client = useMemo(() => new GitHubClient(token), [token]);

  const inspectRepoContext = useCallback(
    async (repoSlug: string) => {
      const key = repoSlug.toLowerCase();
      if (repoCache[key]) return repoCache[key];
      const [tOwner, tRepo] = repoSlug.split("/");
      if (!tOwner || !tRepo) return null;
      setInspectingRepo(true);
      try {
        const [paths, readme, commits] = await Promise.all([
          client.getRepoTree(tOwner, tRepo),
          client.getReadme(tOwner, tRepo),
          client.listCommits(tOwner, tRepo).catch(() => [] as RepoCommit[]),
        ]);
        const profile = inspectRepoProfileFromPaths(paths);
        const excerptResults = await Promise.all(
          profile.keyFiles.slice(0, 4).map(async (relPath) => {
            try {
              const f = await client.getFile(tOwner, tRepo, relPath);
              return { path: relPath, content: f.text.slice(0, 1400) };
            } catch {
              return null;
            }
          })
        );
        const entry = {
          profile,
          readme,
          fileExcerpts: excerptResults.filter((x): x is { path: string; content: string } => x !== null),
          recentCommits: commits.slice(0, 6).map((c) => `${c.sha.slice(0, 7)} ${c.commit.message.split("\n")[0]}`),
        };
        setRepoCache((prev) => ({ ...prev, [key]: entry }));
        return entry;
      } catch {
        return null;
      } finally {
        setInspectingRepo(false);
      }
    },
    [client, repoCache]
  );

  // Sync launcher defaults and inspect target stack when switching targets
  useEffect(() => {
    if (!activeTarget) return;
    const defaultRole = activeTarget.defaultRole || "auto";
    setRole(defaultRole);
    setTargetPaths(activeTarget.defaultPaths || "");
    setTargetRef(activeTarget.defaultRef || "");
    setTargetCommits([]);
    setDetectedNote("");
    void inspectRepoContext(activeTarget.repo).then((ctx) => {
      if (ctx) {
        setDetectedNote(ctx.profile.summary);
      }
    });
  }, [activeTarget?.id]);

  const refreshAll = useCallback(async () => {
    setSyncing(true);
    try {
      let activeOwner = owner;
      let activeRepo = repo;

      if (token.trim()) {
        try {
          const [viewer, repos] = await Promise.all([client.getViewer(), client.listUserRepos()]);
          setViewerLogin(viewer.login);
          setUserRepos(repos);

          if (!activeOwner || !activeRepo) {
            const matchedFork =
              repos.find((r) => r.full_name.toLowerCase().endsWith("/secbox"))?.full_name ||
              `${viewer.login}/secbox`;
            const parts = matchedFork.split("/");
            activeOwner = parts[0] || viewer.login;
            activeRepo = parts[1] || "secbox";
            setControlPlane(matchedFork);
          }

          const [runsData, fleetVal, modelVal, spaceUrlVal, spaceTplVal, wf, gkMeta, ttMeta, stMeta] =
            await Promise.all([
              client.listRuns(activeOwner, activeRepo, 25).catch(() => [] as WorkflowRun[]),
              client.getVariable(activeOwner, activeRepo, "SECBOX_TARGET_REPOS"),
              client.getVariable(activeOwner, activeRepo, "GEMINI_MODEL"),
              client.getVariable(activeOwner, activeRepo, "SPACE_API_URL"),
              client.getVariable(activeOwner, activeRepo, "SPACE_TEMPLATE"),
              client.getFile(activeOwner, activeRepo, ".github/workflows/cyber-audit.yml"),
              client.getSecretMeta(activeOwner, activeRepo, "GEMINI_API_KEY"),
              client.getSecretMeta(activeOwner, activeRepo, "SECBOX_TARGET_TOKEN"),
              client.getSecretMeta(activeOwner, activeRepo, "SPACE_API_TOKEN"),
            ]);
          setRuns(runsData);
          setFleetRepos(parseTargetReposVar(fleetVal || ""));
          if (modelVal) setPrimaryModel(modelVal);
          if (spaceUrlVal !== null) setSpaceApiUrl(spaceUrlVal);
          if (spaceTplVal) setSpaceTemplate(spaceTplVal);
          setWorkflowSha(wf.sha);
          setWorkflowText(wf.text);
          const currentCron = extractCronFromWorkflowYaml(wf.text);
          if (currentCron) setCronInput(currentCron);
          setGeminiSecretMeta(gkMeta);
          setTargetTokenMeta(ttMeta);
          setSpaceTokenMeta(stMeta);
        } catch (authErr) {
          setViewerLogin("");
          setBanner({
            kind: "info",
            text: `Verify your Control Repository & GitHub PAT in Settings & Keys (${
              authErr instanceof Error ? authErr.message : "check token"
            }).`,
          });
        }
      } else {
        setViewerLogin("");
        if (activeOwner && activeRepo) {
          const runsData = await client
            .listRuns(activeOwner, activeRepo, 25)
            .catch(() => [] as WorkflowRun[]);
          setRuns(runsData);
        } else {
          setRuns([]);
        }
      }
    } finally {
      setSyncing(false);
    }
  }, [client, owner, repo, token]);

  useEffect(() => {
    if (hasControlRepo) {
      localStorage.setItem("secbox_control_plane", `${owner}/${repo}`);
    } else {
      localStorage.removeItem("secbox_control_plane");
    }
  }, [hasControlRepo, owner, repo]);

  useEffect(() => {
    localStorage.setItem("secbox_targets_v2", JSON.stringify(targets));
  }, [targets]);

  useEffect(() => {
    if (activeTargetId) localStorage.setItem("secbox_active_target", activeTargetId);
  }, [activeTargetId]);

  useEffect(() => {
    localStorage.setItem("secbox_sessions_v1", JSON.stringify(sessions.slice(0, 60)));
  }, [sessions]);

  useEffect(() => {
    sessionStorage.setItem("secbox_pat", token);
  }, [token]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  // Link runs back to locally created sandbox sessions using workflow display_title session IDs
  useEffect(() => {
    if (runs.length === 0 || sessions.length === 0) return;
    let changed = false;
    const bySessionId = new Map<string, number>();
    for (const run of runs) {
      const tag = extractSandboxTagFromTitle(run.display_title);
      if (tag) bySessionId.set(tag.sessionId.toLowerCase(), run.id);
    }
    const next = sessions.map((s) => {
      const matchedId = bySessionId.get(s.sessionId.toLowerCase());
      if (matchedId && s.runId !== matchedId) {
        changed = true;
        return { ...s, runId: matchedId };
      }
      return s;
    });
    if (changed) setSessions(next);
    if (pendingSession && bySessionId.has(pendingSession.sessionId.toLowerCase())) {
      setPendingSession(null);
    }
  }, [runs, sessions, pendingSession]);

  // Lazy-load Detection-as-Code files when opening Fleet & Schedule
  useEffect(() => {
    if (view !== "schedule" || ruleFiles.length > 0 || !hasControlRepo) return;
    void Promise.all(
      RULE_FOLDERS.map((folder) => client.listDirectory(owner, repo, folder).catch(() => []))
    ).then((lists) => setRuleFiles(lists.flat().filter((item) => item.type === "file")));
  }, [view, ruleFiles.length, hasControlRepo, client, owner, repo]);

  // Poll runs and active jobs every 3.5s while any sandbox container is provisioning/running
  useEffect(() => {
    const activeRuns = runs.filter((r) => r.status !== "completed");
    if (!hasControlRepo || (activeRuns.length === 0 && !pendingSession)) return;

    const poll = () => {
      void client.listRuns(owner, repo, 25).then(setRuns).catch(() => undefined);
      for (const activeRun of activeRuns.slice(0, 2)) {
        void client
          .listJobs(owner, repo, activeRun.id)
          .then((jobs) => setLiveRunJobs((prev) => ({ ...prev, [activeRun.id]: jobs })))
          .catch(() => undefined);
      }
    };
    poll();
    const timer = window.setInterval(poll, 3500);
    return () => window.clearInterval(timer);
  }, [runs.map((r) => `${r.id}:${r.status}`).join(","), pendingSession, client, owner, repo]);

  async function loadTargetCommits(slugRaw: string) {
    const slug = normalizeRepoInput(slugRaw);
    const [tOwner, tRepo] = slug.split("/");
    if (!tOwner || !tRepo) return;
    try {
      setTargetCommits(await client.listCommits(tOwner, tRepo));
    } catch {
      setTargetCommits([]);
    }
  }

  function handleAddTarget(rawSlug: string) {
    setBanner(null);
    try {
      const created = createTargetFromRepo(rawSlug);
      const existing = targets.find((t) => t.id === created.id);
      if (existing) {
        setActiveTargetId(existing.id);
      } else {
        setTargets((prev) => [created, ...prev]);
        setActiveTargetId(created.id);
      }
      setNewTargetInput("");
      setAddingTarget(false);
      setView("target");
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Invalid repository" });
    }
  }

  function handleRemoveTarget(id: string) {
    if (targets.length <= 1) return;
    const remaining = targets.filter((t) => t.id !== id);
    setTargets(remaining);
    if (activeTargetId === id && remaining[0]) {
      setActiveTargetId(remaining[0].id);
    }
  }

  function updateActiveTarget(patch: Partial<AuditTarget>) {
    if (!activeTarget) return;
    setTargets((prev) => prev.map((t) => (t.id === activeTarget.id ? { ...t, ...patch } : t)));
  }

  async function handleSelectFocus(nextRole: string) {
    setRole(nextRole);
    if (!activeTarget) return;

    // Auto-detect should inspect the repository automatically and let the 2-pass runner handle the prompt
    // unless the user explicitly enabled a browser-tab Gemini key to preview an AI-crafted prompt here.
    setCraftingPrompt(true);
    try {
      const ctx = await inspectRepoContext(activeTarget.repo);
      if (ctx) {
        setDetectedNote(ctx.profile.summary);
      }

      if (nextRole === "auto" && !sessionGeminiKey.trim()) {
        setSessionPrompt("");
        return;
      }

      if (sessionGeminiKey.trim() && ctx) {
        const focusOption = FOCUS_OPTIONS.find((f) => f.id === nextRole);
        const resolvedLabel =
          nextRole === "auto"
            ? `Auto-detect (${ctx.profile.resolvedRole})`
            : focusOption?.label || nextRole;
        try {
          const aiCrafted = await craftPromptWithGemini({
            apiKey: sessionGeminiKey,
            model: primaryModel,
            repo: activeTarget.repo,
            focusLabel: resolvedLabel,
            stacks: ctx.profile.stacks,
            keyFiles: ctx.profile.keyFiles,
            fileExcerpts: ctx.fileExcerpts,
            recentCommits: ctx.recentCommits,
            readme: ctx.readme,
            targetInstructions: activeTarget.customInstructions,
          });
          setSessionPrompt(aiCrafted);
          return;
        } catch (err) {
          setBanner({
            kind: "error",
            text: `Live prompt analysis failed (${
              err instanceof Error ? err.message : "check Gemini key"
            }). Runner Pass-1 AI will still analyze on launch.`,
          });
        }
      }
    } finally {
      setCraftingPrompt(false);
    }
  }

  async function launchSandboxSession() {
    if (!activeTarget) return;
    if (!token.trim()) {
      setView("settings");
      setBanner({ kind: "error", text: "Add your GitHub PAT in Settings & Keys before launching a sandbox." });
      return;
    }

    const sessionId = createSessionId();
    const combinedPrompt = buildSessionPrompt(activeTarget.customInstructions, sessionPrompt);
    const cachedProfile = repoCache[activeTarget.repo.toLowerCase()]?.profile;
    const effectiveRole = role === "auto" && cachedProfile ? cachedProfile.resolvedRole : role;

    setSaving(true);
    setBanner(null);
    try {
      await client.dispatchWorkflow(owner, repo, "cyber-audit.yml", "main", {
        repo: activeTarget.repo,
        target_label: activeTarget.repo,
        session_id: sessionId,
        target_ref: targetRef.trim(),
        target_paths: targetPaths.trim(),
        role: effectiveRole,
        runtime_backend: runtimeBackend,
        dry_run: dryRun ? "true" : "false",
        task_prompt: combinedPrompt,
      });

      const record: SandboxSessionRecord = {
        sessionId,
        targetId: activeTarget.id,
        repo: activeTarget.repo,
        prompt: sessionPrompt.trim(),
        role: effectiveRole,
        ref: targetRef.trim(),
        paths: targetPaths.trim(),
        dryRun,
        runtime: runtimeBackend,
        dispatchedAt: new Date().toISOString(),
      };
      setSessions((prev) => [record, ...prev]);
      setPendingSession(record);
      setSessionPrompt("");
      setTimeout(() => void refreshAll(), 1200);
      setTimeout(() => void refreshAll(), 3200);
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Could not launch container" });
    } finally {
      setSaving(false);
    }
  }

  function handleComposerSubmit(e: FormEvent) {
    e.preventDefault();
    void launchSandboxSession();
  }

  function handleComposerKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      void launchSandboxSession();
    }
  }

  async function handleDeleteRun(runId: number) {
    setBanner(null);
    try {
      await client.deleteRun(owner, repo, runId);
      setRuns((prev) => prev.filter((r) => r.id !== runId));
      setSessions((prev) => prev.filter((s) => s.runId !== runId));
      setBanner({ kind: "ok", text: `Deleted run #${runId}.` });
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Could not delete run" });
    }
  }

  async function handleClearFailedRuns(targetRuns: WorkflowRun[]) {
    const failed = targetRuns.filter((r) => r.status === "completed" && r.conclusion === "failure");
    if (failed.length === 0) return;
    setSaving(true);
    setBanner(null);
    try {
      for (const r of failed) {
        await client.deleteRun(owner, repo, r.id);
      }
      const deletedIds = new Set(failed.map((r) => r.id));
      setRuns((prev) => prev.filter((r) => !deletedIds.has(r.id)));
      setSessions((prev) => prev.filter((s) => !s.runId || !deletedIds.has(s.runId)));
      setBanner({ kind: "ok", text: `Deleted ${failed.length} failed workflow run(s).` });
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Failed to clear runs" });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveFleetAndCron() {
    if (!token.trim()) {
      setBanner({ kind: "error", text: "Add your GitHub PAT in Settings & Keys first." });
      return;
    }
    setSaving(true);
    setBanner(null);
    try {
      await client.saveVariable(owner, repo, "SECBOX_TARGET_REPOS", fleetRepos.join(","));
      const latest = workflowText
        ? { text: workflowText, sha: workflowSha }
        : await client.getFile(owner, repo, ".github/workflows/cyber-audit.yml");
      if (extractCronFromWorkflowYaml(latest.text) !== cronInput.trim()) {
        const updatedYaml = updateCronInWorkflowYaml(latest.text, cronInput);
        await client.updateFile(
          owner,
          repo,
          ".github/workflows/cyber-audit.yml",
          updatedYaml,
          `chore(schedule): set nightly scan cron to ${cronInput}`,
          latest.sha
        );
      }
      setBanner({ kind: "ok", text: `Saved nightly fleet (${fleetRepos.length} repos) and schedule (${cronInput}).` });
      await refreshAll();
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Failed to save schedule & fleet" });
    } finally {
      setSaving(false);
    }
  }

  async function handleRunRange() {
    if (!token.trim()) {
      setView("settings");
      setBanner({ kind: "error", text: "Add your GitHub PAT in Settings & Keys first." });
      return;
    }
    setSaving(true);
    setBanner(null);
    try {
      await client.dispatchWorkflow(owner, repo, "cyber-range.yml", "main", {
        domain: "all",
        mode: "deterministic-only",
      });
      setBanner({ kind: "ok", text: "Detection self-test dispatched (cyber-range.yml)." });
      setTimeout(() => void refreshAll(), 2200);
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Failed to dispatch self-test" });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveSecret(name: string, plaintext: string, clearFn: (v: string) => void) {
    if (!token.trim()) {
      setBanner({ kind: "error", text: "Verify your GitHub PAT first (requires Secrets: Read & write)." });
      return;
    }
    if (!plaintext.trim()) {
      setBanner({ kind: "error", text: `Paste a value for ${name} before saving.` });
      return;
    }
    setSaving(true);
    setBanner(null);
    try {
      await client.saveEncryptedSecret(owner, repo, name, plaintext.trim());
      if (name === "GEMINI_API_KEY" && cacheGeminiSession) {
        sessionStorage.setItem("secbox_gemini_session", plaintext.trim());
        setSessionGeminiKey(plaintext.trim());
      }
      clearFn("");
      setBanner({
        kind: "ok",
        text: `Encrypted ${name} in browser (Curve25519 sealed-box) and uploaded to GitHub Secrets.`,
      });
      await refreshAll();
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : `Failed to save ${name}` });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveModels() {
    if (!token.trim()) {
      setBanner({ kind: "error", text: "Verify your GitHub PAT first (requires Variables: Read & write)." });
      return;
    }
    setSaving(true);
    setBanner(null);
    try {
      await client.saveVariable(owner, repo, "GEMINI_MODEL", primaryModel.trim());
      setBanner({
        kind: "ok",
        text: `Saved GEMINI_MODEL=${primaryModel.trim()}.`,
      });
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Failed to save model variables" });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveSpaceConfig() {
    if (!token.trim()) {
      setBanner({ kind: "error", text: "Verify your GitHub PAT first (requires Variables: Read & write)." });
      return;
    }
    setSaving(true);
    setBanner(null);
    try {
      await client.saveVariable(owner, repo, "SPACE_API_URL", spaceApiUrl.trim());
      await client.saveVariable(owner, repo, "SPACE_TEMPLATE", spaceTemplate.trim() || "cyber-toolbox:latest");
      setBanner({
        kind: "ok",
        text: spaceApiUrl.trim()
          ? `Saved SPACE_API_URL and SPACE_TEMPLATE=${spaceTemplate.trim() || "cyber-toolbox:latest"}.`
          : "Cleared SPACE_API_URL (SPACE Firecracker backend disabled until configured).",
      });
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Failed to save SPACE variables" });
    } finally {
      setSaving(false);
    }
  }

  async function inspectRuleFile(item: RepoContentItem) {
    setSelectedRulePath(item.path);
    setSelectedRuleText("Loading...");
    try {
      const file = await client.getFile(owner, repo, item.path);
      setSelectedRuleText(file.text);
    } catch (e) {
      setSelectedRuleText(e instanceof Error ? e.message : "Failed to load rule");
    }
  }

  const displayedRuns = useMemo(() => {
    if (runScopeFilter === "all" || !activeTarget) return runs;
    return filterRunsForTarget(runs, activeTarget, sessions);
  }, [runScopeFilter, activeTarget, runs, sessions]);

  const sessionByRunId = useMemo(() => {
    const map = new Map<number, SandboxSessionRecord>();
    for (const s of sessions) {
      if (s.runId) map.set(s.runId, s);
    }
    return map;
  }, [sessions]);

  const failedDisplayed = displayedRuns.filter(
    (r) => r.status === "completed" && r.conclusion === "failure"
  ).length;

  const liveTargetRun = displayedRuns.find((r) => r.status !== "completed");
  const syntheticPendingRun: WorkflowRun | null =
    !liveTargetRun && pendingSession && pendingSession.targetId === activeTarget?.id
      ? {
          id: 0,
          name: "SecBox DevSecOps Audit & PR Gate",
          display_title: `SANDBOX ${pendingSession.sessionId} · ${pendingSession.repo}`,
          workflow_id: 0,
          path: ".github/workflows/cyber-audit.yml",
          status: "queued",
          conclusion: null,
          event: "workflow_dispatch",
          head_branch: "main",
          head_sha: "",
          html_url: "",
          created_at: pendingSession.dispatchedAt,
          updated_at: pendingSession.dispatchedAt,
          run_number: 0,
        }
      : null;
  const activeStageRun = liveTargetRun || syntheticPendingRun;

  return (
    <div className="workspace-shell">
      <aside className="rail">
        <div className="rail-brand">
          <div className="rail-brand-left">
            <img src="./logo.png" alt="SecBox" />
            <span className="rail-brand-name">SecBox</span>
          </div>
          <span className="rail-tag">SANDBOX</span>
        </div>

        <div className="rail-section-head">
          <span>Targets</span>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setAddingTarget((prev) => !prev)}
            title="Add repository target"
            aria-label="Add repository target"
          >
            <Plus size={14} />
          </button>
        </div>

        {addingTarget && (
          <div className="new-target-box">
            <input
              className="input input-compact"
              value={newTargetInput}
              onChange={(e) => setNewTargetInput(e.target.value)}
              placeholder="owner/repo or GitHub URL"
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleAddTarget(newTargetInput);
                }
              }}
            />
            {userRepos.length > 0 && (
              <select
                className="select input-compact"
                value=""
                onChange={(e) => {
                  if (e.target.value) handleAddTarget(e.target.value);
                }}
              >
                <option value="">From your GitHub repos...</option>
                {userRepos.map((r) => (
                  <option key={r.id} value={r.full_name}>
                    {r.full_name}
                  </option>
                ))}
              </select>
            )}
            <div className="input-group">
              <button
                type="button"
                className="btn btn-primary btn-xs"
                style={{ flex: 1 }}
                onClick={() => handleAddTarget(newTargetInput)}
              >
                Add Target
              </button>
              <button type="button" className="btn btn-xs" onClick={() => setAddingTarget(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}

        <div className="rail-list">
          {targets.map((target) => {
            const isSelected = view === "target" && activeTarget?.id === target.id;
            return (
              <div
                key={target.id}
                className={`rail-item ${isSelected ? "active" : ""}`}
                onClick={() => {
                  setActiveTargetId(target.id);
                  setView("target");
                }}
                role="button"
                tabIndex={0}
              >
                <span className="rail-item-main">
                  <FolderGit2 size={14} color={isSelected ? "#09090b" : "#71717a"} />
                  <span className="rail-item-label">{target.label}</span>
                </span>
                <button
                  type="button"
                  className="rail-item-del"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleRemoveTarget(target.id);
                  }}
                  title={`Remove ${target.repo}`}
                  aria-label={`Remove ${target.repo}`}
                >
                  <X size={12} />
                </button>
              </div>
            );
          })}
        </div>

        <nav className="rail-nav-group">
          <button
            type="button"
            className={`rail-item ${view === "schedule" ? "active" : ""}`}
            onClick={() => setView("schedule")}
          >
            <span className="rail-item-main">
              <CalendarClock size={14} color={view === "schedule" ? "#09090b" : "#71717a"} />
              <span>Fleet &amp; Schedule</span>
            </span>
          </button>
          <button
            type="button"
            className={`rail-item ${view === "settings" ? "active" : ""}`}
            onClick={() => setView("settings")}
          >
            <span className="rail-item-main">
              <SlidersHorizontal size={14} color={view === "settings" ? "#09090b" : "#71717a"} />
              <span>Settings &amp; Keys</span>
            </span>
          </button>
        </nav>

        <div className="rail-footer">
          <button type="button" className="conn-status" onClick={() => setView("settings")}>
            <span className={viewerLogin ? "dot dot-ok" : "dot dot-warn"} />
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {viewerLogin ? `@${viewerLogin}` : "Connect GitHub PAT"}
            </span>
          </button>
          <button
            type="button"
            className="icon-btn"
            onClick={() => void refreshAll()}
            disabled={syncing}
            title="Sync runs"
            aria-label="Sync runs"
          >
            <RefreshCw size={13} />
          </button>
        </div>
      </aside>

      <main className="canvas">
        {banner && (
          <div
            className={`notice ${
              banner.kind === "error" ? "notice-error" : banner.kind === "ok" ? "notice-ok" : "notice-info"
            }`}
          >
            <span>{banner.text}</span>
            <button type="button" className="icon-btn" onClick={() => setBanner(null)} aria-label="Dismiss">
              <X size={13} />
            </button>
          </div>
        )}

        {view === "target" && !hasControlRepo && (
          <div className="settings-stack">
            <header className="page-head">
              <div>
                <div className="breadcrumb">workspace / setup</div>
                <h1 className="page-title">Connect Your SecBox Repository</h1>
              </div>
            </header>

            <section className="settings-section">
              <p className="settings-desc">
                Point SecBox to your own fork or copy of <code>secbox</code> (leave the repo blank and paste your PAT to auto-detect your fork).
              </p>

              <div className="field">
                <label>SecBox Control Repository (optional if auto-detecting from PAT)</label>
                <input
                  className="input mono"
                  value={controlPlane}
                  onChange={(e) => setControlPlane(e.target.value)}
                  placeholder="your-org/secbox"
                />
              </div>

              <div className="field">
                <label>Fine-grained PAT (Session Only)</label>
                <div className="input-group">
                  <input
                    type={showPat ? "text" : "password"}
                    className="input mono"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder="github_pat_..."
                  />
                  <button type="button" className="btn" onClick={() => setShowPat(!showPat)} aria-label="Toggle token">
                    {showPat ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => void refreshAll()}>
                    <KeyRound size={13} /> Connect
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}

        {view === "target" && hasControlRepo && !activeTarget && (
          <div className="settings-stack">
            <header className="page-head">
              <div>
                <div className="breadcrumb">control-plane / {owner}/{repo}</div>
                <h1 className="page-title">Add Your First Target Repository</h1>
              </div>
            </header>

            <section className="settings-section">
              <p className="settings-desc">
                Enter any GitHub <code>owner/repo</code> or URL to isolate security scans inside ephemeral sandboxes.
              </p>
              <div className="input-group" style={{ marginBottom: 10 }}>
                <input
                  className="input mono"
                  value={newTargetInput}
                  onChange={(e) => setNewTargetInput(e.target.value)}
                  placeholder="your-org/service-repo"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddTarget(newTargetInput);
                    }
                  }}
                />
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => handleAddTarget(newTargetInput)}
                >
                  <Plus size={13} /> Add Target
                </button>
              </div>
              {userRepos.length > 0 && (
                <select
                  className="select mono"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) handleAddTarget(e.target.value);
                  }}
                >
                  <option value="">Or choose from your repositories ({userRepos.length})...</option>
                  {userRepos.map((r) => (
                    <option key={r.id} value={r.full_name}>
                      {r.full_name}
                    </option>
                  ))}
                </select>
              )}
            </section>
          </div>
        )}

        {view === "target" && hasControlRepo && activeTarget && (
          <>
            <header className="page-head">
              <div>
                <div className="breadcrumb">targets / {activeTarget.repo}</div>
                <h1 className="page-title">{activeTarget.label}</h1>
              </div>
              <a
                className="btn btn-xs"
                href={`https://github.com/${activeTarget.repo}`}
                target="_blank"
                rel="noreferrer"
              >
                GitHub <ExternalLink size={12} />
              </a>
            </header>

            <form className="composer" onSubmit={handleComposerSubmit}>
              <div className="focus-strip">
                <div className="focus-pills">
                  <span className="focus-label">Focus</span>
                  {FOCUS_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className={`focus-pill ${role === opt.id ? "active" : ""}`}
                      onClick={() => void handleSelectFocus(opt.id)}
                      disabled={craftingPrompt}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <span className="focus-status mono">
                  {craftingPrompt
                    ? "Analyzing repo files with Gemini..."
                    : inspectingRepo
                      ? "Reading repo files & commits..."
                      : detectedNote
                        ? `Detected: ${detectedNote}`
                        : "Pass-1 AI analyzes full repo on Launch"}
                </span>
              </div>

              <textarea
                className="composer-input"
                value={sessionPrompt}
                onChange={(e) => setSessionPrompt(e.target.value)}
                onKeyDown={handleComposerKeyDown}
                placeholder={
                  sessionGeminiKey.trim()
                    ? `Optional instructions for ${activeTarget.repo} (click any Focus pill above for live Gemini code analysis & prompt crafting, or Cmd/Ctrl+Enter to run)`
                    : `Leave blank for automatic 2-pass repo analysis on ${activeTarget.repo} (or write custom notes; enable tab Gemini key in Settings for live prompt crafting here)`
                }
              />
              <div className="composer-bar">
                <div className="composer-controls">
                  <label className="inline-ctrl tip-wrap">
                    <span className="tip-label">Ref</span>
                    <input
                      list="target-commits"
                      style={{ width: 118 }}
                      value={targetRef}
                      onChange={(e) => setTargetRef(e.target.value)}
                      onFocus={() => {
                        if (targetCommits.length === 0) void loadTargetCommits(activeTarget.repo);
                      }}
                      placeholder="HEAD"
                      aria-label="Branch, tag, or commit SHA to pin for this scan"
                    />
                    <span className="tip-bubble" role="tooltip">
                      Branch, tag, or commit SHA to pin (defaults to HEAD). Click to pick recent commits.
                    </span>
                  </label>
                  <datalist id="target-commits">
                    {targetCommits.map((c) => (
                      <option key={c.sha} value={c.sha}>
                        {c.sha.slice(0, 7)} {c.commit.message.split("\n")[0]}
                      </option>
                    ))}
                  </datalist>

                  <label className="inline-ctrl tip-wrap">
                    <span className="tip-label">Paths</span>
                    <input
                      style={{ width: 112 }}
                      value={targetPaths}
                      onChange={(e) => setTargetPaths(e.target.value)}
                      placeholder="all"
                      aria-label="Optional comma-separated paths or folders inside the repo to scan"
                    />
                    <span className="tip-bubble" role="tooltip">
                      Comma-separated folders or files inside the repo to scan (leave blank for entire repo, e.g. terraform,docker).
                    </span>
                  </label>

                  <label className="inline-ctrl tip-wrap">
                    <span className="tip-label">Runtime</span>
                    <select
                      value={runtimeBackend}
                      onChange={(e) => setRuntimeBackend(e.target.value as "docker" | "space")}
                    >
                      <option value="docker">Docker (--network none)</option>
                      <option value="space">SPACE Firecracker VM</option>
                    </select>
                    <span className="tip-bubble" role="tooltip">
                      Docker runs air-gapped containers on GitHub Actions; SPACE MicroVM routes live container probes to your self-hosted Firecracker server via SPACE_API_URL.
                    </span>
                  </label>

                  <label className="inline-check tip-wrap">
                    <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
                    <span className="tip-label">Dry run</span>
                    <span className="tip-bubble" role="tooltip">
                      Runs static container scanners and scope validation without calling Gemini AI, editing files, or opening Draft PRs.
                    </span>
                  </label>
                </div>

                <button type="submit" className="btn btn-primary" disabled={saving}>
                  <Play size={13} /> {saving ? "Launching..." : "Launch Sandbox"}
                </button>
              </div>
            </form>

            <div className="target-instructions-row">
              <button
                type="button"
                className="text-toggle"
                onClick={() => setShowInstructions((prev) => !prev)}
              >
                {showInstructions ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                Target instructions
                {activeTarget.customInstructions.trim() ? " (active)" : ""}
              </button>

              {showInstructions && (
                <div className="target-instructions-drawer">
                  <div className="field" style={{ marginBottom: 8 }}>
                    <label>Standing audit guidance applied to every container launched for {activeTarget.label}</label>
                    <textarea
                      className="textarea"
                      rows={2}
                      value={activeTarget.customInstructions}
                      onChange={(e) => updateActiveTarget({ customInstructions: e.target.value })}
                      placeholder="e.g., Check Terraform IAM policies, inspect Dockerfiles, and verify the last 10 commits."
                    />
                  </div>
                  <div className="input-group">
                    <label className="inline-ctrl">
                      <span>Default focus</span>
                      <select
                        value={activeTarget.defaultRole}
                        onChange={(e) => updateActiveTarget({ defaultRole: e.target.value })}
                      >
                        <option value="auto">Auto-detect</option>
                        <option value="red-team">Attack surface</option>
                        <option value="cloud-sec">Cloud / IAM</option>
                        <option value="container-sec">Containers / K8s</option>
                        <option value="ai-sec">AI / MCP</option>
                      </select>
                    </label>
                    <label className="inline-ctrl">
                      <span>Default paths</span>
                      <input
                        value={activeTarget.defaultPaths}
                        onChange={(e) => updateActiveTarget({ defaultPaths: e.target.value })}
                        placeholder="Full repo"
                      />
                    </label>
                  </div>
                </div>
              )}
            </div>

            {activeStageRun && (
              <div style={{ marginBottom: 20 }}>
                <ContainerStage
                  run={activeStageRun}
                  jobs={liveRunJobs[activeStageRun.id] || []}
                  linkedSession={sessionByRunId.get(activeStageRun.id) || pendingSession || undefined}
                />
              </div>
            )}

            <section className="panel">
              <div className="panel-head">
                <div className="panel-head-left">
                  <h2 className="panel-title">Sandbox Runs ({displayedRuns.length})</h2>
                  <div className="segmented">
                    <button
                      type="button"
                      className={runScopeFilter === "target" ? "active" : ""}
                      onClick={() => setRunScopeFilter("target")}
                    >
                      This Target
                    </button>
                    <button
                      type="button"
                      className={runScopeFilter === "all" ? "active" : ""}
                      onClick={() => setRunScopeFilter("all")}
                    >
                      All Runs ({runs.length})
                    </button>
                  </div>
                </div>

                {viewerLogin && failedDisplayed > 0 && (
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost-danger"
                    onClick={() => void handleClearFailedRuns(displayedRuns)}
                    disabled={saving}
                  >
                    <Trash2 size={12} /> Clear {failedDisplayed} failed
                  </button>
                )}
              </div>

              {displayedRuns.slice(0, 20).map((run) => (
                <RunItem
                  key={run.id}
                  run={run}
                  linkedSession={sessionByRunId.get(run.id)}
                  prefetchedJobs={liveRunJobs[run.id]}
                  owner={owner}
                  repo={repo}
                  client={client}
                  canWrite={Boolean(viewerLogin)}
                  onDelete={handleDeleteRun}
                />
              ))}

              {displayedRuns.length === 0 && (
                <div className="empty-state">
                  {runScopeFilter === "target" && runs.length > 0
                    ? `No runs matched ${activeTarget.repo} yet. Launch a sandbox above or switch to "All Runs".`
                    : "No workflow runs loaded yet."}
                </div>
              )}
            </section>
          </>
        )}

        {view === "schedule" && (
          <div className="settings-stack">
            <header className="page-head">
              <div>
                <div className="breadcrumb">workspace / fleet &amp; schedule</div>
                <h1 className="page-title">Nightly Fleet &amp; Detection Rules</h1>
              </div>
            </header>

            <section className="settings-section">
              <h2>Nightly Fleet Repositories</h2>
              <p className="settings-desc">
                Saved to the <code>SECBOX_TARGET_REPOS</code> repository variable and audited automatically on schedule.
              </p>

              <div className="input-group">
                <input
                  className="input"
                  value={newFleetRepo}
                  onChange={(e) => setNewFleetRepo(e.target.value)}
                  placeholder="your-org/service-repo"
                />
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const norm = normalizeRepoInput(newFleetRepo);
                    if (norm && !fleetRepos.includes(norm)) {
                      setFleetRepos([...fleetRepos, norm]);
                      setNewFleetRepo("");
                    }
                  }}
                >
                  Add
                </button>
              </div>

              <div className="tag-list">
                {fleetRepos.map((item) => (
                  <span key={item} className="tag">
                    {item}
                    <button
                      type="button"
                      onClick={() => setFleetRepos(fleetRepos.filter((x) => x !== item))}
                      aria-label={`Remove ${item}`}
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
                {fleetRepos.length === 0 && <span className="hint">Empty list falls back to SecBox self-audit.</span>}
              </div>

              <div className="field">
                <label>UTC Cron Schedule</label>
                <div className="tag-list" style={{ marginTop: 2, marginBottom: 8 }}>
                  {CRON_PRESETS.map((p) => (
                    <button
                      key={p.cron}
                      type="button"
                      className={`btn btn-xs ${cronInput === p.cron ? "btn-primary" : ""}`}
                      onClick={() => setCronInput(p.cron)}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <input
                  className="input mono"
                  style={{ maxWidth: 260 }}
                  value={cronInput}
                  onChange={(e) => setCronInput(e.target.value)}
                  placeholder="30 1 * * *"
                />
              </div>

              <button type="button" className="btn btn-primary" onClick={() => void handleSaveFleetAndCron()} disabled={saving}>
                Save Fleet &amp; Schedule
              </button>
            </section>

            <section className="settings-section">
              <div className="field-row" style={{ marginBottom: 6 }}>
                <h2>Detection Rules &amp; Sandbox Self-Test</h2>
                <button type="button" className="btn btn-xs" onClick={() => void handleRunRange()} disabled={saving}>
                  Run Self-Test
                </button>
              </div>
              <p className="settings-desc">
                Shared Checkov, Semgrep, Falco, and YARA rules mounted read-only into every session container.
              </p>

              <div className="tag-list">
                {ruleFiles.map((f) => (
                  <button
                    key={f.path}
                    type="button"
                    className={`btn btn-xs mono ${selectedRulePath === f.path ? "btn-primary" : ""}`}
                    onClick={() => void inspectRuleFile(f)}
                  >
                    {f.path.replace(/^rules\//, "")}
                  </button>
                ))}
              </div>
              {selectedRulePath && <pre className="code-view">{selectedRuleText}</pre>}
            </section>
          </div>
        )}

        {view === "settings" && (
          <div className="settings-stack">
            <header className="page-head">
              <div>
                <div className="breadcrumb">workspace / settings &amp; keys</div>
                <h1 className="page-title">Settings &amp; Encrypted Keys</h1>
              </div>
            </header>

            <section className="settings-section">
              <h2>GitHub Connection</h2>
              <p className="settings-desc">
                Your Personal Access Token is stored only in browser <code>sessionStorage</code> for this tab.
              </p>

              <div className="field">
                <label>SecBox Control Repository</label>
                <input
                  className="input mono"
                  value={controlPlane}
                  onChange={(e) => setControlPlane(e.target.value)}
                  placeholder="your-org/secbox"
                />
              </div>

              <div className="field">
                <label>Fine-grained PAT</label>
                <div className="input-group">
                  <input
                    type={showPat ? "text" : "password"}
                    className="input mono"
                    value={token}
                    onChange={(e) => setToken(e.target.value)}
                    placeholder="github_pat_..."
                  />
                  <button type="button" className="btn" onClick={() => setShowPat(!showPat)} aria-label="Toggle token">
                    {showPat ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => void refreshAll()}>
                    <KeyRound size={13} /> Verify
                  </button>
                </div>
                <span className="hint">
                  Under <strong>Repository access</strong> choose <code>Only select repositories</code> (<code>secbox</code>) or <code>All repositories</code> (not <em>Public repositories</em>) so <strong>Repository &rarr; + Add permissions</strong> lists <strong>Actions</strong>, <strong>Secrets</strong>, <strong>Variables</strong>, <strong>Contents</strong>, and <strong>Workflows</strong> (Read &amp; write), or use a Classic PAT with <code>repo</code> + <code>workflow</code>.
                </span>
              </div>
            </section>

            <section className="settings-section">
              <h2>Encrypted GitHub Actions Secrets</h2>
              <p className="settings-desc">
                Values are sealed client-side in your browser using Curve25519 + Blake2b against GitHub&apos;s repository public key.
              </p>

              <div className="field">
                <div className="field-row">
                  <label>Gemini API Key (<code>GEMINI_API_KEY</code>)</label>
                  <span className="hint mono">
                    {geminiSecretMeta
                      ? `Updated ${new Date(geminiSecretMeta.updated_at).toLocaleDateString()}`
                      : "Unverified"}
                  </span>
                </div>
                <div className="input-group">
                  <input
                    type={showGeminiKey ? "text" : "password"}
                    className="input mono"
                    value={geminiKeyInput}
                    onChange={(e) => setGeminiKeyInput(e.target.value)}
                    placeholder="Paste GEMINI_API_KEY to encrypt and save..."
                  />
                  <button type="button" className="btn" onClick={() => setShowGeminiKey(!showGeminiKey)}>
                    {showGeminiKey ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={saving}
                    onClick={() => void handleSaveSecret("GEMINI_API_KEY", geminiKeyInput, setGeminiKeyInput)}
                  >
                    Encrypt &amp; Save
                  </button>
                </div>
                <label className="inline-check" style={{ marginTop: 4 }}>
                  <input
                    type="checkbox"
                    checked={cacheGeminiSession}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setCacheGeminiSession(next);
                      if (!next) {
                        sessionStorage.removeItem("secbox_gemini_session");
                        setSessionGeminiKey("");
                      } else if (geminiKeyInput.trim()) {
                        sessionStorage.setItem("secbox_gemini_session", geminiKeyInput.trim());
                        setSessionGeminiKey(geminiKeyInput.trim());
                      }
                    }}
                  />
                  Also use in this tab (sessionStorage) for live AI prompt crafting on Focus click
                </label>
              </div>

              <div className="field">
                <div className="field-row">
                  <label>Private Repo Token (optional <code>SECBOX_TARGET_TOKEN</code>)</label>
                  <span className="hint mono">
                    {targetTokenMeta
                      ? `Updated ${new Date(targetTokenMeta.updated_at).toLocaleDateString()}`
                      : "Optional"}
                  </span>
                </div>
                <div className="input-group">
                  <input
                    type={showTargetToken ? "text" : "password"}
                    className="input mono"
                    value={targetTokenInput}
                    onChange={(e) => setTargetTokenInput(e.target.value)}
                    placeholder="Optional read token for private target repos..."
                  />
                  <button type="button" className="btn" onClick={() => setShowTargetToken(!showTargetToken)}>
                    {showTargetToken ? <EyeOff size={14} /> : <Eye size={14} />}
                  </button>
                  <button
                    type="button"
                    className="btn"
                    disabled={saving}
                    onClick={() =>
                      void handleSaveSecret("SECBOX_TARGET_TOKEN", targetTokenInput, setTargetTokenInput)
                    }
                  >
                    Encrypt &amp; Save
                  </button>
                </div>
              </div>
            </section>

            <section className="settings-section">
              <h2>AI Model Configuration</h2>
              <p className="settings-desc">
                Stored in the GitHub Actions repository variable <code>GEMINI_MODEL</code>.
              </p>

              <div className="field">
                <label>Model (<code>GEMINI_MODEL</code>)</label>
                <div className="input-group">
                  <select
                    className="select mono"
                    style={{ maxWidth: 260 }}
                    value={MODEL_OPTIONS.includes(primaryModel) ? primaryModel : "__custom"}
                    onChange={(e) => {
                      if (e.target.value !== "__custom") setPrimaryModel(e.target.value);
                    }}
                  >
                    {MODEL_OPTIONS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                    <option value="__custom">Custom ID</option>
                  </select>
                  <input
                    className="input mono"
                    value={primaryModel}
                    onChange={(e) => setPrimaryModel(e.target.value)}
                    placeholder="gemini-3.8-flash"
                  />
                </div>
              </div>

              <button type="button" className="btn btn-primary" onClick={() => void handleSaveModels()} disabled={saving}>
                Save Model
              </button>
            </section>

            <section className="settings-section">
              <h2>Self-Hosted Firecracker MicroVMs (perplexityai/SPACE)</h2>
              <p className="settings-desc">
                Optional hardware-isolated execution via{" "}
                <a href="https://github.com/perplexityai/SPACE" target="_blank" rel="noreferrer">
                  perplexityai/SPACE
                </a>{" "}
                (requires a self-hosted x86_64 Linux KVM + Btrfs runner). Leave blank to keep default Docker sandboxes.
              </p>

              <div className="field-row">
                <div className="field">
                  <label htmlFor="space-api-url">SPACE_API_URL</label>
                  <input
                    id="space-api-url"
                    className="input mono"
                    type="url"
                    value={spaceApiUrl}
                    onChange={(e) => setSpaceApiUrl(e.target.value)}
                    placeholder="https://space.internal:8080"
                  />
                </div>
                <div className="field">
                  <label htmlFor="space-template">SPACE_TEMPLATE</label>
                  <input
                    id="space-template"
                    className="input mono"
                    type="text"
                    value={spaceTemplate}
                    onChange={(e) => setSpaceTemplate(e.target.value)}
                    placeholder="cyber-toolbox:latest"
                  />
                </div>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => void handleSaveSpaceConfig()} disabled={saving}>
                Save SPACE Variables
              </button>

              <div className="field" style={{ marginTop: 18 }}>
                <label htmlFor="space-api-token">
                  SPACE_API_TOKEN{" "}
                  <span className="hint">
                    ({spaceTokenMeta ? "Encrypted in Actions Secrets" : "Optional bearer token"})
                  </span>
                </label>
                <div className="input-group">
                  <input
                    id="space-api-token"
                    className="input mono"
                    type={showSpaceToken ? "text" : "password"}
                    value={spaceTokenInput}
                    onChange={(e) => setSpaceTokenInput(e.target.value)}
                    placeholder="Bearer token for SPACE control plane"
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    className="btn"
                    onClick={() => setShowSpaceToken((v) => !v)}
                  >
                    {showSpaceToken ? "Hide" : "Show"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void handleSaveSecret("SPACE_API_TOKEN", spaceTokenInput, setSpaceTokenInput)}
                    disabled={saving || !spaceTokenInput.trim()}
                  >
                    Encrypt & Save
                  </button>
                </div>
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
