import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Eye,
  EyeOff,
  FileCode2,
  GitBranch,
  KeyRound,
  Lock,
  Play,
  Plus,
  RefreshCw,
  Settings,
  Shield,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  GitHubClient,
  GitHubRepo,
  RepoCommit,
  RepoContentItem,
  RepoSecretMeta,
  WorkflowRun,
} from "./lib/github";
import {
  extractCronFromWorkflowYaml,
  normalizeRepoInput,
  parseTargetReposVar,
  updateCronInWorkflowYaml,
} from "./lib/helpers";
import { RunItem } from "./components/RunItem";

type TabId = "scan" | "schedule" | "settings";

const MODEL_OPTIONS = [
  "gemini-4-hydrogen",
  "gemini-3.8-flash",
  "gemini-3.5-flash-lite",
];

const CRON_PRESETS = [
  { label: "Nightly · 8:30 PM EST", cron: "30 1 * * *" },
  { label: "Weekdays · 10:00 PM EST", cron: "0 3 * * 1-5" },
  { label: "Daily · 1:00 AM EST", cron: "0 6 * * *" },
];

const RULE_FOLDERS = ["rules/semgrep", "rules/checkov", "rules/falco", "rules/yara"];

export default function App() {
  const [controlPlane, setControlPlane] = useState(
    () => localStorage.getItem("secbox_control_plane") || "ritvikindupuri/secbox"
  );
  const [token, setToken] = useState(() => sessionStorage.getItem("secbox_pat") || "");
  const [showPat, setShowPat] = useState(false);
  const [viewerLogin, setViewerLogin] = useState("");
  const [tab, setTab] = useState<TabId>("scan");

  const [banner, setBanner] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [saving, setSaving] = useState(false);

  // Tab 1: Simple 1-Input Scan + Recent Runs
  const [targetInput, setTargetInput] = useState("ritvikindupuri/my-checkov-policies");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [targetRef, setTargetRef] = useState("");
  const [targetPaths, setTargetPaths] = useState("");
  const [role, setRole] = useState("auto");
  const [dryRun, setDryRun] = useState(false);
  const [userRepos, setUserRepos] = useState<GitHubRepo[]>([]);
  const [targetCommits, setTargetCommits] = useState<RepoCommit[]>([]);
  const [runs, setRuns] = useState<WorkflowRun[]>([]);

  // Tab 2: Fleet, Cron & Cyber Range
  const [fleetRepos, setFleetRepos] = useState<string[]>([]);
  const [newFleetRepo, setNewFleetRepo] = useState("");
  const [cronInput, setCronInput] = useState("30 1 * * *");
  const [workflowSha, setWorkflowSha] = useState("");
  const [workflowText, setWorkflowText] = useState("");
  const [ruleFiles, setRuleFiles] = useState<RepoContentItem[]>([]);
  const [selectedRulePath, setSelectedRulePath] = useState("");
  const [selectedRuleText, setSelectedRuleText] = useState("");

  // Tab 3: Secure Keys & AI Model Config
  const [geminiKeyInput, setGeminiKeyInput] = useState("");
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [targetTokenInput, setTargetTokenInput] = useState("");
  const [showTargetToken, setShowTargetToken] = useState(false);
  const [geminiSecretMeta, setGeminiSecretMeta] = useState<RepoSecretMeta | null>(null);
  const [targetTokenMeta, setTargetTokenMeta] = useState<RepoSecretMeta | null>(null);
  const [primaryModel, setPrimaryModel] = useState("gemini-4-hydrogen");
  const [fallbackModels, setFallbackModels] = useState("gemini-3.8-flash,gemini-3.5-flash-lite");

  const [owner, repo] = useMemo(() => {
    const slug = normalizeRepoInput(controlPlane);
    const parts = slug.split("/");
    return [parts[0] || "ritvikindupuri", parts[1] || "secbox"];
  }, [controlPlane]);

  const client = useMemo(() => new GitHubClient(token), [token]);

  const refreshAll = useCallback(async () => {
    setSyncing(true);
    try {
      const runsData = await client.listRuns(owner, repo, 20).catch(() => [] as WorkflowRun[]);
      setRuns(runsData);

      if (token.trim()) {
        try {
          const [viewer, repos, fleetVal, modelVal, fbVal, wf, gkMeta, ttMeta] = await Promise.all([
            client.getViewer(),
            client.listUserRepos(),
            client.getVariable(owner, repo, "SECBOX_TARGET_REPOS"),
            client.getVariable(owner, repo, "GEMINI_MODEL"),
            client.getVariable(owner, repo, "GEMINI_FALLBACK_MODELS"),
            client.getFile(owner, repo, ".github/workflows/cyber-audit.yml"),
            client.getSecretMeta(owner, repo, "GEMINI_API_KEY"),
            client.getSecretMeta(owner, repo, "SECBOX_TARGET_TOKEN"),
          ]);
          setViewerLogin(viewer.login);
          setUserRepos(repos);
          setFleetRepos(parseTargetReposVar(fleetVal || ""));
          if (modelVal) setPrimaryModel(modelVal);
          if (fbVal) setFallbackModels(fbVal);
          setWorkflowSha(wf.sha);
          setWorkflowText(wf.text);
          const currentCron = extractCronFromWorkflowYaml(wf.text);
          if (currentCron) setCronInput(currentCron);
          setGeminiSecretMeta(gkMeta);
          setTargetTokenMeta(ttMeta);
        } catch (authErr) {
          setViewerLogin("");
          setBanner({
            kind: "info",
            text: `Read-only mode: verify your GitHub PAT in Settings & Keys (${
              authErr instanceof Error ? authErr.message : "check token"
            }).`,
          });
        }
      } else {
        setViewerLogin("");
      }
    } finally {
      setSyncing(false);
    }
  }, [client, owner, repo, token]);

  useEffect(() => {
    localStorage.setItem("secbox_control_plane", `${owner}/${repo}`);
  }, [owner, repo]);

  useEffect(() => {
    sessionStorage.setItem("secbox_pat", token);
  }, [token]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  // Lazy-load Detection-as-Code rule list when opening Schedule & Fleet tab
  useEffect(() => {
    if (tab !== "schedule" || ruleFiles.length > 0) return;
    void Promise.all(
      RULE_FOLDERS.map((folder) => client.listDirectory(owner, repo, folder).catch(() => []))
    ).then((lists) => setRuleFiles(lists.flat().filter((item) => item.type === "file")));
  }, [tab, ruleFiles.length, client, owner, repo]);

  // Poll every 6s while any run is active
  useEffect(() => {
    const active = runs.some((r) => r.status !== "completed");
    if (!active) return;
    const timer = window.setInterval(() => {
      void client.listRuns(owner, repo, 20).then(setRuns).catch(() => undefined);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [runs, client, owner, repo]);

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

  async function handleStartScan(e: FormEvent) {
    e.preventDefault();
    if (!token.trim()) {
      setTab("settings");
      setBanner({ kind: "error", text: "Paste your GitHub PAT in Settings & Keys first to start scans." });
      return;
    }
    const slug = normalizeRepoInput(targetInput);
    if (!slug) {
      setBanner({ kind: "error", text: "Enter a GitHub repository URL or owner/repo first." });
      return;
    }
    setSaving(true);
    setBanner(null);
    try {
      await client.dispatchWorkflow(owner, repo, "cyber-audit.yml", "main", {
        repo: slug,
        target_ref: targetRef.trim(),
        target_paths: targetPaths.trim(),
        role,
        dry_run: dryRun ? "true" : "false",
      });
      setBanner({ kind: "ok", text: `Scan started for ${slug}. Live status updates every 6 seconds.` });
      setTimeout(() => void refreshAll(), 2200);
    } catch (e2) {
      setBanner({ kind: "error", text: e2 instanceof Error ? e2.message : "Could not start scan" });
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteRun(runId: number) {
    setBanner(null);
    try {
      await client.deleteRun(owner, repo, runId);
      setRuns((prev) => prev.filter((r) => r.id !== runId));
      setBanner({ kind: "ok", text: `Deleted run #${runId}.` });
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Could not delete run" });
    }
  }

  async function handleClearFailedRuns() {
    const failed = runs.filter((r) => r.status === "completed" && r.conclusion === "failure");
    if (failed.length === 0) return;
    setSaving(true);
    setBanner(null);
    try {
      for (const r of failed) {
        await client.deleteRun(owner, repo, r.id);
      }
      setRuns((prev) => prev.filter((r) => !(r.status === "completed" && r.conclusion === "failure")));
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
      setBanner({ kind: "ok", text: `Saved nightly fleet (${fleetRepos.length} repos) & schedule (${cronInput}).` });
      await refreshAll();
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Failed to save schedule & fleet" });
    } finally {
      setSaving(false);
    }
  }

  async function handleRunRange() {
    if (!token.trim()) {
      setTab("settings");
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
      setBanner({ kind: "ok", text: "Detection self-test started (cyber-range.yml)." });
      setTimeout(() => void refreshAll(), 2200);
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Failed to start self-test" });
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveSecret(name: string, plaintext: string, clearFn: (v: string) => void) {
    if (!token.trim()) {
      setBanner({ kind: "error", text: "Enter your GitHub PAT above first (requires Secrets: Read & write)." });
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
      clearFn("");
      setBanner({
        kind: "ok",
        text: `Encrypted ${name} in browser and saved securely to GitHub Actions Secrets.`,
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
      setBanner({ kind: "error", text: "Enter your GitHub PAT above first (requires Variables: Read & write)." });
      return;
    }
    setSaving(true);
    setBanner(null);
    try {
      await client.saveVariable(owner, repo, "GEMINI_MODEL", primaryModel.trim());
      await client.saveVariable(owner, repo, "GEMINI_FALLBACK_MODELS", fallbackModels.trim());
      setBanner({
        kind: "ok",
        text: `Saved AI models: primary=${primaryModel.trim()}, fallbacks=${fallbackModels.trim()}.`,
      });
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Failed to save model variables" });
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

  const failedCount = runs.filter((r) => r.status === "completed" && r.conclusion === "failure").length;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <img src="./logo.png" alt="SecBox Logo" />
          <div>
            <h1 className="brand-title">SecBox</h1>
            <p className="brand-sub">Simple GitHub Repo &amp; Commit Security Scanner</p>
          </div>
        </div>

        <div className="conn-bar">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void refreshAll()} disabled={syncing}>
            <RefreshCw size={14} /> {syncing ? "Syncing..." : "Refresh"}
          </button>
          <button
            type="button"
            className={viewerLogin ? "pill pill-green" : "pill pill-amber"}
            style={{ cursor: "pointer" }}
            onClick={() => setTab("settings")}
          >
            {viewerLogin ? <CheckCircle2 size={13} /> : <KeyRound size={13} />}
            {viewerLogin ? `Connected: @${viewerLogin}` : "Connect GitHub PAT"}
          </button>
        </div>
      </header>

      <nav className="tabs">
        <button className={`tab-btn ${tab === "scan" ? "active" : ""}`} onClick={() => setTab("scan")}>
          <Shield size={16} /> Scan
        </button>
        <button className={`tab-btn ${tab === "schedule" ? "active" : ""}`} onClick={() => setTab("schedule")}>
          <CalendarClock size={16} /> Schedule &amp; Fleet
        </button>
        <button className={`tab-btn ${tab === "settings" ? "active" : ""}`} onClick={() => setTab("settings")}>
          <Settings size={16} /> Settings &amp; Keys
        </button>
      </nav>

      {banner && (
        <div className={`banner ${banner.kind === "error" ? "banner-error" : banner.kind === "ok" ? "banner-ok" : "banner-info"}`}>
          {banner.text}
        </div>
      )}

      {tab === "scan" && (
        <div className="grid-2">
          <form className="card" onSubmit={handleStartScan}>
            <h2>Scan a GitHub Repository</h2>
            <p className="card-desc">
              Paste any repository URL or <code>owner/repo</code>. SecBox checks git commit history for leaked keys
              and scans Cloud, Container, CI, and AI code in an isolated container.
            </p>

            <div className="field">
              <label>GitHub Repository</label>
              <input
                className="input"
                value={targetInput}
                onChange={(e) => setTargetInput(e.target.value)}
                placeholder="https://github.com/ritvikindupuri/AssumeBound"
              />
            </div>

            {userRepos.length > 0 && (
              <div className="field">
                <label>Or choose one of your repositories</label>
                <select
                  className="select"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) setTargetInput(e.target.value);
                  }}
                >
                  <option value="">Pick a repository ({userRepos.length})...</option>
                  {userRepos.map((r) => (
                    <option key={r.id} value={r.full_name}>
                      {r.full_name} {r.private ? "(private)" : "(public)"}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div style={{ margin: "10px 0 14px" }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  const next = !showAdvanced;
                  setShowAdvanced(next);
                  if (next && targetCommits.length === 0) void loadTargetCommits(targetInput);
                }}
              >
                {showAdvanced ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                Optional overrides (branch/commit, paths, role)
              </button>
            </div>

            {showAdvanced && (
              <div style={{ padding: 12, borderRadius: 10, background: "var(--surface-alt)", marginBottom: 14 }}>
                <div className="field">
                  <label>Branch or Commit SHA</label>
                  <div className="row">
                    <input
                      className="input"
                      style={{ flex: 1 }}
                      list="commit-options"
                      value={targetRef}
                      onChange={(e) => setTargetRef(e.target.value)}
                      placeholder="Default branch HEAD"
                    />
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => void loadTargetCommits(targetInput)}
                    >
                      <GitBranch size={13} /> Commits
                    </button>
                  </div>
                  <datalist id="commit-options">
                    {targetCommits.map((c) => (
                      <option key={c.sha} value={c.sha}>
                        {c.sha.slice(0, 7)} — {c.commit.message.split("\n")[0]}
                      </option>
                    ))}
                  </datalist>
                </div>

                <div className="grid-2">
                  <div className="field">
                    <label>Specialist Focus</label>
                    <select className="select" value={role} onChange={(e) => setRole(e.target.value)}>
                      <option value="auto">Auto-detect stacks</option>
                      <option value="red-team">Attack Surface (Red Team)</option>
                      <option value="cloud-sec">Cloud / Terraform / IAM</option>
                      <option value="container-sec">Containers / Kubernetes</option>
                      <option value="ai-sec">AI / MCP / Python</option>
                    </select>
                  </div>

                  <div className="field">
                    <label>Folder Filter (optional)</label>
                    <input
                      className="input"
                      value={targetPaths}
                      onChange={(e) => setTargetPaths(e.target.value)}
                      placeholder="Full repo"
                    />
                  </div>
                </div>

                <label className="row" style={{ fontSize: "0.82rem", color: "var(--muted)", cursor: "pointer" }}>
                  <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
                  Dry run only (skip Gemini summary)
                </label>
              </div>
            )}

            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Play size={15} /> {saving ? "Starting..." : "Run Security Scan"}
            </button>
          </form>

          <div className="card">
            <div className="row" style={{ justifyContent: "space-between", marginBottom: 6 }}>
              <h2 style={{ margin: 0 }}>Recent Runs ({runs.length})</h2>
              {viewerLogin && failedCount > 0 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => void handleClearFailedRuns()}
                  disabled={saving}
                >
                  <Trash2 size={13} color="#ef4444" /> Clear {failedCount} Failed
                </button>
              )}
            </div>
            <p className="card-desc">Expand a run to see live progress, download reports, or delete old runs.</p>

            {runs.slice(0, 10).map((run) => (
              <RunItem
                key={run.id}
                run={run}
                owner={owner}
                repo={repo}
                client={client}
                canWrite={Boolean(viewerLogin)}
                onDelete={handleDeleteRun}
              />
            ))}
            {runs.length === 0 && (
              <div className="banner banner-info">
                No workflow runs loaded yet (add your GitHub PAT in Settings &amp; Keys or click Refresh).
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "schedule" && (
        <div className="grid-2">
          <div className="card">
            <h2>Nightly Fleet &amp; Schedule</h2>
            <p className="card-desc">
              Repositories listed below are audited automatically on your schedule. Add <code>owner/repo</code> or{" "}
              <code>owner/repo@branch</code>.
            </p>

            <div className="row">
              <input
                className="input"
                style={{ flex: 1 }}
                value={newFleetRepo}
                onChange={(e) => setNewFleetRepo(e.target.value)}
                placeholder="ritvikindupuri/AssumeBound"
              />
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  const norm = normalizeRepoInput(newFleetRepo);
                  if (norm && !fleetRepos.includes(norm)) {
                    setFleetRepos([...fleetRepos, norm]);
                    setNewFleetRepo("");
                  }
                }}
              >
                <Plus size={15} /> Add
              </button>
            </div>

            <div className="chip-list">
              {fleetRepos.map((item) => (
                <span key={item} className="chip">
                  {item}
                  <button
                    type="button"
                    onClick={() => setFleetRepos(fleetRepos.filter((x) => x !== item))}
                    aria-label={`Remove ${item}`}
                  >
                    <Trash2 size={12} />
                  </button>
                </span>
              ))}
              {fleetRepos.length === 0 && <span className="pill">No fleet repos added (falls back to self-audit)</span>}
            </div>

            <div className="field">
              <label>Schedule (UTC Cron)</label>
              <div className="chip-list" style={{ marginTop: 4 }}>
                {CRON_PRESETS.map((p) => (
                  <button
                    key={p.cron}
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setCronInput(p.cron)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <input
                className="input"
                value={cronInput}
                onChange={(e) => setCronInput(e.target.value)}
                placeholder="30 1 * * *"
              />
            </div>

            <button type="button" className="btn btn-primary" onClick={() => void handleSaveFleetAndCron()} disabled={saving}>
              Save Fleet &amp; Schedule
            </button>
          </div>

          <div className="card">
            <h2>Detection Rules &amp; Self-Test</h2>
            <p className="card-desc">
              Verify custom Checkov, Semgrep, and YARA rules plus sandbox isolation using the Cyber Range.
            </p>
            <button
              type="button"
              className="btn btn-secondary"
              style={{ marginBottom: 14 }}
              onClick={() => void handleRunRange()}
              disabled={saving}
            >
              <Sparkles size={15} /> Run Detection Self-Test
            </button>

            <div className="chip-list">
              {ruleFiles.map((f) => (
                <button
                  key={f.path}
                  type="button"
                  className={`btn btn-sm ${selectedRulePath === f.path ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => void inspectRuleFile(f)}
                >
                  <FileCode2 size={13} /> {f.path.replace(/^rules\//, "")}
                </button>
              ))}
            </div>
            {selectedRulePath && <pre className="code-block">{selectedRuleText}</pre>}
          </div>
        </div>
      )}

      {tab === "settings" && (
        <div className="grid-2">
          <div className="card">
            <h2>
              <Lock size={16} style={{ verticalAlign: "-2px", marginRight: 6 }} />
              GitHub Connection &amp; Encrypted API Keys
            </h2>
            <p className="card-desc">
              Your GitHub PAT stays strictly in browser <code>sessionStorage</code>. API keys below are encrypted in your
              browser using Curve25519 sealed-box cryptography before saving to GitHub Secrets.
            </p>

            <div className="field">
              <label>SecBox Control Repository</label>
              <input
                className="input"
                value={controlPlane}
                onChange={(e) => setControlPlane(e.target.value)}
                placeholder="ritvikindupuri/secbox"
              />
            </div>

            <div className="field">
              <label>GitHub Personal Access Token (Session Only)</label>
              <div className="row">
                <input
                  type={showPat ? "text" : "password"}
                  className="input"
                  style={{ flex: 1 }}
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="github_pat_..."
                />
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowPat(!showPat)}>
                  {showPat ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => void refreshAll()}>
                  Verify
                </button>
              </div>
              <span style={{ fontSize: "0.76rem", color: "var(--muted)" }}>
                Fine-grained PAT scopes: Actions (R/W), Secrets (R/W), Variables (R/W), Contents (R/W), Workflows (R/W).
              </span>
            </div>

            <hr style={{ border: "none", borderTop: "1px solid var(--border)", margin: "16px 0" }} />

            <div className="field">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <label>Gemini API Key (Encrypted in GitHub Secrets)</label>
                {geminiSecretMeta ? (
                  <span className="pill pill-green">
                    Configured &middot; {new Date(geminiSecretMeta.updated_at).toLocaleDateString()}
                  </span>
                ) : (
                  <span className="pill pill-amber">Status unknown / not set</span>
                )}
              </div>
              <div className="row">
                <input
                  type={showGeminiKey ? "text" : "password"}
                  className="input"
                  style={{ flex: 1 }}
                  value={geminiKeyInput}
                  onChange={(e) => setGeminiKeyInput(e.target.value)}
                  placeholder="Paste new GEMINI_API_KEY to encrypt & save..."
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setShowGeminiKey(!showGeminiKey)}
                >
                  {showGeminiKey ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={saving}
                  onClick={() => void handleSaveSecret("GEMINI_API_KEY", geminiKeyInput, setGeminiKeyInput)}
                >
                  Save Key
                </button>
              </div>
            </div>

            <div className="field">
              <div className="row" style={{ justifyContent: "space-between" }}>
                <label>Private Repo Read Token (Optional SECBOX_TARGET_TOKEN)</label>
                {targetTokenMeta ? (
                  <span className="pill pill-green">
                    Configured &middot; {new Date(targetTokenMeta.updated_at).toLocaleDateString()}
                  </span>
                ) : (
                  <span className="pill">Optional</span>
                )}
              </div>
              <div className="row">
                <input
                  type={showTargetToken ? "text" : "password"}
                  className="input"
                  style={{ flex: 1 }}
                  value={targetTokenInput}
                  onChange={(e) => setTargetTokenInput(e.target.value)}
                  placeholder="Optional read token for private target repos..."
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setShowTargetToken(!showTargetToken)}
                >
                  {showTargetToken ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={saving}
                  onClick={() =>
                    void handleSaveSecret("SECBOX_TARGET_TOKEN", targetTokenInput, setTargetTokenInput)
                  }
                >
                  Save Token
                </button>
              </div>
            </div>
          </div>

          <div className="card">
            <h2>
              <Cpu size={16} style={{ verticalAlign: "-2px", marginRight: 6 }} />
              AI Model Configuration
            </h2>
            <p className="card-desc">
              Choose the primary Gemini model and automatic failover chain saved to GitHub Actions Variables.
            </p>

            <div className="field">
              <label>Primary Model (<code>GEMINI_MODEL</code>)</label>
              <select className="select" value={primaryModel} onChange={(e) => setPrimaryModel(e.target.value)}>
                {MODEL_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label>Or enter custom model ID</label>
              <input
                className="input"
                value={primaryModel}
                onChange={(e) => setPrimaryModel(e.target.value)}
                placeholder="gemini-4-hydrogen"
              />
            </div>

            <div className="field">
              <label>Automatic Fallback Models (comma-separated <code>GEMINI_FALLBACK_MODELS</code>)</label>
              <input
                className="input"
                value={fallbackModels}
                onChange={(e) => setFallbackModels(e.target.value)}
                placeholder="gemini-3.8-flash,gemini-3.5-flash-lite"
              />
            </div>

            <button type="button" className="btn btn-primary" onClick={() => void handleSaveModels()} disabled={saving}>
              Save Model Config
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
