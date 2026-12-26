// What the quality gate costs and what it catches, from GitHub's own records:
//   node scripts/ci/gate-report.ts [<PR runs, 100 by default>]
// Two indicators for any change to a delivery step (the lean-fix skill reads them):
//   - minutes per delivery: a PR's opening to its merge and to the ti release that holds it;
//   - bugs caught at the gate: PRs, or fast deliveries checked on main, where a job failed until a
//     new commit fixed it, as a share of those plus the bug fixes merged in the same days (`fix/`
//     branches: bugs that got past it).
// Run it in a checkout with its tags fetched.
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
export type Merged = { branch: string; opened: string; merged: string; released?: string };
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

/** The delivery a run checked: a PR's branch, or main at a commit for the gate after a fast one. */
const deliveryOf = (run: Run) => (run.branch === "main" ? `main ${run.sha}` : run.branch);

/** The failures that stopped something: the same job passed later on the branch, on another
 *  commit. One that passed on the same commit was transient, and one never fixed is unknown. */
const bugs = (runs: Run[], jobs: Job[]) => {
  const runOf = new Map(runs.map((run) => [run.id, run]));
  const passes = Map.groupBy(
    jobs.filter((job) => job.conclusion === "success"),
    (job) => `${runOf.get(job.run)?.branch} ${job.name}`,
  );
  return jobs.flatMap((job) => {
    const run = runOf.get(job.run);
    const step = stepOf(job.name);
    if (run === undefined || job.conclusion !== "failure" || DERIVED.has(step)) return [];
    const later = (passes.get(`${run.branch} ${job.name}`) ?? []).filter(
      (pass) => pass.run >= run.id,
    );
    const sameCommit = later.some((pass) => runOf.get(pass.run)?.sha === run.sha);
    return later.length > 0 && !sameCommit ? [{ step, delivery: deliveryOf(run) }] : [];
  });
};

/** Each job's median minutes and the deliveries it stopped. `only` counts those no other did. */
export const jobCosts = (runs: Run[], jobs: Job[]): JobCost[] => {
  const found = bugs(runs, jobs);
  const stoppedBy = Map.groupBy(found, (bug) => bug.delivery);
  const steps = Map.groupBy(
    jobs.filter(
      (job) =>
        job.completed !== null &&
        (job.conclusion === "success" || job.conclusion === "failure") &&
        !DERIVED.has(stepOf(job.name)),
    ),
    (job) => stepOf(job.name),
  );
  return [...steps]
    .map(([name, done]) => {
      const caught = new Set(found.filter((bug) => bug.step === name).map((bug) => bug.delivery));
      return {
        name,
        runs: new Set(done.map((job) => job.run)).size,
        minutes: median(done.map((job) => minutes(job.started, job.completed ?? job.started))),
        caught: caught.size,
        only: [...caught].filter((d) => stoppedBy.get(d)?.every((bug) => bug.step === name)).length,
      };
    })
    .toSorted((a, b) => b.minutes - a.minutes);
};

/** The two indicators over the PRs merged in the period. `released` is when the first ti release
 *  holding the PR came out; a PR no app release holds has none. */
export const indicators = (runs: Run[], jobs: Job[], merged: Merged[]) => {
  const caught = new Set(bugs(runs, jobs).map((bug) => bug.delivery)).size;
  const escaped = merged.filter((pr) => /^(?:fast\/)?fix\//.test(pr.branch)).length;
  const toPhone = (fast: boolean) =>
    merged
      .filter((pr) => pr.branch.startsWith("fast/") === fast)
      .flatMap((pr) => (pr.released === undefined ? [] : [minutes(pr.opened, pr.released)]));
  return {
    toMerge: median(merged.map((pr) => minutes(pr.opened, pr.merged))),
    toPhone: median(toPhone(false)),
    fastToPhone: median(toPhone(true)),
    fast: toPhone(true).length,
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

/** When the first ti release holding a commit came out. */
const firstRelease = async (sha: string, releases: Map<string, string>) => {
  const { stdout } = await exec(
    "git",
    ["tag", "--contains", sha, "--list", "v*-ti", "--sort=creatordate"],
    { windowsHide: true },
  ).catch(() => ({ stdout: "" }));
  const tag = stdout.split("\n").find((name) => releases.has(name));
  return tag === undefined ? undefined : releases.get(tag);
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
  // The gates that ran on main after fast deliveries.
  runs.push(
    ...(
      (await gh(
        `${actions}/workflows/ci.yml/runs?event=workflow_dispatch&branch=main&status=completed&per_page=100`,
        ".workflow_runs[]|{id,branch:.head_branch,sha:.head_sha,at:.created_at}",
      )) as (Run & { at: string })[]
    ).filter((run) => run.at >= since),
  );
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
  const releases = new Map(
    (
      (await gh(
        "repos/{owner}/{repo}/releases?per_page=100",
        ".[]|{tag:.tag_name,at:.published_at}",
      )) as { tag: string; at: string }[]
    ).map(({ tag, at }) => [tag, at]),
  );
  const merged: Merged[] = [];
  for (let page = 1, more = true; more; page += 1) {
    const closed = (await gh(
      `repos/{owner}/{repo}/pulls?state=closed&sort=updated&direction=desc&per_page=100&page=${page}`,
      ".[]|{branch:.head.ref,opened:.created_at,merged:.merged_at,updated:.updated_at,sha:.merge_commit_sha}",
    )) as (Merged & { updated: string; sha: string })[];
    more = closed.length === 100 && (closed.at(-1)?.updated ?? "") >= since;
    merged.push(
      ...(await Promise.all(
        closed
          .filter((pr) => pr.merged !== null && pr.merged >= since)
          .map(async ({ branch, opened, merged, sha }) => {
            const released = await firstRelease(sha, releases);
            return { branch, opened, merged, ...(released === undefined ? {} : { released }) };
          }),
      )),
    );
  }
  const total = indicators(runs, jobs, merged);
  console.log(`${runs.length} gate runs since ${since}, ${merged.length} merged PRs`);
  if (missing > 0) console.log(`${missing} runs couldn't be read and are left out`);
  console.log(`Minutes per delivery, PR opened to merged: ${total.toMerge.toFixed(1)}`);
  console.log(`Minutes per delivery, PR opened to the ti release: ${total.toPhone.toFixed(1)}`);
  if (total.fast > 0)
    console.log(`The same for ${total.fast} fast deliveries: ${total.fastToPhone.toFixed(1)}`);
  console.log(
    `Bugs caught at the gate: ${(total.caughtShare * 100).toFixed(0)}% ` +
      `(${total.caught} deliveries stopped, ${total.escaped} fix/ PRs merged)\n`,
  );
  console.log("Minutes  Runs  Caught  Only here  Job");
  for (const job of jobCosts(runs, jobs))
    console.log(
      `${job.minutes.toFixed(1).padStart(7)}${String(job.runs).padStart(6)}` +
        `${String(job.caught).padStart(8)}${String(job.only).padStart(11)}  ${job.name}`,
    );
};

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
