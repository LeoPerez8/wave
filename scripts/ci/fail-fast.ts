// Decides, from a PR run's jobs, whether a failed check should stop the rest of the run
// (scripts/ci/fail-fast.sh). Reads the jobs API's answer as JSON from stdin and prints one word:
//   stop  a job failed and others still run: post the reports so far and cancel the run
//   wait  nothing failed yet and the checks are still running
//   done  PR checks has started, so nothing is left to stop; the Report job posts the rest
// It logs the failed jobs to stderr.
//   gh api .../actions/runs/<id>/attempts/<n>/jobs | node scripts/ci/fail-fast.ts "<own job>"
import { readFileSync } from "node:fs";

type Job = { name: string; status: string; conclusion: string | null };

/** Jobs that wait for every check (PR checks, Report) or are this watcher itself. */
const AFTER_THE_CHECKS = ["PR checks", "Report"];
const FAILED = new Set(["failure", "timed_out", "startup_failure"]);

const isJob = (value: unknown): value is Job =>
  typeof value === "object" &&
  value !== null &&
  "name" in value &&
  typeof value.name === "string" &&
  "status" in value &&
  typeof value.status === "string" &&
  "conclusion" in value &&
  (value.conclusion === null || typeof value.conclusion === "string");

const parseJobs = (input: string): Job[] => {
  let value: unknown;
  try {
    value = JSON.parse(input);
  } catch {
    value = undefined;
  }
  const jobs =
    typeof value === "object" && value !== null && "jobs" in value ? value.jobs : undefined;
  if (!Array.isArray(jobs) || !jobs.every(isJob))
    throw new Error(
      "Invalid jobs JSON: expected the jobs API's answer, a jobs array whose entries have a string name and status and a nullable string conclusion.",
    );
  return jobs;
};

const verdict = (jobs: Job[], own: string): "stop" | "wait" | "done" => {
  const ignored = new Set([own, ...AFTER_THE_CHECKS]);
  const checks = jobs.filter((job) => !ignored.has(job.name));
  const failed = checks.filter((job) => job.conclusion !== null && FAILED.has(job.conclusion));
  const unfinished = checks.filter((job) => job.status !== "completed");
  for (const job of failed) process.stderr.write(`${job.name}: ${job.conclusion}\n`);
  if (failed.length > 0) return unfinished.length > 0 ? "stop" : "done";
  const admitted = jobs.some((job) => job.name === "PR checks");
  return admitted && unfinished.length === 0 ? "done" : "wait";
};

const own = process.argv[2] ?? "Fail fast";
try {
  process.stdout.write(`${verdict(parseJobs(readFileSync(0, "utf8")), own)}\n`);
} catch (error) {
  process.stderr.write(`${(error as Error).message}\n`);
  process.exitCode = 1;
}
