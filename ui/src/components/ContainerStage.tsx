import { ExternalLink } from "lucide-react";
import { WorkflowJob, WorkflowRun } from "../lib/github";
import { deriveContainerTelemetry, extractSpaceTagFromTitle, SpaceSessionRecord } from "../lib/spaces";

interface ContainerStageProps {
  run: WorkflowRun;
  jobs: WorkflowJob[];
  linkedSession?: SpaceSessionRecord;
}

export function ContainerStage({ run, jobs, linkedSession }: ContainerStageProps) {
  const telemetry = deriveContainerTelemetry(run, jobs);
  const tag = extractSpaceTagFromTitle(run.display_title);
  const sessionId = tag?.sessionId || linkedSession?.sessionId || `run-${run.run_number}`;
  const isKinetic =
    telemetry.phase === "building" ||
    telemetry.phase === "mounting" ||
    telemetry.phase === "running" ||
    telemetry.phase === "destroying";

  const pipeLabel =
    telemetry.phase === "queued"
      ? "awaiting runner"
      : telemetry.phase === "building"
        ? "docker build"
        : telemetry.phase === "mounting"
          ? "mount :ro"
          : telemetry.phase === "running"
            ? "--network none"
            : telemetry.phase === "destroying"
              ? "docker rm -f"
              : "torn down";

  return (
    <section className="sandbox-stage" data-phase={telemetry.phase} aria-live="polite">
      <div className="sandbox-stage-head">
        <div className="sandbox-stage-title">
          <span
            className={`dot ${
              telemetry.phase === "destroyed"
                ? run.conclusion === "success"
                  ? "dot-ok"
                  : "dot-err"
                : telemetry.phase === "destroying"
                  ? "dot-warn"
                  : "dot-info dot-pulse"
            }`}
          />
          <span className="mono" style={{ fontWeight: 600 }}>
            {sessionId}
          </span>
          <span style={{ color: "var(--ink-muted)", fontSize: "12px" }}>{telemetry.headline}</span>
        </div>

        <div className="session-right">
          {telemetry.totalSteps > 0 && (
            <span className="mono" style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
              step {telemetry.completedSteps}/{telemetry.totalSteps}
            </span>
          )}
          <a className="btn btn-xs" href={run.html_url} target="_blank" rel="noreferrer">
            Live logs <ExternalLink size={11} />
          </a>
        </div>
      </div>

      <div className="sandbox-diagram">
        <div className="sbx-node">
          <div className="sbx-node-kicker">HOST WORKSPACE</div>
          <div className="sbx-node-title mono">ubuntu-latest</div>
          <div className="sbx-kv">
            <span>dir</span>
            <code title={`/spaces/${sessionId}`}>/spaces/{sessionId.slice(0, 14)}</code>
          </div>
          <div className="sbx-kv">
            <span>target</span>
            <code>{tag?.repo || linkedSession?.repo || "control-plane"}</code>
          </div>
        </div>

        <div className="sbx-pipe" data-kinetic={isKinetic ? "true" : "false"}>
          <div className="sbx-pipe-label mono">{pipeLabel}</div>
          <svg className="sbx-pipe-svg" viewBox="0 0 120 16" preserveAspectRatio="none" aria-hidden="true">
            <line
              x1="2"
              y1="8"
              x2="112"
              y2="8"
              className={`sbx-pipe-line ${isKinetic ? "sbx-pipe-flow" : ""}`}
            />
            <polygon points="112,4 119,8 112,12" className="sbx-pipe-arrow" />
          </svg>
        </div>

        <div className={`sbx-container phase-${telemetry.phase}`}>
          <div className="sbx-container-bar">
            <span className="mono" style={{ fontWeight: 600, fontSize: "12px" }}>
              cyber-toolbox:latest
            </span>
            <span className="sbx-state-tag mono">{telemetry.phase}</span>
          </div>

          <div className="sbx-kv-grid">
            <div className="sbx-kv">
              <span>network</span>
              <code>none</code>
            </div>
            <div className="sbx-kv">
              <span>caps</span>
              <code>ALL dropped</code>
            </div>
            <div className="sbx-kv">
              <span>mounts</span>
              <code>/workspace:ro · /rules:ro</code>
            </div>
            <div className="sbx-kv">
              <span>uid</span>
              <code>1001 (non-root)</code>
            </div>
          </div>

          {isKinetic && <div className="sbx-scan-bar" aria-hidden="true" />}
        </div>
      </div>

      <div className="sandbox-progress-track">
        <div
          className="sandbox-progress-fill"
          style={{ width: `${telemetry.progressPct}%` }}
        />
      </div>

      <div className="sandbox-step-ticker mono">
        <span className="sbx-ticker-prefix">&gt;</span>
        <span>{telemetry.activeStepName}</span>
      </div>
    </section>
  );
}
