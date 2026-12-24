import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { decideRound } from "../decide.ts";
import { parseDefinition, parseReport, type Round } from "../format.ts";
import { backendReport, type Detail, type UsageRows } from "./report.ts";
import { sideBySide } from "./sideBySide.ts";
import { routesAndJobs, workerCode } from "./workers.ts";

const definition = parseDefinition(
  JSON.parse(readFileSync(new URL("./definition.json", import.meta.url), "utf8")),
);
// Naming apps/sync/ and apps/updates/ here makes CI run this file when either changes
// (scripts/ci/run-tests.ts), so the PR that adds a route also adds it to the inventory.
const code = workerCode((path) =>
  readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8"),
);
const inCode = routesAndJobs(code);

const DAY = 86_400_000;
/** Ten days into a month of 30, so a month's total projects to three times as much. */
const NOW = Date.parse("2026-04-11T00:00:00Z");

const invocation = (
  scriptName: string,
  { status = "success", requests = 200, p99 = 4, max = 6, errors = 0 } = {},
): UsageRows["invocations"][number] => ({
  dimensions: { scriptName, status },
  sum: { requests, errors },
  quantiles: { cpuTimeP50: 1000, cpuTimeP90: 2000, cpuTimeP99: p99 * 1000 },
  max: { cpuTime: max * 1000 },
});
const operation = (bucketName: string, actionType: string, requests: number) => ({
  dimensions: { bucketName, actionType },
  sum: { requests },
});
const stored = (day: number, bucketName: string, gb: number) => ({
  dimensions: { date: `2026-04-${String(day).padStart(2, "0")}`, bucketName },
  max: { payloadSize: gb * 1e9, metadataSize: 0, objectCount: 7 },
});
/** Ten days of the same size, which projects to that size. */
const steady = (gb: number) => Array.from({ length: 10 }, (_, i) => stored(i + 1, "invented", gb));

const quiet: UsageRows = {
  ops: [operation("invented", "PutObject", 100), operation("invented", "GetObject", 100)],
  storage: steady(1),
  invocations: [invocation("wave-sync"), invocation("wave-updates")],
};
const deploy = (daysAgo: number, id: string) => ({
  created_on: new Date(NOW - daysAgo * DAY).toISOString(),
  versions: [{ version_id: id }],
});
const detail: Detail = {
  cron: Array.from({ length: 24 }, () => ({
    scriptName: "wave-sync",
    cron: "0 * * * *",
    cpuTimeUs: 2000,
  })),
  deployments: {
    "wave-sync": [deploy(3, "sync-new-1"), deploy(9, "sync-old-1")],
    "wave-updates": [deploy(5, "updates-new")],
  },
  inCode,
};

const report = (usage: Partial<UsageRows> = {}, other: Partial<Detail> = {}, now = NOW) =>
  backendReport({ now, usage: { ...quiet, ...usage }, detail: { ...detail, ...other } });
const workers = (
  sync: Parameters<typeof invocation>[1],
  updates: Parameters<typeof invocation>[1] = {},
) => ({ invocations: [invocation("wave-sync", sync), invocation("wave-updates", updates)] });

const decide = (given: unknown, history: readonly Round[] = [], now = NOW): Round =>
  decideRound({
    definition,
    report: JSON.parse(JSON.stringify(given)) as unknown,
    history: { read: history, damaged: [] },
    attempts: { read: [], damaged: [] },
    merged: new Set(),
    stopped: false,
    now: new Date(now).toISOString(),
  });

test("the inventory is every route and scheduled job in the Workers' code", () => {
  const measuredWhole = /^R2 |^Worker requests$|^wave-(?:sync|updates) (?:P99|slowest request)$/;
  const listed = definition.inventory
    .map(({ name }) => name)
    .filter((name) => !measuredWhole.test(name));
  assert.deepEqual(listed.toSorted(), inCode.toSorted());
  for (const known of ["wave-sync GET /v1/pull", "wave-sync cron 0 * * * *", "wave-updates apk"])
    assert.ok(inCode.includes(known), known);
});

test("a new route or job is found in the code and sends the round to cover it", () => {
  const next = routesAndJobs({
    ...code,
    syncService: code.syncService.replace(
      '"GET /v1/pull":',
      '"GET /v1/new": pullChanges,\n    "GET /v1/pull":',
    ),
    updatesConfig: `${code.updatesConfig}\n[triggers]\ncrons = ["5 4 * * *"]\n`,
  });
  const added = next.filter((name) => !inCode.includes(name));
  assert.deepEqual(added, ["wave-sync GET /v1/new", "wave-updates cron 5 4 * * *"]);
  const { action, item } = decide(report({}, { inCode: next }), [
    decide(report({}, {}, NOW - DAY), [], NOW - DAY),
  ]);
  assert.deepEqual({ action, item }, { action: "cover", item: "wave-sync GET /v1/new" });
});

test("a route table that can't be read whole is refused, not shortened", () => {
  const spread = code.syncService.replace('"GET /v1/pull":', '...more,\n    "GET /v1/pull":');
  assert.throws(() => routesAndJobs({ ...code, syncService: spread }), /\.\.\.more/);
  assert.throws(() => routesAndJobs({ ...code, syncService: "" }), /table of routes/);
});

test("R2 is measured as billed: daily peaks over the month, and operations by class", () => {
  const { metrics } = report({
    storage: [
      ...steady(1).slice(0, 8),
      stored(9, "invented", 2),
      stored(9, "other", 1),
      stored(10, "invented", 2.5),
      stored(10, "invented", 2),
      stored(10, "other", 2),
    ],
    ops: [
      operation("invented", "PutObject", 10),
      operation("invented", "ListObjects", 5),
      operation("invented", "GetObject", 7),
      operation("invented", "HeadObject", 3),
      operation("invented", "DeleteObject", 100),
      operation("", "ListBuckets", 2),
    ],
  });
  // The month so far is 8 x 1 + 3 + 4.5 GB. It grew 3.5 GB over the last seven steps, 0.5 a day,
  // so the 20 days left add 5, 5.5 and so on up to 14.5: 195 GB in all.
  assert.equal(metrics["r2.storage_gb_today"], 4.5);
  assert.equal(metrics["r2.storage_trend_gb_per_day"], 0.5);
  assert.equal(metrics["r2.storage_gb_month_so_far"], 0.517);
  assert.equal(metrics["r2.storage_gb_month_projected"], 7.017);
  assert.equal(metrics["r2.buckets_now.invented.objects"], 7);
  assert.equal(metrics["r2.class_a_month_to_date"], 17);
  assert.equal(metrics["r2.class_a_projected"], 51);
  assert.equal(metrics["r2.class_b_month_to_date"], 10);
  assert.equal(metrics["r2.class_b_projected"], 30);
  assert.equal(metrics["r2.ops_by_bucket.invented.free"], 100);
  assert.equal(metrics["r2.ops_by_bucket.(account).A"], 2);
});

test("the Workers' numbers are by outcome, and the headline P99 is the commonest one's", () => {
  const { metrics } = report({
    invocations: [
      invocation("wave-sync", { status: "clientDisconnected", requests: 3, p99: 30, errors: 1 }),
      invocation("wave-sync", { requests: 500, p99: 5.678, max: 9 }),
      invocation("wave-updates"),
    ].toReversed(),
  });
  assert.equal(metrics["workers_24h.wave-sync.requests_24h"], 503);
  assert.equal(metrics["workers_24h.wave-sync.errors_24h"], 1);
  assert.equal(metrics["workers_24h.wave-sync.cpu_p99_ms_max"], 5.68);
  assert.equal(metrics["workers_24h.wave-sync.cpu_ms_by_status.clientDisconnected.p99"], 30);
  assert.equal(metrics["workers_24h.wave-sync.cpu_ms_by_status.success.max"], 9);
  assert.equal(metrics["wave-sync P99 (ms)"], 5.68);
  assert.equal(metrics["Worker requests (24 h)"], 703);
});

test("a quiet day has nothing to do, and says how little of the use its score stands for", () => {
  const round = decide(report());
  assert.equal(round.action, "nothing");
  assert.equal(round.measured, true);
  assert.ok(round.coverage > 0.2 && round.coverage < 0.3, String(round.coverage));
  const uncovered = round.uncovered.map(({ name }) => name);
  assert.ok(uncovered.includes("wave-sync GET /v1/pull"));
  assert.ok(!uncovered.includes("wave-sync cron 0 * * * *"));
});

/** Each hard limit's metric, with what reaches it exactly and what stays just under. */
const LIMITS: readonly (readonly [string, Partial<UsageRows>, Partial<UsageRows>])[] = [
  ["R2 storage (GB-month)", { storage: steady(10) }, { storage: steady(9.999) }],
  [
    "R2 Class A (month)",
    { ops: [operation("b", "PutObject", 333_334), operation("b", "CopyObject", 0)] },
    { ops: [operation("b", "PutObject", 333_333)] },
  ],
  [
    "R2 Class B (month)",
    { ops: [operation("b", "GetObject", 3_333_334)] },
    { ops: [operation("b", "GetObject", 3_333_333)] },
  ],
  [
    "Worker requests (24 h)",
    workers({ requests: 99_000 }, { requests: 1000 }),
    workers({ requests: 99_000 }, { requests: 999 }),
  ],
  [
    "Worker CPU limit (requests stopped)",
    {
      invocations: [
        ...quiet.invocations,
        invocation("wave-sync", { status: "exceededCpu", requests: 1 }),
      ],
    },
    {},
  ],
  ["wave-sync P99 (ms)", workers({ p99: 10 }), workers({ p99: 9.99 })],
  ["wave-updates P99 (ms)", workers({}, { p99: 10 }), workers({}, { p99: 9.99 })],
];

test("each hard limit of the billing rule is reached at the limit, not only past it", () => {
  assert.deepEqual(
    LIMITS.map(([metric]) => metric),
    definition.hardLimits.map(({ metric }) => metric),
  );
  for (const [metric, at, under] of LIMITS) {
    const round = decide(report(at));
    assert.equal(round.action, "fix-now", metric);
    assert.equal(round.limitsReached.length, 1, metric);
    assert.ok(round.limitsReached[0]?.startsWith(`${metric} is `), metric);
    assert.match(round.emergency ?? "", /removed first, immediately/);
    assert.deepEqual(decide(report(under)).limitsReached, [], metric);
  }
});

test("the name Cloudflare's analytics document for a stopped request is a hard limit too", () => {
  const stopped = invocation("wave-updates", { status: "exceededResources", requests: 2 });
  const { limitsReached } = decide(report({ invocations: [...quiet.invocations, stopped] }));
  assert.match(limitsReached.join(), /requests stopped\) is 2/);
});

test("a P99 of under 100 requests is no limit, no problem and no failed measurement", () => {
  const thin = decide(report(workers({}, { requests: 99, p99: 40, max: 40 })));
  assert.equal(thin.action, "nothing");
  assert.equal(thin.measured, true);
  assert.deepEqual(thin.problems, []);
  assert.match(
    thin.uncovered.find(({ name }) => name === "wave-updates P99")?.why ?? "",
    /99 samples, needs 100/,
  );
  assert.equal(decide(report(workers({}, { requests: 100, p99: 40 }))).action, "fix-now");
  assert.equal(decide(report({ invocations: [invocation("wave-sync")] })).measured, true);
});

test("each alarm acts on its first day, past the same number as the old watch's", () => {
  const cases: readonly (readonly [string, Partial<UsageRows>, Partial<UsageRows>])[] = [
    ["R2 storage", { storage: steady(8.01) }, { storage: steady(8) }],
    [
      "R2 Class A",
      { ops: [operation("b", "PutObject", 166_667)] },
      { ops: [operation("b", "PutObject", 166_666)] },
    ],
    [
      "R2 Class B",
      { ops: [operation("b", "GetObject", 1_666_667)] },
      { ops: [operation("b", "GetObject", 1_666_666)] },
    ],
    [
      "Worker requests",
      workers({ requests: 49_001 }, { requests: 1000 }),
      workers({ requests: 49_000 }, { requests: 1000 }),
    ],
    ["wave-sync P99", workers({ p99: 8.01 }), workers({ p99: 8 })],
    ["wave-updates P99", workers({}, { p99: 8.01 }), workers({}, { p99: 8 })],
  ];
  for (const [name, past, at] of cases) {
    const { action, item } = decide(report(past));
    assert.deepEqual({ action, item }, { action: "improve", item: name });
    assert.equal(decide(report(at)).action, "nothing", name);
  }
});

/** [maxima], the slowest wave-sync request of each night up to today's, as rounds. */
const nights = (maxima: readonly number[]): Round => {
  const rounds: Round[] = [];
  for (const [index, max] of maxima.entries()) {
    const now = NOW + index * DAY;
    // The invented month goes on, one more day of storage each night.
    rounds.push(decide(report(workers({ max }), {}, now), rounds, now));
  }
  return rounds.at(-1)!;
};

test("a slowest request over 10 ms leads to work on the third night in a row, not before", () => {
  assert.equal(nights([500]).action, "nothing");
  assert.equal(nights([13, 19.8]).action, "nothing");
  const { action, item, reason } = nights([13, 12.7, 19.8]);
  assert.deepEqual({ action, item }, { action: "improve", item: "wave-sync slowest request" });
  assert.match(reason, /3 rounds in a row/);
  assert.equal(nights([13, 10, 19.8]).action, "nothing");
});

test("a deploy inside the last 24 hours mixes versions, and a hard limit still shows", () => {
  const recent: Partial<Detail> = {
    deployments: {
      ...detail.deployments,
      // Cloudflare's order isn't relied on.
      "wave-sync": [deploy(9, "sync-old-1"), deploy(0.5, "sync-new-1"), deploy(20, "sync-gone")],
    },
  };
  const mixed = decide(report(workers({ p99: 9 }), recent));
  assert.equal(mixed.action, "nothing");
  assert.equal(mixed.measured, false);
  assert.match(
    mixed.reason,
    /mixes versions wave-sync@sync-new, wave-sync@sync-old, wave-updates@/,
  );
  assert.equal(mixed.metrics["newest_deploy_at.wave-sync"], (NOW - DAY / 2) / 1000);
  assert.equal(decide(report(workers({ p99: 10 }), recent)).action, "fix-now");
});

test("a window is clean once 24 hours have passed since the newest deploy", () => {
  const versions = (daysAgo: number) =>
    report(
      {},
      {
        deployments: {
          ...detail.deployments,
          "wave-sync": [deploy(daysAgo, "sync-new-1"), deploy(9, "sync-old-1")],
        },
      },
    ).versions;
  assert.deepEqual(versions(1), ["wave-sync@sync-new with wave-updates@updates-"]);
  assert.equal(versions(0.999)?.length, 3);
});

test("deploys that can't be read fail the measurement without hiding a hard limit", () => {
  const without = (usage: Partial<UsageRows>) =>
    decide(
      backendReport({
        now: NOW,
        usage: { ...quiet, ...usage },
        detail: { failed: "Cloudflare couldn't be read: 503" },
      }),
    );
  assert.match(without({}).reason, /503/);
  assert.equal(without({ storage: steady(11) }).action, "fix-now");
});

test("no day of storage is a failed measurement, not 0 GB", () => {
  const { action, reason } = decide(report({ storage: [] }));
  assert.equal(action, "nothing");
  assert.match(reason, /R2 storage/);
});

test("a Worker the loop doesn't know is uncovered", () => {
  const given = report({ invocations: [...quiet.invocations, invocation("invented-worker")] });
  assert.ok(parseReport(JSON.parse(JSON.stringify(given))).items.length > 0);
  assert.equal(decide(given).item, "invented-worker");
});

/** A line of the old watch's history, as its script wrote it, with invented numbers. */
const oldLine = ({ at = NOW, gb = 1, p99 = 4, requests = 200, statuses = {} } = {}) =>
  JSON.stringify({
    at: new Date(at).toISOString(),
    r2: { storage_gb_month_projected: gb, class_a_projected: 300, class_b_projected: 300 },
    workers_24h: {
      "wave-sync": {
        requests_24h: requests,
        statuses: { success: requests, ...statuses },
        cpu_ms_by_status: { success: { requests, p99 } },
      },
    },
  });
const compared = (old: string, round: Round) => sideBySide(definition, old, JSON.stringify(round));

test("both versions' conclusions stand side by side for a day, and agree on the same data", () => {
  const cases: readonly (readonly [Parameters<typeof oldLine>[0], Partial<UsageRows>, object])[] = [
    [{}, {}, {}],
    [{ gb: 8.5 }, { storage: steady(8.5) }, { "R2 storage": "alarm" }],
    [{ gb: 10 }, { storage: steady(10) }, { "R2 storage": "limit" }],
    [{ p99: 8.5 }, workers({ p99: 8.5 }), { "wave-sync P99": "alarm" }],
    [{ p99: 10 }, workers({ p99: 10 }), { "wave-sync P99": "limit" }],
    [{ p99: 40, requests: 99 }, workers({ p99: 40, requests: 99 }), {}],
    [
      { statuses: { exceededCpu: 1 } },
      { invocations: [...quiet.invocations, invocation("wave-sync", { status: "exceededCpu" })] },
      { "Worker CPU limit": "limit" },
    ],
  ];
  for (const [old, usage, breaches] of cases) {
    const [day] = compared(oldLine(old), decide(report(usage)));
    assert.deepEqual(day?.old.breaches, breaches);
    assert.deepEqual(day?.new.breaches, breaches);
    assert.equal(day?.same, true);
  }
});

test("a difference shows, and the rule for repeats isn't one", () => {
  assert.equal(compared(oldLine({ gb: 8.5 }), decide(report()))[0]?.same, false);
  const now = NOW + 2 * DAY;
  const [day] = compared(oldLine({ at: now }), nights([13, 13, 13]));
  assert.equal(day?.same, true);
  assert.equal(day?.repeatRule, true);
});

test("the old watch's P99 alarm waits for a clean window, as its prompt says", () => {
  const recent = [deploy(0.5, "sync-new-1"), deploy(9, "sync-old-1")];
  const round = decide(
    report(workers({ p99: 9 }), {
      deployments: { ...detail.deployments, "wave-sync": recent },
    }),
  );
  const [day] = compared(oldLine({ p99: 9 }), round);
  assert.deepEqual(day?.old.breaches, {});
  assert.equal(day?.same, true);
});

test("a day is compared only when both versions measured it", () => {
  const failed = decide({ failed: "The source was down" });
  assert.deepEqual(compared(oldLine(), failed), []);
  assert.deepEqual(compared(oldLine({ at: NOW - DAY }), decide(report())), []);
});
