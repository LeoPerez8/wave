// Turns Cloudflare's answers into the loop's report. No network here: measure.ts asks. The numbers
// are the ones the watch before this loop kept (~/.wave/usage-watch), under the same names.
import type { Definition } from "../format.ts";
import { cronName, WORKERS } from "./workers.ts";

const DAY = 86_400_000;
const GB = 1e9; // R2 bills decimal GB.
/** Under this many requests, a P99 is only the slowest one. */
const MIN_REQUESTS = 100;
/** How long into a month Cloudflare may still show no R2 operation. */
const NO_OPERATIONS_YET = DAY / 4;
/** How far before the month to look for the last size of a bucket with no row in it yet. */
const EARLIER_SIZES = 7 * DAY;
/** How long a bucket may go without a row before it counts as deleted. */
const LATE_SIZES = 3 * DAY;

/** Where a Worker's CPU becomes a problem, below its alarm in definition.json. */
const CPU_LINE = { p99Ms: 6, slowestMs: 10 };

/**
 * What was read. Null is what couldn't be: it isn't an empty answer, and only what needs it goes
 * without.
 */
export type Answers = {
  readonly ops:
    | readonly {
        readonly dimensions: { readonly bucketName: string; readonly actionType: string };
        readonly sum: { readonly requests: number };
      }[]
    | null;
  readonly storage:
    | readonly {
        readonly dimensions: { readonly date: string; readonly bucketName: string };
        readonly max: {
          readonly payloadSize: number;
          readonly metadataSize: number;
          readonly objectCount: number;
        };
      }[]
    | null;
  readonly invocations:
    | readonly {
        readonly dimensions: { readonly scriptName: string; readonly status: string };
        readonly sum: { readonly requests: number; readonly errors: number };
        readonly quantiles: {
          readonly cpuTimeP50: number;
          readonly cpuTimeP90: number;
          readonly cpuTimeP99: number;
        };
        readonly max: { readonly cpuTime: number };
      }[]
    | null;
  readonly cron: readonly CronRun[] | null;
  readonly deployments: Readonly<Record<(typeof WORKERS)[number], readonly Deployment[] | null>>;
  /** The routes and jobs in the Workers' code (workers.ts). */
  readonly inCode: readonly string[] | null;
  /** What each null couldn't be read for. */
  readonly failures: readonly string[];
};
type Rows<K extends "ops" | "storage" | "invocations"> = NonNullable<Answers[K]>;

/** One Cron Trigger run, from the answer to `cronQuery`. */
type CronRun = {
  readonly cpuTimeUs: number;
  readonly cron: string;
  readonly scriptName: string;
};

/** One entry of Cloudflare's list of a Worker's deployments. */
type Deployment = {
  readonly created_on: string;
  readonly versions: readonly { readonly version_id: string }[];
};

const isoSeconds = (at: number): string => new Date(at).toISOString().replace(/\.\d{3}Z$/, "Z");

const between = (from: number, to: number): string =>
  `datetime_geq:"${isoSeconds(from)}", datetime_leq:"${isoSeconds(to)}"`;

const startOfMonth = (now: number, months = 0): number => {
  const date = new Date(now);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months);
};

const accountQuery = (account: string, body: string): string =>
  `{ viewer { accounts(filter:{accountTag:"${account}"}) { ${body} } } }`;

/** R2's operations this month. */
export const opsQuery = (account: string, now: number): string =>
  accountQuery(
    account,
    `ops: r2OperationsAdaptiveGroups(limit:1000, filter:{${between(startOfMonth(now), now)}}) { dimensions { bucketName actionType } sum { requests } }`,
  );

/** R2's size on each day of this month, and of the week before it. */
export const storageQuery = (account: string, now: number): string =>
  accountQuery(
    account,
    `storage: r2StorageAdaptiveGroups(limit:1000, filter:{${between(startOfMonth(now) - EARLIER_SIZES, now)}}, orderBy:[date_ASC]) { dimensions { date bucketName } max { payloadSize metadataSize objectCount } }`,
  );

/** The Workers' invocations in the last 24 hours. */
export const invocationsQuery = (account: string, now: number): string =>
  accountQuery(
    account,
    `invocations: workersInvocationsAdaptive(limit:100, filter:{${between(now - DAY, now)}}) { dimensions { scriptName status } sum { requests errors } quantiles { cpuTimeP50 cpuTimeP90 cpuTimeP99 } max { cpuTime } }`,
  );

/** Each Cron Trigger run in the last 24 hours. */
export const cronQuery = (account: string, now: number): string =>
  accountQuery(
    account,
    `cron: workersInvocationsScheduled(limit:1000, filter:{${between(now - DAY, now)}}) { cpuTimeUs cron scriptName }`,
  );

const round = (value: number, digits: number): number => Number(value.toFixed(digits));
const sum = (values: readonly number[]): number => values.reduce((total, each) => total + each, 0);
const ms = (microseconds: number): number => round(microseconds / 1000, 2);

/** What an R2 operation is billed as. */
const operationClass = (action: string): "A" | "B" | "free" => {
  const name = action.toLowerCase();
  if (name.startsWith("delete") || name === "abortmultipartupload") return "free";
  return name.startsWith("get") || name.startsWith("head") ? "B" : "A";
};

const storageUsage = (rows: Rows<"storage">, start: number, daysInMonth: number) => {
  const days = new Map<string, Map<string, { gb: number; objects: number }>>();
  for (const { dimensions, max } of rows) {
    const { date: day, bucketName: bucket } = dimensions;
    const sizes = days.get(day) ?? new Map<string, { gb: number; objects: number }>();
    const gb = Math.max((max.payloadSize + max.metadataSize) / GB, sizes.get(bucket)?.gb ?? 0);
    days.set(day, sizes.set(bucket, { gb, objects: max.objectCount }));
  }
  // R2 bills GB-month as the average over the month's days of each day's peak. A bucket with no row
  // for a day keeps its last size: Cloudflare adds a day's rows one bucket at a time.
  const buckets = new Map<string, { gb: number; objects: number; day: string }>();
  const totals: number[] = [];
  const inOrder = [...days].sort(([a], [b]) => a.localeCompare(b));
  for (const [day, sizes] of inOrder) {
    for (const [bucket, size] of sizes) buckets.set(bucket, { ...size, day });
    // Days without a row are no lag but a deleted bucket, whose size stops counting.
    for (const [bucket, size] of buckets)
      if (Date.parse(day) - Date.parse(size.day) > LATE_SIZES) buckets.delete(bucket);
    if (Date.parse(day) >= start) totals.push(sum([...buckets.values()].map(({ gb }) => gb)));
  }
  const today = sum([...buckets.values()].map(({ gb }) => gb));
  // The days so far as measured, the rest at today's size plus the last week's trend.
  const [weekAgo = 0, ...since] = totals.slice(-8);
  const trend = since.length === 0 ? 0 : (today - weekAgo) / since.length;
  const rest = Array.from({ length: daysInMonth - totals.length }, (_, day) =>
    Math.max(today + trend * (day + 1), 0),
  );
  const newest = inOrder.at(-1)?.[0] ?? "";
  return {
    days: days.size,
    newest,
    notes: [
      `R2 holds ${round(today, 3)} GB, as of ${newest}`,
      ...[...buckets].flatMap(([bucket, { gb, day }]) =>
        day === newest
          ? []
          : [
              `${bucket} has no row after ${day}, so its ${round(gb, 3)} GB of that day still count`,
            ],
      ),
    ],
    usage: {
      buckets_now: Object.fromEntries(
        [...buckets].map(([bucket, { gb, objects }]) => [bucket, { gb: round(gb, 3), objects }]),
      ),
      storage_gb_today: round(today, 3),
      storage_trend_gb_per_day: round(trend, 3),
      storage_gb_month_so_far: round(sum(totals) / daysInMonth, 3),
      storage_gb_month_projected: round((sum(totals) + sum(rest)) / daysInMonth, 3),
    },
  };
};

/** The month's operations by class, and at this pace by its end, [scale] times as many. */
const operationsUsage = (rows: Rows<"ops">, scale: number) => {
  const byBucket: Record<string, { A: number; B: number; free: number }> = {};
  for (const { dimensions, sum: of } of rows) {
    const bucket = (byBucket[dimensions.bucketName || "(account)"] ??= { A: 0, B: 0, free: 0 });
    bucket[operationClass(dimensions.actionType)] += of.requests;
  }
  const classA = sum(Object.values(byBucket).map(({ A }) => A));
  const classB = sum(Object.values(byBucket).map(({ B }) => B));
  return {
    class_a_month_to_date: classA,
    class_a_projected: Math.round(classA * scale),
    class_b_month_to_date: classB,
    class_b_projected: Math.round(classB * scale),
    ops_by_bucket: byBucket,
  };
};

type WorkerUsage = {
  requests_24h: number;
  errors_24h: number;
  /** The P99 of the outcome with the most requests. */
  cpu_p99_ms_max: number;
  readonly cpu_ms_by_status: Record<
    string,
    { requests: number; p50: number; p90: number; p99: number; max: number }
  >;
};

const workersUsage = (rows: Rows<"invocations">): Record<string, WorkerUsage> => {
  const workers: Record<string, WorkerUsage> = {};
  // The outcome with the most requests comes last, so its P99 is the one that stays.
  for (const row of rows.toSorted((a, b) => a.sum.requests - b.sum.requests)) {
    const { dimensions, sum: of, quantiles, max } = row;
    const worker = (workers[dimensions.scriptName] ??= {
      requests_24h: 0,
      errors_24h: 0,
      cpu_p99_ms_max: 0,
      cpu_ms_by_status: {},
    });
    const p99 = ms(quantiles.cpuTimeP99);
    worker.requests_24h += of.requests;
    worker.errors_24h += of.errors;
    worker.cpu_p99_ms_max = p99;
    worker.cpu_ms_by_status[dimensions.status] = {
      requests: of.requests,
      p50: ms(quantiles.cpuTimeP50),
      p90: ms(quantiles.cpuTimeP90),
      p99,
      max: ms(max.cpuTime),
    };
  }
  return workers;
};

/** Every number in [value] by its path, as in `workers_24h.wave-sync.requests_24h`. */
const flatten = (value: object, path = ""): Record<string, number> =>
  Object.fromEntries(
    Object.entries(value).flatMap(([key, each]) =>
      typeof each === "number"
        ? [[path + key, each]]
        : Object.entries(flatten((each ?? {}) as object, `${path}${key}.`)),
    ),
  );

/** The versions that answered since [from], and when the newest one was deployed. */
const deployed = (deployments: readonly Deployment[] | null, from: number) => {
  const newestFirst = (deployments ?? [])
    .map(({ created_on, versions }) => ({ at: Date.parse(created_on), versions }))
    .sort((a, b) => b.at - a.at);
  // The last deploy before the window still answered in it; the ones before that didn't.
  const older = newestFirst.findIndex(({ at }) => at <= from);
  const inWindow = older === -1 ? newestFirst : newestFirst.slice(0, older + 1);
  const ids = inWindow.flatMap(({ versions }) => versions.map(({ version_id: id }) => id));
  const versions = [...new Set(ids)].map((id) => id.slice(0, 8));
  return {
    newest: newestFirst[0]?.at ?? null,
    versions,
    /** Why the window isn't one version's, or null when it is. */
    unclean:
      versions.length === 0
        ? "the Worker's deploys couldn't be read"
        : versions.length > 1
          ? `the window mixes versions ${versions.join(", ")}`
          : null,
  };
};

/** The metric that says when a Worker's newest deploy came, in seconds since 1970. */
export const deployMetric = (worker: string): string => `newest_deploy_at.${worker}`;

/** The loop's report. What couldn't be read is left out, never taken for 0. */
export const backendReport = ({
  now,
  alarms,
  answers,
}: {
  readonly now: number;
  /** The definition's, whose numbers are the line for the items they judge. */
  readonly alarms: Definition["alarms"];
  readonly answers: Answers;
}) => {
  const start = startOfMonth(now);
  const daysInMonth = (startOfMonth(now, 1) - start) / DAY;
  const storage =
    (answers.storage ?? []).length === 0
      ? null
      : storageUsage(answers.storage ?? [], start, daysInMonth);
  const noOps =
    answers.ops === null || (answers.ops.length === 0 && now - start > NO_OPERATIONS_YET);
  const operations = noOps
    ? null
    : operationsUsage(answers.ops ?? [], daysInMonth / Math.max((now - start) / DAY, 1 / 24));
  const invocations = answers.invocations ?? [];
  const workers = workersUsage(invocations);
  const requests = sum(Object.values(workers).map((worker) => worker.requests_24h));
  // Cloudflare's analytics document `exceededResources`; `wrangler tail` says `exceededCpu`.
  const stopped = invocations.filter(({ dimensions }) =>
    ["exceededCpu", "exceededResources"].includes(dimensions.status),
  );

  const metrics: Record<string, number> = flatten({
    r2: { ...storage?.usage, ...operations },
    workers_24h: workers,
  });
  const unjudged: Record<string, string> = {};
  const items: object[] = [];
  const unmeasured = (name: string) => items.push({ name, value: null });
  /** [value] as a percentage of [line], so numbers in different units share the target of 100. */
  const measured = (
    name: string,
    value: number,
    line: number,
    samples: number,
    { measuredAt = new Date(now).toISOString(), unreliable = null as string | null } = {},
  ) =>
    items.push({
      name,
      value: (value / line) * 100,
      samples,
      measuredAt,
      conditions: [],
      unreliable,
    });
  /** A whole total, whose item is named like its alarm's metric without the unit. */
  const total = (metric: string, value: number | undefined, samples = 1, measuredAt?: string) => {
    const name = metric.replace(/ \(.*\)$/, "");
    if (value === undefined) return unmeasured(name);
    metrics[metric] = value;
    const alarm = alarms.find((each) => each.metric === metric);
    if (alarm === undefined) throw new Error(`The definition has no alarm for ${metric}`);
    return measured(name, value, alarm.above, samples, { measuredAt });
  };
  total(
    "R2 storage (GB-month)",
    storage?.usage.storage_gb_month_projected,
    storage?.days,
    storage?.newest,
  );
  total("R2 Class A (month)", operations?.class_a_projected);
  total("R2 Class B (month)", operations?.class_b_projected);
  // With one Worker missing this is still at least what was used, and its P99 below is unread.
  total("Worker requests (24 h)", invocations.length === 0 ? undefined : requests);
  if (invocations.length > 0)
    metrics["Worker CPU limit (requests stopped)"] = sum(stopped.map((row) => row.sum.requests));

  const windows = WORKERS.map((name) => ({
    name,
    ...deployed(answers.deployments[name], now - DAY),
  }));
  for (const { name, newest, versions, unclean } of windows) {
    if (newest !== null) metrics[deployMetric(name)] = Math.floor(newest / 1000);
    if (workers[name] === undefined) {
      unmeasured(`${name} P99`);
      unmeasured(`${name} slowest request`);
      continue;
    }
    const cpu = workers[name].cpu_ms_by_status["success"];
    const { requests: count, p99, max } = cpu ?? { requests: 0, p99: 0, max: 0 };
    const thin = count < MIN_REQUESTS ? `${count} requests, needs ${MIN_REQUESTS}` : null;
    const metric = `${name} P99 (ms)`;
    if (thin === null) metrics[metric] = p99;
    // With the deploys unread nobody knows if the window is clean, and an alarm may not wait on that.
    const waits = thin ?? (versions.length > 1 ? unclean : null);
    if (waits !== null) unjudged[metric] = waits;
    measured(`${name} P99`, p99, CPU_LINE.p99Ms, count, { unreliable: unclean });
    // One slow request is one, however few there were. A fast day needs enough of them.
    measured(`${name} slowest request`, max, CPU_LINE.slowestMs, count, {
      unreliable: unclean ?? (max > CPU_LINE.slowestMs ? null : thin),
    });
  }
  const runs = new Map<string, { worker: string; cpu: number[] }>();
  for (const { scriptName: worker, cron, cpuTimeUs } of answers.cron ?? []) {
    const name = cronName(worker, cron);
    runs.set(name, { worker, cpu: [...(runs.get(name)?.cpu ?? []), cpuTimeUs] });
  }
  for (const [name, { worker, cpu }] of runs)
    measured(name, ms(Math.max(...cpu)), CPU_LINE.slowestMs, cpu.length, {
      unreliable: windows.find((window) => window.name === worker)?.unclean ?? null,
    });
  // Cloudflare's analytics know no route, so nothing measures one.
  for (const name of answers.inCode ?? []) if (!runs.has(name)) unmeasured(name);
  // A Worker on the account that this loop doesn't know.
  for (const name of Object.keys(workers))
    if (!WORKERS.some((known) => known === name)) unmeasured(name);

  // A Worker with a mixed window has no reliable item, so the rest can still be compared.
  const clean = windows.filter(({ unclean }) => unclean === null);
  const named = (clean.length > 0 ? clean : windows).flatMap(({ name, versions }) =>
    versions.map((id) => `${name}@${id}`),
  );
  const incomplete =
    [answers.ops, answers.storage, answers.invocations, answers.inCode].includes(null) ||
    named.length === 0;
  return {
    failed: incomplete ? `Couldn't be read: ${answers.failures.join("; ")}` : null,
    versions: clean.length > 0 ? [named.join(" with ")] : named,
    items,
    metrics,
    unjudged,
    notes: [
      ...answers.failures.map((failure) => `Couldn't be read: ${failure}`),
      ...(storage?.notes ?? []),
      ...invocations
        .filter(({ dimensions }) => !["success", "clientDisconnected"].includes(dimensions.status))
        .map(
          ({ dimensions, sum: of }) =>
            `${dimensions.scriptName}: ${of.requests} requests ended as ${dimensions.status}`,
        ),
    ],
  };
};
