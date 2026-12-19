// Reads a PR run's jobs for scripts/ci/early-reports.sh, which posts a failed check's report
// before the slowest check ends. Takes the jobs API's answer as JSON from stdin and prints a word
// and the number of failed checks:
//   running <n>  checks are still running; when <n> grew, post the reports finished so far
//   done <n>     every check finished and PR checks has started; the Report job posts the rest
// It logs the failed jobs to stderr.
//   gh api .../actions/runs/<id>/attempts/<n>/jobs | node scripts/ci/early-reports.ts "<own job>"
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

const verdict = (jobs: Job[], own: string): string => {
  const ignored = new Set([own, ...AFTER_THE_CHECKS]);
  const checks = jobs.filter((job) => !ignored.has(job.name));
  const failed = checks.filter((job) => job.conclusion !== null && FAILED.has(job.conclusion));
  const unfinished = checks.filter((job) => job.status !== "completed");
  for (const job of failed) process.stderr.write(`${job.name}: ${job.conclusion}\n`);
  // A failure with nothing left running ends the checks even before PR checks is listed.
  const admitted = failed.length > 0 || jobs.some((job) => job.name === "PR checks");
  return `${admitted && unfinished.length === 0 ? "done" : "running"} ${failed.length}`;
};

const own = process.argv[2] ?? "Early reports";
try {
  process.stdout.write(`${verdict(parseJobs(readFileSync(0, "utf8")), own)}\n`);
} catch (error) {
  process.stderr.write(`${(error as Error).message}\n`);
  process.exitCode = 1;
}
