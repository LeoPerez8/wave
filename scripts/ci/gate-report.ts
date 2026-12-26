// What the quality gate costs and what it catches, from GitHub's own records:
//   node scripts/ci/gate-report.ts [<PR runs, 100 by default>]
// Two indicators for any change to a delivery step (the lean-fix skill reads them):
//   - minutes per delivery: a PR's opening to its merge, and each job's median time;
//   - bugs caught at the gate: PRs where a job failed and only a new commit fixed it, as a share
//     of those plus the bug fixes merged in the same days (`fix/` branches: bugs that got past it).
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

export type Run = { id: number; branch: string; sha: string };
export type Job = {
  run: number;
  name: string;
  conclusion: string | null;
  started: string;
  completed: string | null;
};
export type Merged = { branch: string; opened: string; merged: string };
export type JobCost = { name: string; runs: number; minutes: number; caught: number; only: number };

/** Jobs that repeat or report another's result, or only prepare the run. */
const DERIVED = new Set([
  "Changes",
  "Checks",
  "PR checks",
  "Release source",
  "Report",
  "Early reports",
]);
const stepOf = (name: string) => name.replace(/^Tests \d+\/\d+$/, "Tests");
const minutes = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 60_000;

export const median = (values: number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? 0;
  return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? 0) + upper) / 2;
};

/** Each job's median minutes and the PRs it stopped. A failure that passed on the same commit is
 *  a transient one and caught nothing. `only` counts the PRs no other job stopped. */
export const jobCosts = (runs: Run[], jobs: Job[]): JobCost[] => {
  const runOf = new Map(runs.map((run) => [run.id, run]));
  const passed = new Set(
    jobs
      .filter((job) => job.conclusion === "success")
      .map((job) => `${runOf.get(job.run)?.sha} ${job.name}`),
  );
  const steps = new Map<string, { runs: Set<number>; times: number[]; branches: Set<string> }>();
  const stoppedBy = new Map<string, Set<string>>();
  for (const job of jobs) {
    const run = runOf.get(job.run);
    if (run === undefined || job.completed === null) continue;
    if (job.conclusion !== "success" && job.conclusion !== "failure") continue;
    const name = stepOf(job.name);
    const step = steps.get(name) ?? { runs: new Set(), times: [], branches: new Set() };
    steps.set(name, step);
    step.runs.add(run.id);
    step.times.push(minutes(job.started, job.completed));
    if (job.conclusion === "success" || passed.has(`${run.sha} ${job.name}`)) continue;
    step.branches.add(run.branch);
    if (!DERIVED.has(name))
      stoppedBy.set(run.branch, (stoppedBy.get(run.branch) ?? new Set()).add(name));
  }
  return [...steps]
    .filter(([name]) => !DERIVED.has(name))
    .map(([name, step]) => ({
      name,
      runs: step.runs.size,
      minutes: median(step.times),
      caught: step.branches.size,
      only: [...step.branches].filter((branch) => stoppedBy.get(branch)?.size === 1).length,
    }))
    .toSorted((a, b) => b.minutes - a.minutes);
};

/** The two indicators over the PRs merged in the period. */
export const indicators = (runs: Run[], jobs: Job[], merged: Merged[]) => {
  const runOf = new Map(runs.map((run) => [run.id, run]));
  const passed = new Set(
    jobs.filter((j) => j.conclusion === "success").map((j) => `${runOf.get(j.run)?.sha} ${j.name}`),
  );
  const caught = new Set(
    jobs
      .filter((job) => job.conclusion === "failure" && !DERIVED.has(stepOf(job.name)))
      .filter((job) => !passed.has(`${runOf.get(job.run)?.sha} ${job.name}`))
      .flatMap((job) => runOf.get(job.run)?.branch ?? []),
  ).size;
  const escaped = merged.filter((pr) => pr.branch.startsWith("fix/")).length;
  return {
    minutesPerDelivery: median(merged.map((pr) => minutes(pr.opened, pr.merged))),
    caught,
    escaped,
    caughtShare: caught + escaped === 0 ? 0 : caught / (caught + escaped),
  };
};

const exec = promisify(execFile);
const gh = async (path: string, jq: string): Promise<unknown[]> => {
  const { stdout } = await exec("gh", ["api", path, "--jq", jq], {
    maxBuffer: 1 << 26,
    windowsHide: true,
  });
  return stdout
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as unknown);
};

const main = async () => {
  const wanted = Number(process.argv[2] ?? 100);
  if (!Number.isInteger(wanted) || wanted < 1) throw new Error("Give a number of PR runs.");
  const pages = Array.from({ length: Math.ceil(wanted / 100) }, (_, i) => i + 1);
  const actions = "repos/{owner}/{repo}/actions";
  const runs = (
    await Promise.all(
      pages.map((page) =>
        gh(
          `${actions}/workflows/ci.yml/runs?event=pull_request&status=completed&per_page=100&page=${page}`,
          ".workflow_runs[]|{id,branch:.head_branch,sha:.head_sha,at:.created_at}",
        ),
      ),
    )
  )
    .flat()
    .slice(0, wanted) as (Run & { at: string })[];
  const since = runs.at(-1)?.at ?? "";
  const jobs: Job[] = [];
  let missing = 0;
  const queue = [...runs];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      for (let run = queue.pop(); run !== undefined; run = queue.pop())
        try {
          const found = await gh(
            `${actions}/runs/${run.id}/jobs?filter=all&per_page=100`,
            ".jobs[]|{run:.run_id,name,conclusion,started:.started_at,completed:.completed_at}",
          );
          jobs.push(...(found as Job[]));
        } catch {
          missing += 1;
        }
    }),
  );
  const merged = (
    (await gh(
      "repos/{owner}/{repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100",
      ".[]|select(.merged_at!=null)|{branch:.head.ref,opened:.created_at,merged:.merged_at}",
    )) as Merged[]
  ).filter((pr) => pr.merged >= since);
  const total = indicators(runs, jobs, merged);
  console.log(`${runs.length} PR runs since ${since}, ${merged.length} merged PRs`);
  if (missing > 0) console.log(`${missing} runs couldn't be read and are left out`);
  console.log(`Minutes per delivery (PR opened to merged): ${total.minutesPerDelivery.toFixed(1)}`);
  console.log(
    `Bugs caught at the gate: ${(total.caughtShare * 100).toFixed(0)}% ` +
      `(${total.caught} PRs stopped, ${total.escaped} fix/ PRs merged)\n`,
  );
  console.log("Minutes  Runs  Caught  Only here  Job");
  for (const job of jobCosts(runs, jobs))
    console.log(
      `${job.minutes.toFixed(1).padStart(7)}${String(job.runs).padStart(6)}` +
        `${String(job.caught).padStart(8)}${String(job.only).padStart(11)}  ${job.name}`,
    );
};

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
