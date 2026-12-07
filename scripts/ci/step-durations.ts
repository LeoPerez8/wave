// The step fields we read from GitHub's "list jobs for a workflow run attempt" API.
export interface Step {
  name: string;
  status: string;
  conclusion: string | null;
  started_at: string | null;
  completed_at: string | null;
}

export interface Job {
  started_at: string;
  steps?: Step[];
}

// The jobs API lags behind the runner. Steps run in order, so once it shows the named
// step (the one reporting) as started, every step before it has its final state.
export function reachedStep(job: Job, name: string): boolean {
  return (job.steps ?? []).some(
    (step) => step.name === name && step.status !== "pending" && step.status !== "queued",
  );
}

/** A step scripts/ci/check.sh ran inside one workflow step, as step.sh timed it. */
export interface CheckStep {
  job: string;
  name: string;
  seconds: number;
  failed: boolean;
}

/** The lines step.sh appends for check.sh: `<job>\t<step>\t<seconds>\t<success|failure>`. */
export function parseCheckSteps(text: string): CheckStep[] {
  return text.split("\n").flatMap((line) => {
    const [job, name, seconds, status] = line.split("\t");
    if (!job || !name || !/^\d+$/.test(seconds ?? "")) return [];
    return [{ job, name, seconds: Number(seconds), failed: status !== "success" }];
  });
}

/** A workflow step named `check.sh <job>` shows as the steps that job timed, when it timed any. */
export function formatStepDurations(job: Job, now: Date, checks: CheckStep[] = []): string {
  const total = formatDuration(now.getTime() - Date.parse(job.started_at));
  const rows = (job.steps ?? [])
    .filter((step) => step.status === "completed")
    .flatMap((step) => {
      const ran = checks.filter((check) => `check.sh ${check.job}` === step.name);
      if (ran.length === 0) return [`| ${step.name} | ${stepTime(step)} |`];
      return ran.map(
        (check) =>
          `| ${check.name} | ${formatDuration(check.seconds * 1000)}${check.failed ? " ❌" : ""} |`,
      );
    });
  return [
    "<details>",
    `<summary>⏱️ Job took ${total} up to this report</summary>`,
    "",
    "| Step | Time |",
    "|---|---|",
    ...rows,
    "",
    "</details>",
  ].join("\n");
}

function stepTime(step: Step): string {
  if (step.conclusion === "skipped") return "skipped";
  const time = formatDuration(
    Date.parse(step.completed_at ?? "") - Date.parse(step.started_at ?? ""),
  );
  return step.conclusion === "failure" ? `${time} ❌` : time;
}

function formatDuration(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;
}
