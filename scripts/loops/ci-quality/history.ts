// What the past says: the kinds of bug that escaped, and the checks that failed for no reason.

/** The kinds of place a bug can escape from, by the files its fix changed. The first match counts. */
const AREAS: readonly (readonly [string, RegExp])[] = [
  // A test or a doc is where a fix is checked or told, not where the bug was.
  [
    "",
    /\.(?:test|spec)\.[cm]?[jt]sx?$|\/src\/test\/|\.md$|^docs\/|(?:^|\/)(?:fixtures|testdata)\//,
  ],
  ["core", /^packages\/core\/src\//],
  ["scripts", /^scripts\/.*\.(?:[cm]?[jt]s)$/],
  ["shell scripts", /\.(?:sh|ps1)$/],
  ["CI workflows", /^\.github\//],
  ["dependencies and patches", /(?:^|\/)package\.json$|^pnpm-|^patches\//],
  ["Android native code", /^apps\/mobile\/(?:modules|plugins)\/|^packages\/kotlin-shared\//],
  ["mobile screens", /^apps\/mobile\/src\/.*\.tsx$/],
  ["mobile logic", /^apps\/mobile\/src\//],
];

/** The kind of place [path] is, or null for one that holds no product or tool code. */
export const areaOf = (path: string): string | null => {
  const area = AREAS.find(([, pattern]) => pattern.test(path))?.[0];
  if (area !== undefined) return area === "" ? null : area;
  // Any other app or package is a kind of its own, so a new one shows up by itself.
  return /^((?:apps|packages)\/[^/]+)\/src\//.exec(path)?.[1] ?? null;
};

/** How many of the fixes changed each area. Each fix is the list of files it changed. */
export const escapedByArea = (fixes: readonly (readonly string[])[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const files of fixes)
    for (const area of new Set(files.map(areaOf)))
      if (area !== null) counts.set(area, (counts.get(area) ?? 0) + 1);
  return counts;
};

/** A workflow run and its jobs, with the names of GitHub's API. */
export type Run = {
  readonly id: number;
  readonly name: string;
  readonly head_sha: string;
  readonly event: string;
  readonly run_attempt: number;
  readonly conclusion: string | null;
  readonly run_started_at: string;
  readonly updated_at: string;
};
export type Job = {
  readonly id: number;
  readonly name: string;
  readonly run_attempt: number;
  readonly conclusion: string | null;
  readonly steps: readonly { readonly name: string; readonly conclusion: string | null }[];
};

/** The jobs that fail because another one did. */
const FOLLOWS = /^(?:PR checks|Checks|bundle-gate)$| \/ Release gate$/;

/** The groups of runs that may hold a false failure: one commit, failed and then passed. */
export const suspects = (runs: readonly Run[]): Run[][] =>
  [...Map.groupBy(runs, (run) => [run.name, run.head_sha, run.event].join("\0")).values()].flatMap(
    (same) => {
      const byTime = same.toSorted((a, b) => a.id - b.id);
      const last = byTime.findLastIndex(({ conclusion }) => conclusion === "success");
      const group = byTime
        .slice(0, last + 1)
        .filter(
          ({ conclusion, run_attempt: attempt }, index) =>
            conclusion === "failure" || attempt > 1 || index === last,
        );
      return group.length > 1 || (group[0]?.run_attempt ?? 1) > 1 ? [group] : [];
    },
  );

/** The jobs of one group that failed and later passed, each with the step that failed. */
export const falseFailures = (
  group: readonly { readonly run: Run; readonly jobs: readonly Job[] }[],
): { readonly job: Job; readonly name: string }[] => {
  const jobs = group.flatMap(({ run, jobs }, order) =>
    jobs.map((job) => ({ job, order: order * 1000 + job.run_attempt, workflow: run.name })),
  );
  const found = jobs
    .filter(
      ({ job, order }) =>
        job.conclusion === "failure" &&
        jobs.some(
          (later) =>
            later.order > order &&
            later.job.name === job.name &&
            later.job.conclusion === "success",
        ),
    )
    .map(({ job, workflow }) => {
      const step = job.steps.find(({ conclusion }) => conclusion === "failure")?.name;
      return { job, name: [workflow, job.name, step].filter(Boolean).join(" › ") };
    });
  const others = found.filter(({ job }) => !FOLLOWS.test(job.name));
  return others.length > 0 ? others : found;
};

/** The test files a job's log says failed. */
export const failedTests = (log: string): string[] => [
  ...new Set([...log.matchAll(/test at (\S+?\.test\.[cm]?[jt]sx?):\d+/g)].map(([, file]) => file!)),
];

/** The median minutes a passing CI run of a PR takes, or null without one. */
export const ciMinutes = (runs: readonly Run[]): number | null => {
  const minutes = runs
    .filter(
      (run) =>
        run.name === "CI" &&
        run.event === "pull_request" &&
        run.conclusion === "success" &&
        run.run_attempt === 1,
    )
    .map((run) => (Date.parse(run.updated_at) - Date.parse(run.run_started_at)) / 60_000)
    .toSorted((a, b) => a - b);
  const middle = minutes[Math.floor(minutes.length / 2)];
  return middle === undefined ? null : Math.round(middle * 10) / 10;
};
