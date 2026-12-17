import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, ExternalLink, Package, Trash2 } from "lucide-react";
import { GitHubClient, WorkflowArtifact, WorkflowJob, WorkflowRun } from "../lib/github";
import { formatDuration } from "../lib/helpers";
import { extractSandboxTagFromTitle, SandboxSessionRecord } from "../lib/sandboxes";
import { ContainerStage } from "./ContainerStage";

interface RunItemProps {
  run: WorkflowRun;
  linkedSession?: SandboxSessionRecord;
  prefetchedJobs?: WorkflowJob[];
  owner: string;
  repo: string;
  client: GitHubClient;
  canWrite: boolean;
  onDelete: (runId: number) => Promise<void>;
}

function dotClass(status: string, conclusion: string | null): string {
  if (status !== "completed") return "dot dot-info dot-pulse";
  if (conclusion === "success") return "dot dot-ok";
  if (conclusion === "cancelled" || conclusion === "skipped") return "dot dot-warn";
  return "dot dot-err";
}

function statusClass(status: string, conclusion: string | null): string {
  if (status !== "completed") return "status-label status-info";
  if (conclusion === "success") return "status-label status-ok";
  if (conclusion === "cancelled" || conclusion === "skipped") return "status-label status-warn";
  return "status-label status-err";
}

export function RunItem({
  run,
  linkedSession,
  prefetchedJobs,
  owner,
  repo,
  client,
  canWrite,
  onDelete,
}: RunItemProps) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [jobs, setJobs] = useState<WorkflowJob[]>(prefetchedJobs || []);
  const [artifacts, setArtifacts] = useState<WorkflowArtifact[]>([]);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (prefetchedJobs && prefetchedJobs.length > 0) {
      setJobs(prefetchedJobs);
    }
  }, [prefetchedJobs]);

  useEffect(() => {
    if (!open || run.status === "completed") return;
    const timer = window.setInterval(() => {
      void client.listJobs(owner, repo, run.id).then(setJobs).catch(() => undefined);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [open, run.status, run.id, client, owner, repo]);

  async function toggleDetails() {
    const next = !open;
    setOpen(next);
    if (!next) return;
    if (jobs.length > 0 && run.status === "completed") return;
    setLoading(true);
    setErr("");
    try {
      const [j, a] = await Promise.all([
        client.listJobs(owner, repo, run.id),
        client.listArtifacts(owner, repo, run.id),
      ]);
      setJobs(j);
      setArtifacts(a);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Failed to load session steps");
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete(e: React.MouseEvent) {
    e.stopPropagation();
    setDeleting(true);
    try {
      await onDelete(run.id);
    } finally {
      setDeleting(false);
    }
  }

  const parsedTag = extractSandboxTagFromTitle(run.display_title);
  const sessionLabel = parsedTag?.sessionId || linkedSession?.sessionId || `#${run.run_number}`;
  const targetLabel = parsedTag?.repo || linkedSession?.repo || run.name;
  const statusText = run.status === "completed" ? run.conclusion || "completed" : run.status;

  return (
    <div className="session-row">
      <div className="session-summary" onClick={() => void toggleDetails()} role="button" tabIndex={0}>
        <div className="session-left">
          {open ? <ChevronDown size={14} color="#71717a" /> : <ChevronRight size={14} color="#71717a" />}
          <span className={dotClass(run.status, run.conclusion)} />
          <span className="session-id-tag">{sessionLabel}</span>
          <span className="session-meta">
            {targetLabel} &middot; {formatDuration(run.run_started_at, run.updated_at)} &middot;{" "}
            {new Date(run.created_at).toLocaleString()}
          </span>
        </div>

        <div className="session-right" onClick={(e) => e.stopPropagation()}>
          <span className={statusClass(run.status, run.conclusion)}>{statusText}</span>
          <a className="btn btn-xs" href={run.html_url} target="_blank" rel="noreferrer">
            Logs <ExternalLink size={11} />
          </a>
          {canWrite && run.status === "completed" && (
            <button
              type="button"
              className="icon-btn"
              onClick={(e) => void handleDelete(e)}
              disabled={deleting}
              title="Delete workflow run"
              aria-label={`Delete run #${run.run_number}`}
            >
              <Trash2 size={13} />
            </button>
          )}
        </div>
      </div>

      {open && (
        <div className="session-drawer">
          {linkedSession?.prompt && (
            <div style={{ fontSize: "12px", color: "var(--ink-2)", marginBottom: 10 }}>
              <strong>Prompt:</strong> {linkedSession.prompt}
            </div>
          )}

          <ContainerStage run={run} jobs={jobs} linkedSession={linkedSession} />

          {loading && <div className="hint" style={{ marginTop: 8 }}>Syncing container steps...</div>}
          {err && <div className="notice notice-error" style={{ marginTop: 8 }}>{err}</div>}

          {artifacts.length > 0 && (
            <div className="artifact-row" style={{ marginTop: 10 }}>
              {artifacts.map((art) => (
                <a
                  key={art.id}
                  href={`${run.html_url}#artifacts`}
                  target="_blank"
                  rel="noreferrer"
                  className="artifact-link"
                >
                  <Package size={12} /> {art.name} ({Math.round(art.size_in_bytes / 1024)} KB)
                </a>
              ))}
            </div>
          )}

          {jobs.map((job) => (
            <div key={job.id} style={{ marginTop: 10 }}>
              <div style={{ fontSize: "12px", fontWeight: 600, marginBottom: 4 }}>
                {job.name}{" "}
                <span className="mono" style={{ color: "var(--ink-muted)", fontWeight: 400 }}>
                  ({job.status === "completed" ? job.conclusion : job.status})
                </span>
              </div>
              {job.steps && (
                <div className="steps-list">
                  {job.steps.map((step) => (
                    <div key={step.number} className="step-line">
                      <span className="step-name">
                        {step.number}. {step.name}
                      </span>
                      <span className="mono" style={{ fontSize: "11px", color: "var(--ink-muted)" }}>
                        {step.status === "completed" ? step.conclusion : step.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
