import { useState } from "react";
import { ChevronDown, ChevronRight, ExternalLink, Package, Trash2 } from "lucide-react";
import { GitHubClient, WorkflowArtifact, WorkflowJob, WorkflowRun } from "../lib/github";
import { formatDuration } from "../lib/helpers";

interface RunItemProps {
  run: WorkflowRun;
  owner: string;
  repo: string;
  client: GitHubClient;
  canWrite: boolean;
  onDelete: (runId: number) => Promise<void>;
}

export function statusPillClass(status: string, conclusion: string | null): string {
  if (status !== "completed") return "pill pill-blue";
  if (conclusion === "success") return "pill pill-green";
  if (conclusion === "cancelled" || conclusion === "skipped") return "pill pill-amber";
  return "pill pill-red";
}

export function RunItem({ run, owner, repo, client, canWrite, onDelete }: RunItemProps) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [jobs, setJobs] = useState<WorkflowJob[]>([]);
  const [artifacts, setArtifacts] = useState<WorkflowArtifact[]>([]);
  const [err, setErr] = useState("");

  async function toggleDetails() {
    const next = !open;
    setOpen(next);
    if (!next || jobs.length > 0) return;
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
      setErr(e instanceof Error ? e.message : "Failed to load run details");
    } finally {
      setLoading(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    try {
      await onDelete(run.id);
    } finally {
      setDeleting(false);
    }
  }

  const label = run.status === "completed" ? run.conclusion || "completed" : run.status;

  return (
    <div className="list-item">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <div className="row">
          <button type="button" className="btn btn-secondary btn-sm" onClick={toggleDetails}>
            {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            #{run.run_number}
          </button>
          <div>
            <strong>{run.name}</strong>
            <div style={{ fontSize: "0.78rem", color: "var(--muted)" }}>
              {run.event} &middot; {formatDuration(run.run_started_at, run.updated_at)} &middot;{" "}
              {new Date(run.created_at).toLocaleString()}
            </div>
          </div>
        </div>
        <div className="row">
          <span className={statusPillClass(run.status, run.conclusion)}>{label}</span>
          <a className="btn btn-secondary btn-sm" href={run.html_url} target="_blank" rel="noreferrer">
            View <ExternalLink size={13} />
          </a>
          {canWrite && run.status === "completed" && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void handleDelete()}
              disabled={deleting}
              title="Delete workflow run"
              aria-label={`Delete run #${run.run_number}`}
            >
              <Trash2 size={13} color="#ef4444" />
            </button>
          )}
        </div>
      </div>

      {open && (
        <div style={{ marginTop: 12 }}>
          {loading && <div className="banner banner-info">Loading steps and reports...</div>}
          {err && <div className="banner banner-error">{err}</div>}
          {artifacts.length > 0 && (
            <div className="row" style={{ marginBottom: 10 }}>
              {artifacts.map((art) => (
                <a
                  key={art.id}
                  href={`${run.html_url}#artifacts`}
                  target="_blank"
                  rel="noreferrer"
                  className="pill pill-blue"
                >
                  <Package size={12} /> {art.name} ({Math.round(art.size_in_bytes / 1024)} KB)
                </a>
              ))}
            </div>
          )}
          {jobs.map((job) => (
            <div key={job.id} style={{ marginBottom: 8 }}>
              <div className="row" style={{ marginBottom: 4 }}>
                <span style={{ fontSize: "0.82rem", fontWeight: 700 }}>{job.name}</span>
                <span className={statusPillClass(job.status, job.conclusion)}>
                  {job.status === "completed" ? job.conclusion : job.status}
                </span>
              </div>
              {job.steps && (
                <div className="steps-grid">
                  {job.steps.map((step) => (
                    <div key={step.number} className="step-box">
                      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {step.number}. {step.name}
                      </span>
                      <span className={statusPillClass(step.status, step.conclusion)}>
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
