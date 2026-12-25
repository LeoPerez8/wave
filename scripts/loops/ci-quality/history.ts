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
  ["mobile build plugins", /^apps\/mobile\/plugins\/.*\.ts$/],
  ["Android native code", /^apps\/mobile\/(?:modules|plugins)\/|^packages\/kotlin-shared\//],
  ["mobile screens", /^apps\/mobile\/src\/.*\.tsx$/],
  ["mobile logic", /^apps\/mobile\/(?:src|scripts)\//],
];

/** The places the loop can't put bugs in, and why. */
const OUT_OF_REACH: Readonly<Record<string, string>> = {
  "Android native code":
    "Kotlin's tests need a Gradle build for each bug, and bugs.ts reads only TypeScript",
  "shell scripts": "bugs.ts reads only TypeScript and JavaScript",
  "CI workflows": "No test runs a workflow, only GitHub does",
  "dependencies and patches":
    "A wrong version isn't a change to a line of code a bug could stand for",
};
const NO_TEST = " no Node test renders";
const NOT_IN_COPY = " whose tests can't run in a copy";

/** The kind of place [path] is, or null for one that holds no product or tool code. */
export const areaOf = (path: string): string | null => {
  const area = AREAS.find(([, pattern]) => pattern.test(path))?.[0];
  if (area !== undefined) return area === "" ? null : area;
  // Any other app or package is a kind of its own, so a new one shows up by itself.
  return /^((?:apps|packages)\/[^/]+)\/(?:src|scripts)\//.exec(path)?.[1] ?? null;
};

/** What a round knows of the files a bug could go in. */
export type Reach = {
  /** Whether a Node test reaches [path]. */
  readonly tested: (path: string) => boolean;
  /** Whether a test that reaches [path] can't run in a copy. */
  readonly blocked: (path: string) => boolean;
};

/**
 * The kind of place [path] is, with what can be measured kept apart from what can't. Only screens
 * are set apart for having no test: they are checked on a phone, while any other file could have one.
 */
export const placeOf = (path: string, { tested, blocked }: Reach): string | null => {
  const area = areaOf(path);
  if (area === null || area in OUT_OF_REACH) return area;
  if (blocked(path)) return area + NOT_IN_COPY;
  if (!path.endsWith(".tsx") || tested(path)) return area;
  return `${area}${area.endsWith("screens") ? "" : " screens"}${NO_TEST}`;
};

/** Why nothing in [place] can be measured, or null when it can. */
export const whyOutOfReach = (place: string): string | null => {
  if (place.endsWith(NO_TEST))
    return "No Node test renders these screens; they are checked on a phone or in the canvas";
  if (place.endsWith(NOT_IN_COPY))
    return "A test that reaches these files can't run in a copy: known.json says why";
  return OUT_OF_REACH[place] ?? null;
};

/** How many of the fixes changed each thing [of] says a file belongs to. */
export const escapedBy = (
  fixes: readonly (readonly string[])[],
  of: (path: string) => string | null,
): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const files of fixes)
    for (const one of new Set(files.map(of)))
      if (one !== null) counts.set(one, (counts.get(one) ?? 0) + 1);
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
