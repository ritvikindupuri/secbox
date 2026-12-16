import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  CalendarClock,
  CheckCircle2,
  FileCode2,
  GitBranch,
  KeyRound,
  Play,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import {
  CodeScanningAlert,
  GitHubClient,
  GitHubIssue,
  GitHubRepo,
  RepoCommit,
  RepoContentItem,
  WorkflowRun,
} from "./lib/github";
import {
  extractCronFromWorkflowYaml,
  normalizeRepoInput,
  parseTargetReposVar,
  updateCronInWorkflowYaml,
} from "./lib/helpers";
import { RunItem, statusPillClass } from "./components/RunItem";

type TabId = "audit" | "fleet" | "range" | "runs";

const RULE_FOLDERS = ["rules/semgrep", "rules/checkov", "rules/falco", "rules/yara"];
const CRON_PRESETS = [
  { label: "Nightly 01:30 UTC (8:30 PM EST)", cron: "30 1 * * *" },
  { label: "Weekdays 03:00 UTC (10:00 PM EST)", cron: "0 3 * * 1-5" },
  { label: "Daily 06:00 UTC (1:00 AM EST)", cron: "0 6 * * *" },
];

export default function App() {
  const [controlPlane, setControlPlane] = useState(
    () => localStorage.getItem("secbox_control_plane") || "ritvikindupuri/secbox"
  );
  const [token, setToken] = useState(() => sessionStorage.getItem("secbox_pat") || "");
  const [viewerLogin, setViewerLogin] = useState("");
  const [tab, setTab] = useState<TabId>("audit");

  const [banner, setBanner] = useState<{ kind: "ok" | "error" | "info"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Audit Launcher state
  const [targetInput, setTargetInput] = useState("ritvikindupuri/my-checkov-policies");
  const [targetRef, setTargetRef] = useState("");
  const [targetPaths, setTargetPaths] = useState("");
  const [role, setRole] = useState("auto");
  const [dryRun, setDryRun] = useState(false);
  const [taskPrompt, setTaskPrompt] = useState("");
  const [userRepos, setUserRepos] = useState<GitHubRepo[]>([]);
  const [targetCommits, setTargetCommits] = useState<RepoCommit[]>([]);

  // Fleet & Schedule state
  const [fleetRepos, setFleetRepos] = useState<string[]>([]);
  const [newFleetRepo, setNewFleetRepo] = useState("");
  const [cronInput, setCronInput] = useState("30 1 * * *");
  const [workflowSha, setWorkflowSha] = useState("");
  const [workflowText, setWorkflowText] = useState("");
  const [issues, setIssues] = useState<GitHubIssue[]>([]);
  const [issueTitle, setIssueTitle] = useState("");
  const [issueBody, setIssueBody] = useState("");

  // Cyber Range & Rules state
  const [rangeDomain, setRangeDomain] = useState("all");
  const [rangeMode, setRangeMode] = useState("deterministic-only");
  const [ruleFiles, setRuleFiles] = useState<RepoContentItem[]>([]);
  const [selectedRulePath, setSelectedRulePath] = useState("");
  const [selectedRuleText, setSelectedRuleText] = useState("");

  // Runs & SARIF Alerts state
  const [runs, setRuns] = useState<WorkflowRun[]>([]);
  const [alerts, setAlerts] = useState<CodeScanningAlert[]>([]);

  const [owner, repo] = useMemo(() => {
    const slug = normalizeRepoInput(controlPlane);
    const parts = slug.split("/");
    return [parts[0] || "ritvikindupuri", parts[1] || "secbox"];
  }, [controlPlane]);

  const client = useMemo(() => new GitHubClient(token), [token]);

  const refreshAll = useCallback(async () => {
    setBusy(true);
    try {
      const [runsData, alertsData, issuesData] = await Promise.all([
        client.listRuns(owner, repo, 20),
        client.listCodeScanningAlerts(owner, repo),
        client.listTaskIssues(owner, repo).catch(() => [] as GitHubIssue[]),
      ]);
      setRuns(runsData);
      setAlerts(alertsData);
      setIssues(issuesData);

      if (token.trim()) {
        try {
          const [viewer, repos, varVal, wf] = await Promise.all([
            client.getViewer(),
            client.listUserRepos(),
            client.getVariable(owner, repo, "SECBOX_TARGET_REPOS"),
            client.getFile(owner, repo, ".github/workflows/cyber-audit.yml"),
          ]);
          setViewerLogin(viewer.login);
          setUserRepos(repos);
          setFleetRepos(parseTargetReposVar(varVal || ""));
          setWorkflowSha(wf.sha);
          setWorkflowText(wf.text);
          const currentCron = extractCronFromWorkflowYaml(wf.text);
          if (currentCron) setCronInput(currentCron);
        } catch (authErr) {
          setViewerLogin("");
          setBanner({
            kind: "info",
            text: `Connected read-only; full write controls require a valid PAT (${
              authErr instanceof Error ? authErr.message : "check token"
            }).`,
          });
        }
      } else {
        setViewerLogin("");
      }

      const dirLists = await Promise.all(
        RULE_FOLDERS.map((folder) => client.listDirectory(owner, repo, folder).catch(() => []))
      );
      setRuleFiles(dirLists.flat().filter((item) => item.type === "file"));
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Failed to query GitHub" });
    } finally {
      setBusy(false);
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

  // Auto-poll every 6s when any workflow run is queued or in_progress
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
      const commits = await client.listCommits(tOwner, tRepo);
      setTargetCommits(commits);
    } catch {
      setTargetCommits([]);
    }
  }

  async function handleLaunchAudit(e: FormEvent) {
    e.preventDefault();
    if (!token.trim()) {
      setBanner({ kind: "error", text: "Add a GitHub PAT with Actions write permission to launch workflows." });
      return;
    }
    setBusy(true);
    setBanner(null);
    try {
      const slug = normalizeRepoInput(targetInput);
      await client.dispatchWorkflow(owner, repo, "cyber-audit.yml", "main", {
        repo: slug,
        target_ref: targetRef.trim(),
        target_paths: targetPaths.trim(),
        role,
        dry_run: dryRun ? "true" : "false",
        task_prompt: taskPrompt.trim(),
      });
      setBanner({
        kind: "ok",
        text: `Audit queued for ${slug || `${owner}/${repo}`} (role=${role}). Live run polling enabled.`,
      });
      setTimeout(() => void refreshAll(), 2200);
    } catch (e2) {
      setBanner({ kind: "error", text: e2 instanceof Error ? e2.message : "Dispatch failed" });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveFleet() {
    if (!token.trim()) {
      setBanner({ kind: "error", text: "GitHub PAT with Variables (Read & write) is required." });
      return;
    }
    setBusy(true);
    setBanner(null);
    try {
      await client.saveVariable(owner, repo, "SECBOX_TARGET_REPOS", fleetRepos.join(","));
      setBanner({ kind: "ok", text: `Saved SECBOX_TARGET_REPOS (${fleetRepos.length} target repos).` });
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Failed to save variable" });
    } finally {
      setBusy(false);
    }
  }

  async function handleSaveCron() {
    if (!token.trim()) {
      setBanner({ kind: "error", text: "GitHub PAT with Contents & Workflows (Read & write) is required." });
      return;
    }
    setBusy(true);
    setBanner(null);
    try {
      const latest = workflowText ? { text: workflowText, sha: workflowSha } : await client.getFile(owner, repo, ".github/workflows/cyber-audit.yml");
      const updatedYaml = updateCronInWorkflowYaml(latest.text, cronInput);
      await client.updateFile(
        owner,
        repo,
        ".github/workflows/cyber-audit.yml",
        updatedYaml,
        `chore(schedule): update nightly audit cron to ${cronInput}`,
        latest.sha
      );
      setBanner({ kind: "ok", text: `Updated nightly schedule to "${cronInput}" in cyber-audit.yml.` });
      await refreshAll();
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Failed to update cron schedule" });
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateIssue(e: FormEvent) {
    e.preventDefault();
    if (!issueTitle.trim()) return;
    setBusy(true);
    setBanner(null);
    try {
      await client.createTaskIssue(owner, repo, issueTitle.trim(), issueBody.trim());
      setIssueTitle("");
      setIssueBody("");
      setBanner({ kind: "ok", text: "Queued secbox-task GitHub Issue for the next scheduled sweep." });
      await refreshAll();
    } catch (e2) {
      setBanner({ kind: "error", text: e2 instanceof Error ? e2.message : "Could not create Issue" });
    } finally {
      setBusy(false);
    }
  }

  async function handleRunRange() {
    if (!token.trim()) {
      setBanner({ kind: "error", text: "Add a GitHub PAT with Actions write permission to run Cyber Range drills." });
      return;
    }
    setBusy(true);
    setBanner(null);
    try {
      await client.dispatchWorkflow(owner, repo, "cyber-range.yml", "main", {
        domain: rangeDomain,
        mode: rangeMode,
      });
      setBanner({ kind: "ok", text: `Cyber Range drill queued (${rangeDomain}, ${rangeMode}).` });
      setTimeout(() => void refreshAll(), 2200);
    } catch (e) {
      setBanner({ kind: "error", text: e instanceof Error ? e.message : "Cyber Range dispatch failed" });
    } finally {
      setBusy(false);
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

  const auditRuns = runs.filter((r) => r.path.includes("cyber-audit.yml"));
  const rangeRuns = runs.filter((r) => r.path.includes("cyber-range.yml"));

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <img src="./logo.png" alt="SecBox Logo" />
          <div>
            <h1 className="brand-title">SecBox Control Console</h1>
            <p className="brand-sub">
              1-Input Repo &amp; Commit Audits &middot; Air-Gapped Sandboxes &middot; Detection-as-Code
            </p>
          </div>
        </div>

        <div className="conn-bar">
          <input
            className="input input-sm"
            value={controlPlane}
            onChange={(e) => setControlPlane(e.target.value)}
            placeholder="owner/secbox"
            aria-label="SecBox control repository"
          />
          <input
            type="password"
            className="input input-sm"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="GitHub PAT (session only)"
            aria-label="GitHub Personal Access Token"
          />
          <button type="button" className="btn btn-secondary" onClick={() => void refreshAll()} disabled={busy}>
            <RefreshCw size={15} /> Sync
          </button>
          {viewerLogin ? (
            <span className="pill pill-green">
              <CheckCircle2 size={13} /> @{viewerLogin}
            </span>
          ) : (
            <span className="pill">
              <KeyRound size={13} /> Public Read-Only
            </span>
          )}
        </div>
      </header>

      <nav className="tabs">
        <button className={`tab-btn ${tab === "audit" ? "active" : ""}`} onClick={() => setTab("audit")}>
          <Shield size={16} /> Audit Repo
        </button>
        <button className={`tab-btn ${tab === "fleet" ? "active" : ""}`} onClick={() => setTab("fleet")}>
          <CalendarClock size={16} /> Fleet &amp; Schedule
        </button>
        <button className={`tab-btn ${tab === "range" ? "active" : ""}`} onClick={() => setTab("range")}>
          <Sparkles size={16} /> Cyber Range &amp; Rules
        </button>
        <button className={`tab-btn ${tab === "runs" ? "active" : ""}`} onClick={() => setTab("runs")}>
          <Activity size={16} /> Live Runs &amp; Alerts ({runs.length})
        </button>
      </nav>

      {banner && (
        <div className={`banner ${banner.kind === "error" ? "banner-error" : banner.kind === "ok" ? "banner-ok" : "banner-info"}`}>
          {banner.text}
        </div>
      )}

      {tab === "audit" && (
        <div className="grid-2">
          <form className="card" onSubmit={handleLaunchAudit}>
            <h2>1-Input Repo &amp; Commit Audit</h2>
            <p className="card-desc">
              Enter any GitHub repository URL or <code>owner/repo</code>. SecBox inspects git commit history with
              Gitleaks, auto-detects stacks, and scans inside <code>--network none</code> Docker.
            </p>

            <div className="field">
              <label>Repository URL or owner/repo</label>
              <div className="row">
                <input
                  className="input"
                  style={{ flex: 1 }}
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value)}
                  placeholder="https://github.com/ritvikindupuri/AssumeBound"
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void loadTargetCommits(targetInput)}
                >
                  <GitBranch size={15} /> Fetch Commits
                </button>
              </div>
            </div>

            {userRepos.length > 0 && (
              <div className="field">
                <label>Or pick from your GitHub repositories</label>
                <select
                  className="select"
                  value=""
                  onChange={(e) => {
                    if (e.target.value) {
                      setTargetInput(e.target.value);
                      void loadTargetCommits(e.target.value);
                    }
                  }}
                >
                  <option value="">Select a repository ({userRepos.length} available)...</option>
                  {userRepos.map((r) => (
                    <option key={r.id} value={r.full_name}>
                      {r.full_name} {r.private ? "(private)" : "(public)"} [{r.default_branch}]
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid-2">
              <div className="field">
                <label>Specialist Role</label>
                <select className="select" value={role} onChange={(e) => setRole(e.target.value)}>
                  <option value="auto">auto (detect stacks)</option>
                  <option value="red-team">red-team (attack surface)</option>
                  <option value="cloud-sec">cloud-sec (Terraform/IAM)</option>
                  <option value="container-sec">container-sec (Docker/K8s)</option>
                  <option value="ai-sec">ai-sec (MCP/LLM safety)</option>
                  <option value="blue-team">blue-team (Falco/detections)</option>
                  <option value="purple-team">purple-team (guardrails)</option>
                </select>
              </div>

              <div className="field">
                <label>Pinned Branch / Commit SHA (optional)</label>
                <input
                  className="input"
                  list="commit-options"
                  value={targetRef}
                  onChange={(e) => setTargetRef(e.target.value)}
                  placeholder="default branch HEAD"
                />
                <datalist id="commit-options">
                  {targetCommits.map((c) => (
                    <option key={c.sha} value={c.sha}>
                      {c.sha.slice(0, 7)} — {c.commit.message.split("\n")[0]}
                    </option>
                  ))}
                </datalist>
              </div>
            </div>

            <div className="field">
              <label>Subpaths filter (optional, comma-separated)</label>
              <input
                className="input"
                value={targetPaths}
                onChange={(e) => setTargetPaths(e.target.value)}
                placeholder="Leave blank for entire repo"
              />
            </div>

            <div className="field">
              <label>Custom Focus Prompt (optional)</label>
              <textarea
                className="textarea"
                rows={2}
                value={taskPrompt}
                onChange={(e) => setTaskPrompt(e.target.value)}
                placeholder="Optional: e.g. Focus on mcp_cli.py subprocess calls and CI workflow permissions"
              />
            </div>

            <div className="row" style={{ justifyContent: "space-between", marginTop: 8 }}>
              <label className="row" style={{ fontSize: "0.84rem", color: "var(--muted)", cursor: "pointer" }}>
                <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
                Dry run only (skip Gemini)
              </label>
              <button type="submit" className="btn btn-primary">
                <Play size={15} /> Run Security Audit
              </button>
            </div>
          </form>

          <div className="card">
            <h3>
              Latest Audit Runs (<code>cyber-audit.yml</code>)
            </h3>
            <p className="card-desc">
              Click any run below to inspect live step timings, <code>cyber-toolbox</code> container build status, and
              downloadable report artifacts.
            </p>
            {auditRuns.slice(0, 5).map((run) => (
              <RunItem key={run.id} run={run} owner={owner} repo={repo} client={client} />
            ))}
            {auditRuns.length === 0 && <div className="banner banner-info">No cyber-audit runs found yet.</div>}
          </div>
        </div>
      )}

      {tab === "fleet" && (
        <div className="grid-2">
          <div className="card">
            <h2>
              Nightly Target Fleet (<code>SECBOX_TARGET_REPOS</code>)
            </h2>
            <p className="card-desc">
              Repositories listed here run automatically in parallel on your scheduled sweep. Add <code>owner/repo</code>{" "}
              or <code>owner/repo@branch</code>.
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
              {fleetRepos.length === 0 && <span className="pill">Using fallback self-audit when empty</span>}
            </div>

            <button type="button" className="btn btn-primary" onClick={() => void handleSaveFleet()} disabled={busy}>
              Save Fleet Variable to GitHub
            </button>

            <hr style={{ border: "none", borderTop: "1px solid var(--border)", margin: "18px 0" }} />

            <h3>
              Nightly Cron Schedule (<code>cyber-audit.yml</code>)
            </h3>
            <p className="card-desc">
              Updates the <code>cron:</code> trigger on GitHub (requires PAT with <code>Workflows: Read &amp; write</code>).
            </p>
            <div className="chip-list">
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
            <div className="row">
              <input
                className="input"
                style={{ flex: 1 }}
                value={cronInput}
                onChange={(e) => setCronInput(e.target.value)}
                placeholder="30 1 * * *"
              />
              <button type="button" className="btn btn-primary" onClick={() => void handleSaveCron()} disabled={busy}>
                Save Schedule
              </button>
            </div>
          </div>

          <div className="card">
            <h2>
              Queued Overnight Tasks (<code>secbox-task</code> Issues)
            </h2>
            <p className="card-desc">
              Queue focused audits to run on the next scheduled sweep and close automatically when finished.
            </p>
            <form onSubmit={handleCreateIssue} style={{ marginBottom: 14 }}>
              <div className="field">
                <label>Task Title</label>
                <input
                  className="input"
                  value={issueTitle}
                  onChange={(e) => setIssueTitle(e.target.value)}
                  placeholder="Audit AssumeBound Terraform IAM permissions"
                />
              </div>
              <div className="field">
                <label>
                  Directives (<code>role:</code>, <code>target_repo:</code>, <code>target_ref:</code>)
                </label>
                <textarea
                  className="textarea"
                  rows={3}
                  value={issueBody}
                  onChange={(e) => setIssueBody(e.target.value)}
                  placeholder={"role: cloud-sec\ntarget_repo: ritvikindupuri/AssumeBound\ntarget_ref: main\n\nInspect IAM & S3 policies."}
                />
              </div>
              <button type="submit" className="btn btn-secondary" disabled={busy}>
                <Plus size={15} /> Queue Task Issue
              </button>
            </form>

            {issues.map((iss) => (
              <div key={iss.id} className="list-item row" style={{ justifyContent: "space-between" }}>
                <div>
                  <strong>#{iss.number}</strong> {iss.title}
                </div>
                <a href={iss.html_url} target="_blank" rel="noreferrer" className="pill pill-blue">
                  Open
                </a>
              </div>
            ))}
            {issues.length === 0 && <div className="banner banner-info">No open secbox-task issues queued.</div>}
          </div>
        </div>
      )}

      {tab === "range" && (
        <div className="grid-2">
          <div className="card">
            <h2>6-Agent Cyber Range Regression</h2>
            <p className="card-desc">
              Validates custom Checkov, Semgrep, and YARA rules plus kernel capability dropping against isolated{" "}
              <code>labs/vulnerable-stack/</code> fixtures.
            </p>
            <div className="grid-2">
              <div className="field">
                <label>Attack Domain</label>
                <select className="select" value={rangeDomain} onChange={(e) => setRangeDomain(e.target.value)}>
                  <option value="all">All Domains (Cloud, Container, AI)</option>
                  <option value="cloud">Cloud (Terraform IAM / S3 / SSH)</option>
                  <option value="container">Container (Docker / K8s / CapEff)</option>
                  <option value="ai">AI / MCP (Command / Path / Secret)</option>
                </select>
              </div>
              <div className="field">
                <label>Mode</label>
                <select className="select" value={rangeMode} onChange={(e) => setRangeMode(e.target.value)}>
                  <option value="deterministic-only">deterministic-only (fast, zero LLM quota)</option>
                  <option value="full-agent-drill">full-agent-drill (6-agent synthesis)</option>
                </select>
              </div>
            </div>
            <button type="button" className="btn btn-primary" onClick={() => void handleRunRange()} disabled={busy}>
              <Play size={15} /> Run Cyber Range Drill
            </button>

            <div style={{ marginTop: 16 }}>
              {rangeRuns.slice(0, 4).map((run) => (
                <RunItem key={run.id} run={run} owner={owner} repo={repo} client={client} />
              ))}
            </div>
          </div>

          <div className="card">
            <h2>
              Detection-as-Code Rules (<code>rules/</code>)
            </h2>
            <p className="card-desc">Click any rule file to inspect shared policies enforced across scans and CI drills.</p>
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

      {tab === "runs" && (
        <div className="grid-2">
          <div className="card">
            <h2>All Recent Workflow Runs</h2>
            <p className="card-desc">Auto-refreshes every 6 seconds while any job is active.</p>
            {runs.map((run) => (
              <RunItem key={run.id} run={run} owner={owner} repo={repo} client={client} />
            ))}
          </div>

          <div className="card">
            <h2>GitHub Security SARIF Alerts</h2>
            <p className="card-desc">
              Code Scanning alerts uploaded from <code>latest.sarif</code>.
            </p>
            {alerts.map((al) => (
              <div key={al.number} className="list-item">
                <div className="row" style={{ justifyContent: "space-between" }}>
                  <span className="row">
                    <ShieldAlert size={15} color="#ef4444" />
                    <strong>{al.rule.id}</strong>
                  </span>
                  <span className={statusPillClass("completed", al.state === "fixed" ? "success" : "failure")}>
                    {al.state}
                  </span>
                </div>
                <div style={{ fontSize: "0.82rem", color: "var(--muted)", marginTop: 4 }}>
                  {al.rule.description} &middot;{" "}
                  <a href={al.html_url} target="_blank" rel="noreferrer">
                    View alert #{al.number}
                  </a>
                </div>
              </div>
            ))}
            {alerts.length === 0 && (
              <div className="banner banner-info">
                No open SARIF alerts returned (or requires Security events read access).
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
