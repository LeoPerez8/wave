// Turns Cloudflare's answers into the loop's report. No network here: measure.ts asks. The numbers
// are the ones the watch before this loop kept (~/.wave/usage-watch), under the same names.
import { cronName, WORKERS } from "./workers.ts";

const DAY = 86_400_000;
const GB = 1e9; // R2 bills decimal GB.
/** Under this many requests, a P99 is only the slowest one. */
const MIN_REQUESTS = 100;

/**
 * Where each number becomes a problem. An item's value is a percentage of it, so numbers in
 * different units share the target of 100. The hard limits are in definition.json.
 */
const ALARM = {
  storageGbMonth: 8,
  classA: 500_000,
  classB: 5_000_000,
  workerRequests: 50_000,
  p99Ms: 8,
  slowestMs: 10,
};

/** The answer to `usageQuery`. */
export type UsageRows = {
  readonly ops: readonly {
    readonly dimensions: { readonly bucketName: string; readonly actionType: string };
    readonly sum: { readonly requests: number };
  }[];
  readonly storage: readonly {
    readonly dimensions: { readonly date: string; readonly bucketName: string };
    readonly max: {
      readonly payloadSize: number;
      readonly metadataSize: number;
      readonly objectCount: number;
    };
  }[];
  readonly invocations: readonly {
    readonly dimensions: { readonly scriptName: string; readonly status: string };
    readonly sum: { readonly requests: number; readonly errors: number };
    readonly quantiles: {
      readonly cpuTimeP50: number;
      readonly cpuTimeP90: number;
      readonly cpuTimeP99: number;
    };
    readonly max: { readonly cpuTime: number };
  }[];
};

/** One Cron Trigger run, from the answer to `cronQuery`. */
export type CronRun = {
  readonly cpuTimeUs: number;
  readonly cron: string;
  readonly scriptName: string;
};

/** One entry of Cloudflare's list of a Worker's deployments. */
export type Deployment = {
  readonly created_on: string;
  readonly versions: readonly { readonly version_id: string }[];
};

/** What the hard limits don't need. */
export type Detail = {
  readonly cron: readonly CronRun[];
  readonly deployments: Readonly<Record<(typeof WORKERS)[number], readonly Deployment[]>>;
  /** The routes and jobs in the Workers' code (workers.ts). */
  readonly inCode: readonly string[];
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

/** R2 this month, and the Workers' invocations in the last 24 hours. */
export const usageQuery = (account: string, now: number): string => {
  const month = between(startOfMonth(now), now);
  return accountQuery(
    account,
    `ops: r2OperationsAdaptiveGroups(limit:1000, filter:{${month}}) { dimensions { bucketName actionType } sum { requests } }
     storage: r2StorageAdaptiveGroups(limit:1000, filter:{${month}}, orderBy:[date_ASC]) { dimensions { date bucketName } max { payloadSize metadataSize objectCount } }
     invocations: workersInvocationsAdaptive(limit:100, filter:{${between(now - DAY, now)}}) { dimensions { scriptName status } sum { requests errors } quantiles { cpuTimeP50 cpuTimeP90 cpuTimeP99 } max { cpuTime } }`,
  );
};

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

const storageUsage = (rows: UsageRows["storage"], daysInMonth: number) => {
  // R2 bills GB-month as the average over the month's days of each day's peak.
  const days = new Map<string, Map<string, number>>();
  const buckets: Record<string, { gb: number; objects: number }> = {};
  for (const { dimensions, max } of rows) {
    const { date: day, bucketName: bucket } = dimensions;
    const size = (max.payloadSize + max.metadataSize) / GB;
    const sizes = days.get(day) ?? new Map<string, number>();
    days.set(day, sizes.set(bucket, Math.max(size, sizes.get(bucket) ?? 0)));
    buckets[bucket] = { gb: round(size, 3), objects: max.objectCount };
  }
  const totals = [...days.values()].map((sizes) => sum([...sizes.values()]));
  const today = totals.at(-1) ?? 0;
  // The days so far as measured, the rest at today's size plus the last week's trend.
  const [weekAgo = 0, ...since] = totals.slice(-8);
  const trend = since.length === 0 ? 0 : (today - weekAgo) / since.length;
  const rest = Array.from({ length: daysInMonth - totals.length }, (_, day) =>
    Math.max(today + trend * (day + 1), 0),
  );
  return {
    days: totals.length,
    usage: {
      buckets_now: buckets,
      storage_gb_today: round(today, 3),
      storage_trend_gb_per_day: round(trend, 3),
      storage_gb_month_so_far: round(sum(totals) / daysInMonth, 3),
      storage_gb_month_projected: round((sum(totals) + sum(rest)) / daysInMonth, 3),
    },
  };
};

/** The month's operations by class, and at this pace by its end, [scale] times as many. */
const operationsUsage = (rows: UsageRows["ops"], scale: number) => {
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

const workersUsage = (rows: UsageRows["invocations"]): Record<string, WorkerUsage> => {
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
        : Object.entries(flatten(each as object, `${path}${key}.`)),
    ),
  );

/** The versions that answered since [from], and when the newest one was deployed. */
const deployed = (deployments: readonly Deployment[], from: number) => {
  const newestFirst = deployments
    .map(({ created_on, versions }) => ({ at: Date.parse(created_on), versions }))
    .sort((a, b) => b.at - a.at);
  const [newest] = newestFirst;
  if (newest === undefined) throw new Error("Cloudflare lists no deploy of a Worker");
  // The last deploy before the window still answered in it; the ones before that didn't.
  const older = newestFirst.findIndex(({ at }) => at <= from);
  const inWindow = older === -1 ? newestFirst : newestFirst.slice(0, older + 1);
  const versions = inWindow.flatMap((deploy) => deploy.versions.map(({ version_id: id }) => id));
  return { newest: newest.at, versions: [...new Set(versions)] };
};

/** The metric that says when a Worker's newest deploy came, in seconds since 1970. */
export const deployMetric = (worker: string): string => `newest_deploy_at.${worker}`;

/**
 * The loop's report. When [detail] couldn't be read the measurement failed, but [usage] still
 * shows a hard limit.
 */
export const backendReport = ({
  now,
  usage,
  detail,
}: {
  readonly now: number;
  readonly usage: UsageRows;
  readonly detail: Detail | { readonly failed: string };
}) => {
  const start = startOfMonth(now);
  const daysInMonth = (startOfMonth(now, 1) - start) / DAY;
  const { days, usage: storage } = storageUsage(usage.storage, daysInMonth);
  const operations = operationsUsage(
    usage.ops,
    daysInMonth / Math.max((now - start) / DAY, 1 / 24),
  );
  const workers = workersUsage(usage.invocations);
  const requests = sum(Object.values(workers).map((worker) => worker.requests_24h));
  // Cloudflare's analytics document `exceededResources`; `wrangler tail` says `exceededCpu`.
  const stopped = usage.invocations.filter(({ dimensions }) =>
    ["exceededCpu", "exceededResources"].includes(dimensions.status),
  );

  const metrics: Record<string, number> = {
    ...flatten({ r2: { ...storage, ...operations }, workers_24h: workers }),
    // Without a day of storage nothing is known of it, which isn't 0 GB.
    ...(days === 0 ? {} : { "R2 storage (GB-month)": storage.storage_gb_month_projected }),
    "R2 Class A (month)": operations.class_a_projected,
    "R2 Class B (month)": operations.class_b_projected,
    "Worker requests (24 h)": requests,
    "Worker CPU limit (requests stopped)": sum(stopped.map((row) => row.sum.requests)),
  };
  const unjudged: Record<string, string> = {};
  const success = WORKERS.map((name) => {
    const cpu = workers[name]?.cpu_ms_by_status["success"];
    const count = cpu?.requests ?? 0;
    if (cpu !== undefined && count >= MIN_REQUESTS) metrics[`${name} P99 (ms)`] = cpu.p99;
    else unjudged[`${name} P99 (ms)`] = `${count} requests, needs ${MIN_REQUESTS}`;
    return { name, cpu, count };
  });
  if ("failed" in detail) return { failed: detail.failed, metrics, unjudged };

  const measured = (name: string, value: number, alarm: number, samples: number) => ({
    name,
    value: (value / alarm) * 100,
    samples,
    measuredAt: new Date(now).toISOString(),
    conditions: [],
  });
  const unmeasured = (name: string) => ({ name, value: null });
  const runs = new Map<string, number[]>();
  for (const { scriptName, cron, cpuTimeUs } of detail.cron) {
    const name = cronName(scriptName, cron);
    runs.set(name, [...(runs.get(name) ?? []), cpuTimeUs]);
  }
  const items = [
    days === 0
      ? unmeasured("R2 storage")
      : measured("R2 storage", storage.storage_gb_month_projected, ALARM.storageGbMonth, days),
    // A whole total is one reading, whatever it counts.
    measured("R2 Class A", operations.class_a_projected, ALARM.classA, 1),
    measured("R2 Class B", operations.class_b_projected, ALARM.classB, 1),
    measured("Worker requests", requests, ALARM.workerRequests, 1),
    ...success.flatMap(({ name, cpu, count }) => [
      measured(`${name} P99`, cpu?.p99 ?? 0, ALARM.p99Ms, count),
      measured(`${name} slowest request`, cpu?.max ?? 0, ALARM.slowestMs, count),
    ]),
    ...[...runs].map(([name, cpu]) =>
      measured(name, ms(Math.max(...cpu)), ALARM.slowestMs, cpu.length),
    ),
    // Cloudflare's analytics know no route, so nothing measures one.
    ...detail.inCode.filter((name) => !runs.has(name)).map(unmeasured),
    // A Worker on the account that this loop doesn't know.
    ...Object.keys(workers)
      .filter((name) => !WORKERS.some((known) => known === name))
      .map(unmeasured),
  ];
  const byWorker = WORKERS.map((name) => {
    const { newest, versions } = deployed(detail.deployments[name], now - DAY);
    metrics[deployMetric(name)] = Math.floor(newest / 1000);
    return versions.map((id) => `${name}@${id.slice(0, 8)}`);
  });
  const mixed = byWorker.some((versions) => versions.length > 1);
  return {
    versions: mixed ? byWorker.flat() : [byWorker.flat().join(" with ")],
    items,
    metrics,
    unjudged,
  };
};
