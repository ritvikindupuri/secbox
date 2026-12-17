import { useEffect, useState } from "react";
import { Box, Check, ExternalLink, Loader2, X } from "lucide-react";
import { WorkflowJob, WorkflowRun } from "../lib/github";
import {
  deriveContainerTelemetry,
  extractSandboxTagFromTitle,
  SandboxSessionRecord,
} from "../lib/sandboxes";

interface ContainerStageProps {
  run: WorkflowRun;
  jobs: WorkflowJob[];
  linkedSession?: SandboxSessionRecord;
}

function formatClock(startIso?: string | null, endIso?: string | null, liveTickMs?: number): string {
  if (!startIso) return "00:00";
  const start = Date.parse(startIso);
  const end = endIso ? Date.parse(endIso) : liveTickMs || Date.now();
  const secs = Math.max(0, Math.floor((end - start) / 1000));
  const m = Math.floor(secs / 60)
    .toString()
    .padStart(2, "0");
  const s = (secs % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

export function ContainerStage({ run, jobs, linkedSession }: ContainerStageProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (run.status === "completed") return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [run.status]);

  const tag = extractSandboxTagFromTitle(run.display_title);
  const sessionId = tag?.sessionId || linkedSession?.sessionId || `run-${run.run_number}`;
  const repoSlug = tag?.repo || linkedSession?.repo || "target";
  const telemetry = deriveContainerTelemetry(run, jobs, sessionId, repoSlug);

  const isFinished = telemetry.phase === "destroyed";
  const ringRadius = 26;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc - (telemetry.progressPct / 100) * ringCirc;

  const phaseBadge =
    telemetry.phase === "queued"
      ? "ALLOCATING"
      : telemetry.phase === "building"
        ? "BUILDING IMAGE"
        : telemetry.phase === "mounting"
          ? "STAGING WORKSPACE"
          : telemetry.phase === "running"
            ? "CONTAINER ACTIVE"
            : telemetry.phase === "destroying"
              ? "TERMINATING"
              : run.conclusion === "success"
                ? "DESTROYED"
                : (run.conclusion || "DONE").toUpperCase();

  const elapsed = formatClock(
    run.run_started_at || run.created_at,
    run.status === "completed" ? run.updated_at : null,
    nowMs
  );

  const visibleCmds = telemetry.checklist.filter((item) => item.status !== "pending");

  return (
    <section className="kasm-stage" data-phase={telemetry.phase} aria-live="polite">
      <div className="kasm-grid">
        {/* Left: Live Container Session Viewport */}
        <div className="kasm-viewport">
          <div className="kasm-chrome">
            <div className="kasm-chrome-left">
              <span className={`kasm-led ${isFinished ? "led-done" : "led-live"}`} />
              <span className="mono" style={{ fontSize: "12px", color: "#f4f4f5" }}>
                {linkedSession?.runtime === "space"
                  ? "SPACE · Firecracker microVM"
                  : "cyber-toolbox:latest · Docker"}
              </span>
            </div>
            <div className="kasm-chrome-right">
              <span className="mono kasm-timer">{elapsed}</span>
              <span className={`mono kasm-phase-pill phase-${telemetry.phase}`}>{phaseBadge}</span>
            </div>
          </div>

          <div className="kasm-center">
            <div className="kasm-ring-wrap">
              <svg className="kasm-ring" width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
                <circle className="kasm-ring-bg" cx="32" cy="32" r={ringRadius} />
                <circle
                  className={`kasm-ring-fg ${!isFinished ? "kasm-ring-live" : ""}`}
                  cx="32"
                  cy="32"
                  r={ringRadius}
                  strokeDasharray={ringCirc}
                  strokeDashoffset={ringOffset}
                />
              </svg>
              <div className="kasm-ring-icon">
                <Box size={18} color={telemetry.containerAlive ? "#fafafa" : "#a1a1aa"} />
              </div>
            </div>

            <div className="kasm-status-copy">
              <div className="kasm-headline">{telemetry.headline}</div>
              <div className="kasm-specs mono">
                <span>--network none</span>
                <span>--cap-drop=ALL</span>
                <span>uid=1001</span>
                <span>{repoSlug}</span>
              </div>
            </div>
          </div>

          <div className="kasm-console mono">
            {visibleCmds.length === 0 ? (
              <div className="kasm-log-line">
                <span className="kasm-prompt">$</span> dispatching workflow to ubuntu-latest runner
                <span className="kasm-cursor">_</span>
              </div>
            ) : (
              visibleCmds.map((item) => (
                <div key={item.id} className="kasm-log-line">
                  <span
                    className={
                      item.status === "done"
                        ? "kasm-tag-ok"
                        : item.status === "error"
                          ? "kasm-tag-err"
                          : "kasm-tag-run"
                    }
                  >
                    [{item.status === "done" ? "ok" : item.status === "error" ? "err" : ".."}]
                  </span>{" "}
                  <span>{item.cmd}</span>
                  {item.status === "active" && <span className="kasm-cursor">_</span>}
                </div>
              ))
            )}
          </div>
        </div>

        {/* Right: Provisioning Sequence Checklist */}
        <div className="kasm-sidebar">
          <div className="kasm-sidebar-head">
            <div>
              <div className="kasm-kicker">CONTAINER SESSION</div>
              <div className="mono" style={{ fontSize: "13px", fontWeight: 600 }}>
                {sessionId}
              </div>
            </div>
            {run.html_url ? (
              <a className="btn btn-xs" href={run.html_url} target="_blank" rel="noreferrer">
                Logs <ExternalLink size={11} />
              </a>
            ) : (
              <span className="mono" style={{ fontSize: "11px", color: "var(--ink-muted)" }}>
                dispatching
              </span>
            )}
          </div>

          <div className="kasm-checklist">
            {telemetry.checklist.map((item, idx) => (
              <div key={item.id} className={`kasm-step status-${item.status}`}>
                <div className="kasm-step-icon">
                  {item.status === "done" && <Check size={12} color="#15803d" />}
                  {item.status === "error" && <X size={12} color="#b91c1c" />}
                  {item.status === "active" && <Loader2 size={12} className="spin" color="#09090b" />}
                  {item.status === "pending" && <span className="kasm-step-num">{idx + 1}</span>}
                </div>
                <div className="kasm-step-body">
                  <div className="kasm-step-title">{item.label}</div>
                  <div className="kasm-step-detail mono">{item.detail}</div>
                </div>
              </div>
            ))}
          </div>

          <div className="kasm-sidebar-foot">
            <div className="sandbox-progress-track">
              <div className="sandbox-progress-fill" style={{ width: `${telemetry.progressPct}%` }} />
            </div>
            <div className="kasm-active-step mono">
              <span>{telemetry.activeStepName}</span>
              <span>{telemetry.progressPct}%</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
