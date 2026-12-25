import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { decideRound } from "../decide.ts";
import { parseDefinition, parseReport, type Round } from "../format.ts";
import { backendReport, storageQuery, type Answers } from "./report.ts";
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

type Invocations = NonNullable<Answers["invocations"]>;
const invocation = (
  scriptName: string,
  { status = "success", requests = 200, p99 = 4, max = 6, errors = 0 } = {},
): Invocations[number] => ({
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

const deploy = (daysAgo: number, id: string) => ({
  created_on: new Date(NOW - daysAgo * DAY).toISOString(),
  versions: [{ version_id: id }],
});
const quiet = {
  ops: [operation("invented", "PutObject", 100), operation("invented", "GetObject", 100)],
  storage: steady(1),
  invocations: [invocation("wave-sync"), invocation("wave-updates")],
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
  failures: [],
} satisfies Answers;

const report = (answers: Partial<Answers> = {}, now = NOW) =>
  backendReport({ now, alarms: definition.alarms, answers: { ...quiet, ...answers } });
/** What a deploy of [worker] half a day ago changes. */
const deployed = (worker: "wave-sync" | "wave-updates", daysAgo = 0.5): Partial<Answers> => ({
  deployments: {
    ...quiet.deployments,
    // Cloudflare's order isn't relied on.
    [worker]: [deploy(9, "old-1"), deploy(daysAgo, "new-1"), deploy(20, "gone")],
  },
});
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
  const { action, item } = decide(report({ inCode: next }), [
    decide(report({}, NOW - DAY), [], NOW - DAY),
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
const LIMITS: readonly (readonly [string, Partial<Answers>, Partial<Answers>])[] = [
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
    assert.match(round.emergency ?? "", /cleaned up and removed immediately/);
    assert.match(round.acceptance ?? "", /removed first, immediately/);
    assert.deepEqual(round.alarmsReached, [], metric);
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
  assert.ok(!thin.problems.some(({ name }) => name === "wave-updates P99"));
  assert.match(
    thin.uncovered.find(({ name }) => name === "wave-updates P99")?.why ?? "",
    /99 samples, needs 100/,
  );
  assert.equal(decide(report(workers({}, { requests: 100, p99: 40 }))).action, "fix-now");
  assert.deepEqual(thin.alarmsReached, []);
  assert.match(thin.unjudged["wave-updates P99 (ms)"] ?? "", /99 requests/);
});

test("each alarm acts on its first day, with the bar for its ticket, past the same number as the old watch's", () => {
  const cases: readonly (readonly [string, Partial<Answers>, Partial<Answers>])[] = [
    ["R2 storage (GB-month)", { storage: steady(8.01) }, { storage: steady(8) }],
    [
      "R2 Class A (month)",
      { ops: [operation("b", "PutObject", 166_667)] },
      { ops: [operation("b", "PutObject", 166_666)] },
    ],
    [
      "R2 Class B (month)",
      { ops: [operation("b", "GetObject", 1_666_667)] },
      { ops: [operation("b", "GetObject", 1_666_666)] },
    ],
    [
      "Worker requests (24 h)",
      workers({ requests: 49_001 }, { requests: 1000 }),
      workers({ requests: 49_000 }, { requests: 1000 }),
    ],
    ["wave-sync P99 (ms)", workers({ p99: 8.01 }), workers({ p99: 8 })],
    ["wave-updates P99 (ms)", workers({}, { p99: 8.01 }), workers({}, { p99: 8 })],
  ];
  assert.deepEqual(
    cases.map(([metric]) => metric),
    definition.alarms.map(({ metric }) => metric),
  );
  for (const [metric, past, at] of cases) {
    const round = decide(report(past));
    assert.equal(round.action, "alarm", metric);
    assert.equal(round.alarmsReached.length, 1, metric);
    assert.ok(round.alarmsReached[0]?.startsWith(`${metric} is `), metric);
    assert.match(round.acceptance ?? "", /unreachable by construction/);
    assert.deepEqual(decide(report(at)).alarmsReached, [], metric);
  }
});

test("the round observes until #2783", () => {
  assert.equal(decide(report()).observing, true);
});

/** The last of a row of nights, each with its own wave-sync and wave-updates answers. */
const nights = (each: readonly Partial<Answers>[]): Round => {
  const rounds: Round[] = [];
  for (const [index, answers] of each.entries()) {
    const now = NOW + index * DAY;
    // The invented month goes on, one more day of storage each night.
    const storage = [
      ...steady(1),
      ...Array.from({ length: index }, (_, i) => stored(11 + i, "invented", 1)),
    ];
    rounds.push(decide(report({ storage, ...answers }, now), rounds, now));
  }
  return rounds.at(-1)!;
};
const slowest = (maxima: readonly number[]) => nights(maxima.map((max) => workers({ max })));

test("a clean P99 over 6 ms is acted on the first day in wave-sync, the second in wave-updates", () => {
  const sync = decide(report(workers({ p99: 6.01 })));
  assert.deepEqual([sync.action, sync.item], ["improve", "wave-sync P99"]);
  assert.equal(decide(report(workers({ p99: 6 }))).action, "nothing");
  const updates = workers({}, { p99: 6.01 });
  assert.equal(nights([updates]).action, "nothing");
  assert.equal(nights([updates, updates]).item, "wave-updates P99");
  assert.equal(nights([updates, {}, updates]).action, "nothing");
  // A day too quiet to judge isn't a good one.
  const thin = workers({}, { requests: 99, p99: 3 });
  assert.equal(nights([updates, thin, updates]).item, "wave-updates P99");
});

test("a slowest request over 10 ms leads to work on the third night in a row, not before", () => {
  assert.equal(slowest([500]).action, "nothing");
  assert.equal(slowest([13, 19.8]).action, "nothing");
  const { action, item, reason } = slowest([13, 12.7, 19.8]);
  assert.deepEqual({ action, item }, { action: "improve", item: "wave-sync slowest request" });
  assert.match(reason, /3 rounds in a row/);
  assert.equal(slowest([13, 10, 19.8]).action, "nothing");
});

test("a slowest request over 10 ms counts however few requests the day had", () => {
  const slow = workers({}, { max: 13 });
  const quietDay = (max: number) => workers({}, { requests: 94, p99: max, max });
  assert.equal(nights([slow, quietDay(12), slow]).item, "wave-updates slowest request");
  assert.equal(nights([quietDay(12), quietDay(12), quietDay(12)]).action, "improve");
  assert.equal(nights([slow, quietDay(5), slow, slow]).item, "wave-updates slowest request");
  assert.equal(nights([slow, quietDay(5), slow]).action, "nothing");
});

test("a deploy of one Worker holds back its own P99 alarm and nothing else", () => {
  const both = workers({ p99: 9 }, { p99: 9 });
  const round = decide(report({ ...both, ...deployed("wave-sync") }));
  assert.equal(round.action, "alarm");
  assert.deepEqual(round.alarmsReached, ["wave-updates P99 (ms) is 9, over 8"]);
  assert.match(round.unjudged["wave-sync P99 (ms)"] ?? "", /mixes versions new-1, old-1/);
  assert.equal(round.metrics["newest_deploy_at.wave-sync"], (NOW - DAY / 2) / 1000);
  const other = decide(report({ ...both, ...deployed("wave-updates") }));
  assert.deepEqual(other.alarmsReached, ["wave-sync P99 (ms) is 9, over 8"]);
  // A smaller problem of the Worker that wasn't deployed doesn't wait either.
  const small = decide(report({ ...workers({ p99: 7 }), ...deployed("wave-updates") }));
  assert.equal(small.item, "wave-sync P99");
  assert.equal(
    decide(report({ ...workers({ p99: 7, max: 30 }), ...deployed("wave-sync") })).action,
    "nothing",
  );
  assert.equal(
    decide(report({ ...workers({ p99: 10 }), ...deployed("wave-sync") })).action,
    "fix-now",
  );
});

test("storage, operations and requests are judged while both Workers' windows are mixed", () => {
  const mixed = {
    deployments: {
      "wave-sync": [deploy(0.5, "sync-new"), deploy(9, "sync-old")],
      "wave-updates": [deploy(0.5, "updates-new"), deploy(9, "updates-old")],
    },
  };
  const { alarmsReached } = decide(
    report({
      ...workers({ requests: 60_000, p99: 9 }),
      ...mixed,
      storage: steady(9),
      ops: [operation("b", "PutObject", 200_000), operation("b", "GetObject", 2_000_000)],
    }),
  );
  assert.deepEqual(
    alarmsReached.map((line) => line.split(" is ")[0]),
    ["R2 storage (GB-month)", "R2 Class A (month)", "R2 Class B (month)", "Worker requests (24 h)"],
  );
  const calm = decide(report(mixed));
  assert.equal(calm.measured, false);
  assert.match(calm.reason, /mixes versions wave-sync@sync-new, wave-sync@sync-old, wave-updates@/);
});

test("a window is clean once 24 hours have passed since the Worker's newest deploy", () => {
  const waits = (daysAgo: number) =>
    decide(report({ ...workers({ p99: 9 }), ...deployed("wave-sync", daysAgo) })).action;
  assert.equal(waits(1), "alarm");
  assert.equal(waits(0.999), "nothing");
});

test("a failed read of cron runs, deploys or routes hides only what needs it", () => {
  const over = workers({ p99: 9 }, { p99: 9 });
  const cron = decide(report({ ...over, cron: null, failures: ["cron runs: 503"] }));
  assert.equal(cron.alarmsReached.length, 2);
  assert.ok(cron.notes.includes("Couldn't be read: cron runs: 503"));
  assert.equal(
    decide(report({ cron: null }), [decide(report({}, NOW - DAY), [], NOW - DAY)]).action,
    "nothing",
  );
  const deploys = decide(
    report({ ...over, deployments: { ...quiet.deployments, "wave-sync": null } }),
  );
  // An alarm doesn't wait on deploys nobody could read.
  assert.deepEqual(deploys.alarmsReached, [
    "wave-sync P99 (ms) is 9, over 8",
    "wave-updates P99 (ms) is 9, over 8",
  ]);
  const routes = decide(report({ ...over, inCode: null, failures: ["routes: changed"] }));
  assert.equal(routes.alarmsReached.length, 2);
  assert.match(decide(report({ inCode: null, failures: ["routes: changed"] })).reason, /changed/);
  const usage = decide(report({ ...over, storage: null, ops: null }));
  assert.equal(usage.alarmsReached.length, 2);
  assert.match(usage.reason, /^Not read.*: R2 storage \(GB-month\); R2 Class A.*; R2 Class B/);
});

test("no data is not a good measurement, and the reason names each limit it leaves unwatched", () => {
  const cases: readonly (readonly [Partial<Answers>, readonly string[]])[] = [
    [{ storage: [] }, ["R2 storage (GB-month)"]],
    [{ ops: [] }, ["R2 Class A (month)", "R2 Class B (month)"]],
    [{ invocations: [invocation("wave-sync")] }, ["wave-updates P99 (ms)"]],
    [
      { invocations: [] },
      [
        "Worker requests (24 h)",
        "Worker CPU limit (requests stopped)",
        "wave-sync P99 (ms)",
        "wave-updates P99 (ms)",
      ],
    ],
  ];
  for (const [answers, unread] of cases) {
    const round = decide(report(answers));
    assert.equal(round.action, "nothing");
    assert.equal(round.measured, false);
    assert.deepEqual(round.unread, unread);
    assert.ok(round.reason.includes(unread.join("; ")), round.reason);
  }
  // One Worker's requests alone can still be too many.
  const alone = report({ invocations: [invocation("wave-sync", { requests: 60_000 })] });
  assert.equal(decide(alone).action, "alarm");
});

test("a month's first hours may have no operations yet", () => {
  const at = (hours: number) => Date.parse("2026-05-01T00:00:00Z") + hours * 3_600_000;
  const read = (hours: number) =>
    decide(report({ ops: [], storage: [stored(30, "invented", 1)] }, at(hours)), [], at(hours))
      .unread;
  assert.deepEqual(read(0.7), []);
  assert.deepEqual(read(7), ["R2 Class A (month)", "R2 Class B (month)"]);
});

test("a bucket with no row for the newest day keeps its last known size", () => {
  const both = Array.from({ length: 9 }, (_, i) => [
    stored(i + 1, "large", 9),
    stored(i + 1, "small", 1.5),
  ]).flat();
  // 00:42 on the 10th: only the small bucket has the new day's row.
  const now = Date.parse("2026-04-10T00:42:00Z");
  const { metrics, notes } = report({ storage: [...both, stored(10, "small", 1.5)] }, now);
  assert.equal(metrics["R2 storage (GB-month)"], 10.5);
  assert.equal(metrics["r2.storage_trend_gb_per_day"], 0);
  assert.ok(notes.some((note) => /large has no row after 2026-04-09/.test(note)));
  // Nor does a day missing in the middle count as 0 GB.
  const hole = both.filter(
    ({ dimensions: { date, bucketName } }) => date !== "2026-04-05" || bucketName !== "large",
  );
  assert.equal(
    report({ storage: [...hole, stored(10, "small", 1.5)] }, now).metrics["R2 storage (GB-month)"],
    10.5,
  );
});

test("a bucket without a row for over three days was deleted, and is no emergency", () => {
  const gone = [1, 2, 3].map((day) => stored(day, "gone", 30));
  assert.equal(
    decide(report({ storage: [...steady(1), ...gone] })).metrics["r2.storage_gb_today"],
    1,
  );
  const late = Array.from({ length: 7 }, (_, i) => stored(i + 1, "late", 30));
  assert.equal(decide(report({ storage: [...steady(1), ...late] })).action, "fix-now");
});

test("a size Cloudflare gives without its object count still counts", () => {
  const rows = steady(12).map((row) => ({ ...row, max: { ...row.max, objectCount: null } }));
  assert.equal(decide(report({ storage: rows as never })).action, "fix-now");
});

test("a new month starts from the sizes the last one ended with", () => {
  const now = Date.parse("2026-05-01T00:42:00Z");
  const before = [stored(29, "large", 9), stored(30, "large", 9), stored(30, "small", 1.5)];
  const first = {
    dimensions: { date: "2026-05-01", bucketName: "small" },
    max: { payloadSize: 1.5e9, metadataSize: 0, objectCount: 1 },
  };
  for (const storage of [before, [...before, first]])
    assert.equal(report({ storage }, now).metrics["R2 storage (GB-month)"], 10.5);
  // Last month's days are only for the sizes: they aren't billed in this one.
  assert.equal(report({ storage: before }, now).metrics["r2.storage_gb_month_so_far"], 0);
  assert.match(storageQuery("account", now), /datetime_geq:"2026-04-24T00:00:00Z"/);
});

test("storage is as old as its newest day, and the round shows that day", () => {
  const at = (day: number, hour: number) => Date.UTC(2026, 3, day, hour);
  const age = (now: number) => decide(report({}, now), [], now);
  const recent = age(at(11, 12));
  assert.ok(!recent.uncovered.some(({ name }) => name === "R2 storage"));
  assert.ok(recent.notes.includes("R2 holds 1 GB, as of 2026-04-10"));
  const old = age(at(12, 1));
  assert.match(
    old.uncovered.find(({ name }) => name === "R2 storage")?.why ?? "",
    /older than 2 days/,
  );
});

test("every outcome but success and a client that left is in the notes", () => {
  const { notes } = decide(
    report({
      invocations: [
        ...quiet.invocations,
        invocation("wave-sync", { status: "clientDisconnected", requests: 3 }),
        invocation("wave-updates", { status: "responseStreamDisconnected", requests: 1 }),
        invocation("invented-worker", { status: "scriptThrewException", requests: 2 }),
      ],
    }),
  );
  const ended = notes.filter((note) => note.includes("ended as"));
  assert.deepEqual(ended, [
    "wave-updates: 1 requests ended as responseStreamDisconnected",
    "invented-worker: 2 requests ended as scriptThrewException",
  ]);
});

test("each route says which ticket would let the loop see it", () => {
  const routes = definition.inventory.filter(({ name }) =>
    / (?:(?:GET|POST|PUT|DELETE) \/|(?:manifest|notes|apk|assets|desktop|desktop-file)$)/.test(
      name,
    ),
  );
  assert.ok(routes.length > 20);
  for (const { name, justified } of routes) assert.match(justified ?? "", /#2837/, name);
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
const compared = (old: string, ...rounds: readonly Round[]) =>
  sideBySide(definition, old, rounds.map((round) => JSON.stringify(round)).join("\n"));

test("both versions' conclusions stand side by side for a day, and agree on the same data", () => {
  const cases: readonly (readonly [
    Parameters<typeof oldLine>[0],
    Partial<Answers>,
    object,
    string,
  ])[] = [
    [{}, {}, {}, "nothing"],
    [{ p99: 6.5 }, workers({ p99: 6.5 }), {}, "improve"],
    [{ gb: 8.5 }, { storage: steady(8.5) }, { "R2 storage": "alarm" }, "alarm"],
    [{ gb: 10 }, { storage: steady(10) }, { "R2 storage": "limit" }, "fix-now"],
    [{ p99: 8.5 }, workers({ p99: 8.5 }), { "wave-sync P99": "alarm" }, "alarm"],
    [{ p99: 10 }, workers({ p99: 10 }), { "wave-sync P99": "limit" }, "fix-now"],
    [{ p99: 40, requests: 99 }, workers({ p99: 40, requests: 99 }), {}, "nothing"],
    [
      { statuses: { exceededCpu: 1 } },
      { invocations: [...quiet.invocations, invocation("wave-sync", { status: "exceededCpu" })] },
      { "Worker CPU limit": "limit" },
      "fix-now",
    ],
  ];
  for (const [old, usage, breaches, would] of cases) {
    const [day] = compared(oldLine(old), decide(report(usage)));
    assert.deepEqual(day?.old.breaches, breaches);
    assert.deepEqual(day?.new.breaches, breaches);
    assert.equal(day?.old.action, would);
    assert.equal(day?.new.action, would);
    assert.equal(day?.same, true);
  }
});

test("a difference shows, and the rule for repeats isn't one", () => {
  assert.equal(compared(oldLine({ gb: 8.5 }), decide(report()))[0]?.same, false);
  const now = NOW + 2 * DAY;
  const [day] = compared(oldLine({ at: now }), slowest([13, 13, 13]));
  assert.equal(day?.same, true);
  assert.equal(day?.onlyNew, true);
});

test("the same breaches with a different thing to do isn't the same", () => {
  const over = decide(report({ storage: steady(8.5) }));
  const [day] = compared(oldLine({ gb: 8.5 }), { ...over, action: "nothing", reason: "Paused" });
  assert.deepEqual(day?.old.breaches, day?.new.breaches);
  assert.equal(day?.same, false);
  const [small] = compared(oldLine({ p99: 6.5 }), decide(report()));
  assert.equal(small?.same, false);
});

test("the old watch's P99 alarm waits for a clean window, as its prompt says", () => {
  const round = decide(report({ ...workers({ p99: 9 }), ...deployed("wave-sync") }));
  const [day] = compared(oldLine({ p99: 9 }), round);
  assert.deepEqual(day?.old.breaches, {});
  assert.equal(day?.same, true);
});

test("the old watch's P99 over 6 ms in wave-updates takes two clean days", () => {
  const line = (daysAgo: number) =>
    oldLine({ at: NOW - daysAgo * DAY, p99: 6.5 }).replace('"wave-sync"', '"wave-updates"');
  const round = decide(report());
  assert.equal(compared(line(0), round).at(-1)?.old.action, "nothing");
  assert.equal(compared(`${line(1)}\n${line(0)}`, round).at(-1)?.old.action, "improve");
});

test("a day isn't compared after a failed measurement or a deploy between the two runs", () => {
  const notCompared = (at: number, round: Round) => {
    const [day] = compared(oldLine({ at }), round);
    assert.equal(day?.same, null);
    return day?.notCompared ?? "";
  };
  assert.match(notCompared(NOW, decide({ failed: "The source was down" })), /measurement failed/);
  const later = NOW + DAY / 12;
  const between = decide(report(deployed("wave-sync", -1 / 24), later), [], later);
  assert.match(notCompared(NOW, between), /wave-sync was deployed between/);
  assert.match(notCompared(NOW + 1000, decide(report())), /before the old/);
  const unknown = report({ deployments: { ...quiet.deployments, "wave-sync": null } });
  assert.match(notCompared(NOW, decide(unknown)), /deploys/);
  assert.deepEqual(compared(oldLine({ at: NOW - DAY }), decide(report())), []);
});
