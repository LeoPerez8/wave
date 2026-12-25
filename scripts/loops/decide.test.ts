import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { decideRound, whoMerges } from "./decide.ts";
import {
  attemptsFromComments,
  parseDefinition,
  type Attempt,
  type HistoryLine,
  type Round,
} from "./format.ts";

const NOW = "2026-03-10T04:00:00.000Z";
const night = (daysAgo: number): string =>
  new Date(Date.parse(NOW) - daysAgo * 86_400_000).toISOString();

/** An invented loop: three pages timed in ms, target 100, noise 10, weights 60, 30 and 10. */
const raw = {
  name: "invented",
  trackingIssue: 1,
  score: { name: "ms per page", better: "lower", target: 100, noise: 10 },
  coverage: { minSamples: 20, maxAgeDays: 2, conditions: ["slow", "fast"] },
  inventory: [
    { name: "home", weight: 60 },
    { name: "search", weight: 30 },
    { name: "settings", weight: 10 },
  ],
  hardLimits: [{ metric: "spend", atLeast: 8 }],
  emergency: "Stop the spending first.",
  acceptance: "It can't happen again.",
  guardMetrics: [{ metric: "memory", better: "lower", noise: 5 }],
  paths: ["apps/mobile/src/", "packages/core/src/queue.ts"],
  autonomy: { level: "earned", mergeOnly: "Changes with a measured gain" },
  limits: { hours: 2, roundsWithoutGain: 3 },
};
const definition = parseDefinition(raw);

const item = (name: string, value: number, rest: object = {}) => ({
  name,
  value,
  samples: 50,
  measuredAt: NOW,
  conditions: ["slow", "fast"],
  ...rest,
});
const good = [item("home", 90), item("search", 80), item("settings", 70)];
const report = (items: object[] = good, rest: object = {}) => ({
  versions: ["1.0.0"],
  items,
  metrics: { spend: 1, memory: 200 },
  ...rest,
});

const read = <T>(entries: readonly T[], damaged: readonly string[] = []) => ({
  read: entries,
  damaged,
});
/** Every PR an attempt names, as if GitHub had confirmed them all. */
const allMerged = (attempts: readonly Attempt[]) =>
  new Set(attempts.flatMap(({ pr }) => (pr === null ? [] : [pr])));

type Given = Partial<
  Omit<Parameters<typeof decideRound>[0], "history" | "attempts"> & {
    history: readonly HistoryLine[];
    attempts: readonly Attempt[];
    damagedHistory: readonly string[];
    damagedAttempts: readonly string[];
  }
>;
const decide = ({
  history = [],
  attempts = [],
  damagedHistory,
  damagedAttempts,
  ...given
}: Given = {}): Round =>
  decideRound({
    definition,
    report: report(),
    history: read(history, damagedHistory),
    attempts: read(attempts, damagedAttempts),
    merged: allMerged(attempts),
    stopped: false,
    now: NOW,
    ...given,
  });

/** What the same loop recorded [daysAgo] nights ago. */
const past = (daysAgo: number, given: Given = {}): Round =>
  decide({
    report: report(good.map((i) => ({ ...i, measuredAt: night(daysAgo) }))),
    ...given,
    now: night(daysAgo),
  });

let nextPr = 1;
const attempt = (result: Attempt["result"], daysAgo = 1, rest: Partial<Attempt> = {}): Attempt => ({
  at: night(daysAgo),
  item: "home",
  idea: "An idea",
  result,
  pr: nextPr++,
  ...rest,
});

/** A night that sent a worker to improve home. */
const tried = (daysAgo: number): Round =>
  past(daysAgo, { report: report([item("home", 500, { measuredAt: night(daysAgo) })]) });

const chosen = ({ action, item }: Round) => ({ action, item });
const NOTHING = { action: "nothing", item: null };

/** A report that trips every row after the stop switch. */
const everything = report([item("home", 500), item("search", 80)], {
  failed: "The source was down",
  metrics: { spend: 8, memory: 200 },
});

test("row 1: the stop switch wins over everything", () => {
  const round = decide({ stopped: true, report: everything });
  assert.deepEqual(chosen(round), NOTHING);
  assert.match(round.reason, /stop switch/i);
});

test("row 2: a hard limit comes before a pause, an open PR and a failed measurement", () => {
  const attempts = [
    ...["discarded", "discarded", "discarded"].map((result, i) =>
      attempt(result as Attempt["result"], 5 - i),
    ),
    attempt("open", 1, { pr: 42 }),
  ];
  const round = decide({ report: everything, attempts });
  assert.equal(round.withoutGain, 3);
  assert.equal(round.action, "fix-now");
  assert.match(round.reason, /spend is 8, at or over 8/);
  assert.equal(round.emergency, "Stop the spending first.");
  assert.deepEqual(round.openPrs, [42]);
});

test("row 2: a bad item, metric or field in the report doesn't hide a hard limit", () => {
  const over = { metrics: { spend: 8, memory: 200 } };
  for (const bad of [
    report([...good, item("home", 90)], over),
    report([{ name: "home", value: "fast" }], over),
    report(good, { metrics: { spend: 8, memory: "much" } }),
    report(good, { ...over, nonsense: true }),
  ])
    assert.equal(decide({ report: bad }).action, "fix-now");
});

test("row 2: a hard limit is reached at its number, not just past it", () => {
  const spend = (value: number) => decide({ report: report(good, { metrics: { spend: value } }) });
  assert.deepEqual(spend(7.99).limitsReached, []);
  assert.equal(spend(8).action, "fix-now");
});

test("a limit's metric with too few samples to judge doesn't fail the measurement", () => {
  const thin = { metrics: { memory: 200 }, unjudged: { spend: "3 samples, needs 100" } };
  const round = decide({ report: report(good, thin) });
  assert.equal(round.measured, true);
  assert.deepEqual(round.limitsReached, []);
  assert.deepEqual(round.unjudged, { spend: "3 samples, needs 100" });
});

const alarmed = parseDefinition({
  ...raw,
  alarms: [
    { metric: "spend", above: 5 },
    { metric: "wait", above: 3 },
  ],
});
const alarm = (metrics: object, given: Given = {}, rest: object = {}) =>
  decide({ definition: alarmed, report: report(good, { metrics, ...rest }), ...given });

test("row 3: an alarm acts past its number, and every one reached is listed with the bar to pass", () => {
  const both = alarm({ spend: 5.01, wait: 4 });
  assert.equal(both.action, "alarm");
  assert.deepEqual(both.alarmsReached, ["spend is 5.01, over 5", "wait is 4, over 3"]);
  assert.match(both.reason, /spend is 5\.01.*wait is 4/);
  assert.equal(both.acceptance, "It can't happen again.");
  assert.equal(both.emergency, null);
  const at = alarm({ spend: 5, wait: 3 });
  assert.deepEqual(chosen(at), NOTHING);
  assert.equal(at.acceptance, null);
});

test("row 3: an alarm comes before everything but the stop switch and a hard limit", () => {
  const over = { spend: 6, wait: 1 };
  const pausing = [5, 4, 3].map((daysAgo) => attempt("discarded", daysAgo));
  for (const [given, rest] of [
    [{ damagedAttempts: ["comment-7: cut"] }, {}],
    [{ attempts: pausing }, {}],
    [{ attempts: [attempt("open", 1, { pr: 42 })] }, {}],
    [{}, { failed: "The source was down" }],
    [{}, { versions: ["1.0.0", "1.1.0"] }],
    [{}, { nonsense: true }],
    [{}, { items: [item("home", 500)] }],
  ] as const)
    assert.equal(alarm(over, given, rest).action, "alarm", JSON.stringify([given, rest]));
  assert.equal(alarm(over, { stopped: true }).action, "nothing");
});

test("a hard limit's round still lists the other alarms, and not its own metric's", () => {
  const round = alarm({ spend: 8, wait: 4 });
  assert.equal(round.action, "fix-now");
  assert.deepEqual(round.alarmsReached, ["wait is 4, over 3"]);
  assert.match(round.reason, /wait is 4/);
  assert.equal(round.acceptance, "It can't happen again.");
});

test("an alarm whose number can't be judged yet waits alone; a hard limit doesn't wait", () => {
  const waiting = { unjudged: { spend: "Deployed an hour ago" } };
  assert.deepEqual(alarm({ spend: 7, wait: 4 }, {}, waiting).alarmsReached, ["wait is 4, over 3"]);
  assert.equal(alarm({ spend: 7, wait: 1 }, {}, waiting).action, "nothing");
  assert.equal(alarm({ spend: 8, wait: 1 }, {}, waiting).action, "fix-now");
  // Nor does a bad report turn a number that can't be judged into an alarm.
  assert.equal(alarm({ spend: 7, wait: 1 }, {}, { ...waiting, nonsense: true }).action, "nothing");
});

test("a hard limit or alarm that couldn't be read opens the reason, whatever the round does", () => {
  const paused = [5, 4, 3].map((daysAgo) => attempt("discarded", daysAgo));
  const without = alarm({ wait: 1 }, { attempts: paused });
  assert.deepEqual(without.unread, ["spend"]);
  assert.match(without.reason, /^Not read, so nobody knows if it is over: spend\. .*paused/);
  assert.equal(without.measured, false);
  assert.match(alarm({ spend: 9 }).reason, /^Not read.*: wait\. Hard limit reached/);
  assert.deepEqual(alarm({ spend: 1, wait: 1 }).unread, []);
});

test("a loop that observes says what it would do, and none of it counts towards the pause", () => {
  const observing = parseDefinition({ ...raw, observing: true });
  const slow = report([item("home", 500), ...good.slice(1)]);
  const history = [4, 3, 2, 1].map((daysAgo) => ({ ...tried(daysAgo), observing: true }));
  const round = decide({ definition: observing, history, report: slow });
  assert.equal(round.observing, true);
  assert.equal(round.withoutGain, 0);
  assert.deepEqual(chosen(round), { action: "improve", item: "home" });
  // The nights it observed still don't count once it acts.
  const acting = decide({ history, report: slow });
  assert.equal(acting.observing, false);
  assert.equal(acting.withoutGain, 0);
  const ten = accepted(10);
  const merge = whoMerges({
    definition: observing,
    attempts: read(ten),
    merged: allMerged(ten),
    paths: FREE,
    stopped: false,
  });
  assert.match(merge.reason, /observes/);
});

test("an item's own rounds decide when its problem is acted on, whatever the noise", () => {
  const own = (rounds: number) =>
    parseDefinition({
      ...raw,
      inventory: raw.inventory.map((i) => (i.name === "home" ? { ...i, rounds } : i)),
    });
  const at = (value: number, rounds: number, nights: number) =>
    decide({
      definition: own(rounds),
      report: report([item("home", value), ...good.slice(1)]),
      history: Array.from({ length: nights }, (_, i) =>
        past(nights - i, {
          definition: own(rounds),
          report: report(
            [item("home", value), ...good.slice(1)].map((each) => ({
              ...each,
              measuredAt: night(nights - i),
            })),
          ),
        }),
      ),
    });
  assert.deepEqual(chosen(at(101, 1, 0)), { action: "improve", item: "home" });
  assert.deepEqual(chosen(at(900, 3, 1)), NOTHING);
  assert.deepEqual(chosen(at(900, 3, 2)), { action: "improve", item: "home" });
});

test("an item may need fewer samples than the rest", () => {
  const few = parseDefinition({
    ...raw,
    inventory: raw.inventory.map((i) => (i.name === "home" ? { ...i, minSamples: 5 } : i)),
  });
  const thin = report(good.map((i) => ({ ...i, samples: 5 })));
  assert.equal(decide({ definition: few, report: thin }).coverage, 0.6);
});

test("the round keeps the report's metrics, for the next rounds' tickets", () => {
  assert.deepEqual(decide().metrics, { spend: 1, memory: 200 });
});

test("row 4: a paused loop keeps measuring but changes nothing until the owner resumes it", () => {
  const history = [tried(3), tried(2), tried(1)];
  const slow = report([item("home", 500), ...good.slice(1)]);
  const round = decide({ history, report: slow, attempts: [attempt("open", 0.9, { pr: 42 })] });
  // The last night has a PR waiting, so only two ended with nothing.
  assert.equal(round.withoutGain, 2);
  const paused = decide({ history, report: slow });
  assert.deepEqual(chosen(paused), NOTHING);
  assert.match(paused.reason, /paused/i);
  assert.equal(paused.coverage, 1);
  const resumed = decide({
    history: [...history, { at: night(0.5), resumed: true }],
    report: slow,
  });
  assert.equal(resumed.action, "improve");
});

test("row 5: an open PR comes before a failed measurement", () => {
  const failed = report([], { failed: "The source was down" });
  const round = decide({ report: failed, attempts: [attempt("open", 1, { pr: 42 })] });
  assert.deepEqual(chosen(round), NOTHING);
  assert.match(round.reason, /#42/);
  const settled = [attempt("open", 2, { pr: 42 }), attempt("accepted", 1, { pr: 42 })];
  assert.deepEqual(decide({ attempts: settled }).openPrs, []);
});

test("row 6: a failed, invalid, incomplete or mixed measurement never leads to a change", () => {
  const slow = [item("home", 500)];
  for (const [bad, reason] of [
    [report(slow, { failed: "The source was down" }), /source was down/],
    [report(slow, { versions: ["1.0.0", "1.1.0"] }), /mixes versions 1\.0\.0, 1\.1\.0/],
    [report(slow, { versions: [] }), /versions/],
    [report(slow, { metrics: { memory: 1 } }), /spend/],
    [report([...slow, ...slow]), /home.*twice/],
    [{ nonsense: true }, /nonsense/],
    [null, /report/],
  ] as const) {
    const round = decide({ report: bad, history: [past(1)] });
    assert.deepEqual(chosen(round), NOTHING);
    assert.match(round.reason, reason);
    assert.equal(round.score, null);
    assert.equal(round.coverage, 0);
    assert.equal(round.uncovered.length, 3);
    assert.deepEqual(round.problems, []);
  }
});

test("row 7: coverage that fell sends the round to the new gap, before a larger old one", () => {
  const before = past(1, {
    report: report(good.slice(1).map((i) => ({ ...i, measuredAt: night(1) }))),
  });
  assert.equal(before.coverage, 0.4);
  const round = decide({ history: [before], report: report([item("search", 80)]) });
  assert.deepEqual(chosen(round), { action: "cover", item: "settings" });
  assert.match(round.reason, /fell from 40% to 30%/);
});

test("row 7: a night whose measurement failed isn't what coverage is compared with", () => {
  const failed = past(1, { report: null });
  const round = decide({ history: [past(2), failed], report: report(good.slice(0, 2)) });
  assert.match(round.reason, /fell from 100% to 90%/);
});

test("row 7: coverage that fell without a gap to cover goes on to the next row", () => {
  // The new gap, search, is justified, and home was already uncovered.
  const before = past(1, {
    report: report([
      item("settings", 300, { measuredAt: night(1) }),
      item("search", 80, { measuredAt: night(1) }),
    ]),
  });
  const loop = parseDefinition({
    ...raw,
    inventory: [
      { name: "home", weight: 6 },
      { name: "search", weight: 90, justified: "Rarely opened" },
      { name: "settings", weight: 10 },
    ],
  });
  const round = decide({
    definition: loop,
    history: [before],
    report: report([item("settings", 900)]),
  });
  assert.deepEqual(chosen(round), { action: "improve", item: "settings" });
});

test("row 8: a problem inside the noise doesn't hide a blind spot", () => {
  const zero = parseDefinition({ ...raw, score: { ...raw.score, target: 0 } });
  const round = decide({
    definition: zero,
    report: report([item("home", 0.1), item("search", 0)]),
  });
  assert.deepEqual(chosen(round), { action: "cover", item: "settings" });
});

test("row 8: a blind spot larger than the worst problem's weighted gap is covered", () => {
  // home is 20% over its target's share: (125 - 100) / 125 x 0.6 = 0.12, under search's 0.3.
  const round = decide({ report: report([item("home", 125), item("settings", 70)]) });
  assert.deepEqual(chosen(round), { action: "cover", item: "search" });
});

test("row 9: a problem outside the noise is improved when its weighted gap is larger", () => {
  // (400 - 100) / 400 x 0.6 = 0.45, over search's 0.3.
  const round = decide({
    report: report([item("home", 400), item("settings", 70)]),
    attempts: [
      attempt("discarded", 1, { idea: "Tried already" }),
      attempt("discarded", 1, { item: "search" }),
    ],
  });
  assert.deepEqual(chosen(round), { action: "improve", item: "home" });
  assert.deepEqual(
    round.tried.map(({ idea }) => idea),
    ["Tried already"],
  );
});

test("row 9: the worst problem by weight comes first, whichever direction is better", () => {
  const caught = parseDefinition({
    ...raw,
    score: { name: "% caught", better: "higher", target: 100, noise: 5 },
  });
  const items = [item("home", 80), item("search", 50), item("settings", 0)];
  // 0.2 x 0.6 = 0.12, 0.5 x 0.3 = 0.15, 1 x 0.1 = 0.1.
  assert.equal(decide({ definition: caught, report: report(items) }).item, "search");
});

test("row 9: a problem inside the noise is improved once it repeats for three rounds", () => {
  const near = (daysAgo: number) =>
    report([item("home", 105, { measuredAt: night(daysAgo) }), ...good.slice(1)]);
  const one = past(1, { report: near(1) });
  const two = past(2, { report: near(2) });
  const now = { report: near(0) };
  assert.equal(decide({ ...now, history: [one] }).action, "nothing");
  assert.deepEqual(chosen(decide({ ...now, history: [two, one] })), {
    action: "improve",
    item: "home",
  });
  assert.equal(decide({ ...now, history: [two, past(1)] }).action, "nothing");
  // A second run in one night is still one round.
  assert.equal(decide({ ...now, history: [one, one, { ...one, at: NOW }] }).action, "nothing");
});

test("row 9: a night that couldn't judge an item neither counts nor restarts its rounds", () => {
  const nightOf = (daysAgo: number, items: object[]) =>
    past(daysAgo, {
      report: report(items.map((i) => ({ ...i, measuredAt: night(daysAgo) }))),
    });
  const near = [item("home", 105), ...good.slice(1)];
  const thin = [item("home", 90, { samples: 1 }), ...good.slice(1)];
  const last = (between: object[]) =>
    decide({
      report: report(near),
      history: [nightOf(3, near), nightOf(2, between), nightOf(1, near)],
    });
  assert.equal(last(thin).action, "improve");
  assert.equal(last(good).action, "nothing");
});

test("row 10: nothing to do is a quiet round, which never counts towards the pause", () => {
  const round = decide({ history: [past(4), past(3), past(2), past(1)] });
  assert.deepEqual(chosen(round), NOTHING);
  assert.match(round.reason, /Nothing to cover or improve/);
  assert.equal(round.withoutGain, 0);
});

test("attempts without a gain count towards the pause and an accepted one restarts the count", () => {
  const failed = [attempt("discarded", 4), attempt("rejected", 3), attempt("reverted", 2)];
  assert.match(decide({ attempts: failed }).reason, /paused/i);
  const gained = [...failed, attempt("accepted", 2.5)];
  assert.equal(decide({ attempts: gained }).withoutGain, 1);
  assert.equal(decide({ attempts: gained, merged: new Set() }).withoutGain, 3);
});

test("a round counts once: for its failed ideas, or for ending with no recorded attempt", () => {
  const history = [tried(4), tried(2)];
  assert.equal(decide({ history }).withoutGain, 2);
  const twoIdeas = [attempt("discarded", 3.9), attempt("discarded", 3.8)];
  assert.equal(decide({ history, attempts: twoIdeas }).withoutGain, 2);
  // A second run in one night is still one round, and today's has yet to end.
  const twice = [...history, { ...tried(2), at: night(1.95) }, { ...tried(1), at: NOW }];
  assert.equal(decide({ history: twice }).withoutGain, 2);
  assert.equal(decide({ history, attempts: [attempt("accepted", 1.9)] }).withoutGain, 0);
});

test("a damaged attempt stops new work and loop merges, but not a hard limit", () => {
  const damagedAttempts = ["https://example.com/comment-7: pr must be a number"];
  const slow = report([item("home", 500), ...good.slice(1)]);
  const round = decide({ damagedAttempts, report: slow });
  assert.deepEqual(chosen(round), NOTHING);
  assert.match(round.reason, /comment-7/);
  assert.equal(round.score, 331);
  assert.equal(round.autonomy.merge, "owner");
  assert.equal(decide({ damagedAttempts, report: everything }).action, "fix-now");
  const ten = accepted(10);
  const merge = whoMerges({
    definition,
    attempts: read(ten, damagedAttempts),
    merged: allMerged(ten),
    paths: FREE,
    stopped: false,
  });
  assert.equal(merge.merge, "owner");
  assert.match(merge.reason, /comment-7/);
});

test("damaged history is reported and changes nothing else", () => {
  const slow = report([item("home", 500), ...good.slice(1)]);
  const round = decide({ damagedHistory: ["history.jsonl line 2: cut"], report: slow });
  assert.equal(round.action, "improve");
  assert.deepEqual(round.damaged, ["history.jsonl line 2: cut"]);
});

test("an item counts only when its measurement is reliable, recent, large and varied enough", () => {
  for (const [rest, why] of [
    [{ unreliable: "The timer stopped" }, /timer stopped/],
    [{ measuredAt: night(3) }, /older than 2 days/],
    [{ measuredAt: night(-1) }, /in the future/],
    [{ samples: 19 }, /19 samples, needs 20/],
    [{ conditions: ["fast"] }, /not measured on slow/],
    [{ value: null }, /not measured/],
  ] as const) {
    const round = decide({ report: report([item("home", 90, rest), ...good.slice(1)]) });
    assert.equal(round.coverage, 0.4);
    assert.equal(round.score, 77.5);
    assert.equal(round.uncovered.length, 1);
    assert.equal(round.uncovered[0]?.name, "home");
    assert.equal(round.uncovered[0]?.share, 0.6);
    assert.match(round.uncovered[0]?.why ?? "", why);
  }
});

test("an item measured in part is covered for that share only", () => {
  const round = decide({
    report: report([item("home", 150, { share: 0.5 }), item("search", 80), item("settings", 70)], {
      notes: ["Half of home was read"],
    }),
  });
  assert.equal(round.coverage, 0.7);
  assert.deepEqual(round.uncovered, [
    { name: "home", share: 0.3, why: "the measurement reached 50% of it" },
  ]);
  assert.deepEqual(chosen(round), { action: "cover", item: "home" });
  assert.deepEqual(round.notes, ["Half of home was read"]);
});

test("an unmeasured item needs only its name and a null value", () => {
  const round = decide({
    report: report([...good, { name: "new page", value: null, weight: 25 }]),
  });
  assert.equal(round.coverage, 0.8);
  assert.equal(round.score, 85);
});

test("an item in the data that the inventory doesn't know lowers coverage", () => {
  const used = decide({ report: report([...good, item("new page", 50, { weight: 25 })]) });
  assert.equal(used.coverage, 0.8);
  assert.deepEqual(chosen(used), { action: "cover", item: "new page" });
  assert.match(used.uncovered[0]?.why ?? "", /inventory/);
  // Without a known use it counts as much as the heaviest item: 100 of 160.
  assert.equal(decide({ report: report([...good, item("new page", 50)]) }).coverage, 0.625);
});

test("a justified gap is listed and lowers coverage, but takes no round", () => {
  const loop = parseDefinition({
    ...raw,
    inventory: [
      ...raw.inventory.slice(0, 2),
      { name: "settings", weight: 10, justified: "Rarely opened" },
    ],
  });
  const round = decide({ definition: loop, report: report(good.slice(0, 2)) });
  assert.deepEqual(chosen(round), NOTHING);
  assert.equal(round.coverage, 0.9);
  assert.match(round.uncovered[0]?.why ?? "", /Rarely opened/);
});

test("a gap that a later night reaches by itself lowers coverage, but takes no round", () => {
  const later = "a later night reaches it";
  const items = [
    item("home", 150, { share: 0.5, later }),
    item("search", 80, { samples: 3, later }),
    { name: "settings", value: null, later },
  ];
  const round = decide({ report: report(items) });
  assert.deepEqual(chosen(round), { action: "improve", item: "home" });
  assert.equal(round.coverage, 0.3);
  assert.equal(round.uncovered[1]?.why, "3 samples, needs 20; a later night reaches it");
  assert.equal(chosen(decide({ report: report(items), history: [past(1)] })).action, "improve");
});

test("an improve round names the item's first case that no attempt was made on", () => {
  const cases = [
    { idea: "a.ts: x → y", line: 3 },
    { idea: "b.ts: x → y", line: 9 },
  ];
  const given = report([
    item("home", 150, { cases }),
    item("search", 200, { cases: [{ idea: "c.ts: x → y", line: 1 }] }),
    item("settings", 70),
  ]);
  const first = decide({ report: given });
  assert.deepEqual([first.item, first.case], ["home", cases[0]]);
  const once = attempt("rejected", 1, { idea: "A test for a.ts: x → y", item: "home" });
  assert.deepEqual(decide({ report: given, attempts: [once] }).case, cases[1]);
  const twice = attempt("discarded", 1, { idea: "b.ts: x → y", pr: null });
  const next = decide({ report: given, attempts: [once, twice] });
  assert.deepEqual([next.item, next.case?.line], ["search", 1]);
  assert.equal(decide({ report: report([item("home", 150), ...good.slice(1)]) }).case, null);
});

test("nothing measured gives no score, with no coverage beside it", () => {
  const round = decide({ report: report([]) });
  assert.equal(round.score, null);
  assert.equal(round.coverage, 0);
  assert.equal(round.uncovered.length, 3);
});

const accepted = (count: number, from = 30) =>
  Array.from({ length: count }, (_, i) => attempt("accepted", from - i));
const FREE = ["apps/mobile/src/home/Home.tsx"];
const merges = (attempts: readonly Attempt[], merged = allMerged(attempts)) =>
  whoMerges({ definition, attempts: read(attempts), merged, paths: FREE, stopped: false }).merge;

test("ten accepted PRs in a row let the loop merge its own", () => {
  assert.equal(merges(accepted(9)), "owner");
  assert.equal(merges(accepted(10)), "loop");
  assert.equal(
    merges([...accepted(9), attempt("corrected", 21), attempt("accepted", 20)]),
    "owner",
  );
  assert.equal(
    merges([...accepted(9), attempt("discarded", 21, { pr: null }), attempt("accepted", 20)]),
    "loop",
  );
  assert.deepEqual(decide({ attempts: accepted(10) }).autonomy, {
    merge: "loop",
    acceptedInARow: 10,
    mergeOnly: "Changes with a measured gain",
  });
});

test("a revert takes autonomy away and restarts the count, even of an older PR", () => {
  const ten = accepted(10);
  const reverted = [...ten, { ...ten[2]!, at: night(5), result: "reverted" as const }];
  assert.equal(merges(reverted), "owner");
  assert.equal(merges([...reverted, ...accepted(9, 4)]), "owner");
  assert.equal(merges([...reverted, ...accepted(10, 4)]), "loop");
});

test("a PR counts once, however often it is recorded, also after a revert", () => {
  const [first, ...rest] = accepted(10);
  const again = (daysAgo: number) => ({ ...first!, at: night(daysAgo) });
  assert.equal(merges(Array.from({ length: 10 }, (_, i) => again(20 - i))), "owner");
  const reverted = { ...again(5), result: "reverted" as const };
  assert.equal(merges([first!, ...rest, reverted, ...accepted(9, 4), again(0.1)]), "owner");
});

test("an acceptance counts only for a PR GitHub confirms", () => {
  const ten = accepted(10);
  assert.equal(merges(ten, new Set(ten.slice(1).map(({ pr }) => pr!))), "owner");
});

test("a protected path, one outside the loop's, or the stop switch always needs the owner", () => {
  const everywhere = parseDefinition({
    ...raw,
    paths: ["apps/", "packages/", "scripts/", "docs/", "patches/", ".github/", ".claude/"],
  });
  const ten = accepted(10);
  const by = (path: string, given: object = {}) =>
    whoMerges({
      definition: everywhere,
      attempts: read(ten),
      merged: allMerged(ten),
      paths: [...FREE, path],
      stopped: false,
      ...given,
    });
  const free = "apps/mobile/src/lib/time.ts";
  assert.equal(by(free).merge, "loop");
  for (const path of [
    // Sign-in
    "apps/sync/src/google.ts",
    "apps/sync/src/service.ts",
    "apps/sync/src/worker.ts",
    "apps/desktop/src/main/account/browserSignIn.ts",
    "apps/desktop/src/main/yt/ytSessionStore.ts",
    "apps/mobile/src/native/waveSpotify.ts",
    "apps/mobile/modules/wave-native/android/src/main/java/expo/modules/wavenative/spotify/SpotifyClient.kt",
    "packages/core/src/updatePass.ts",
    // Data migrations
    "apps/sync/src/migrations.ts",
    "apps/sync/src/tables.ts",
    "packages/client/src/database.ts",
    "packages/client/src/db/migrations.ts",
    "packages/client/src/db/schema.ts",
    "packages/client/src/db/playlistItemSongs.ts",
    "packages/client/src/db/songListRevision.ts",
    "apps/desktop/src/main/database.ts",
    "apps/mobile/src/library/releaseAnswerStore.ts",
    // Native dependencies
    "package.json",
    "pnpm-lock.yaml",
    "apps/mobile/package.json",
    "apps/mobile/app.config.ts",
    "apps/mobile/plugins/appVersion.ts",
    "apps/mobile/modules/wave-native/android/build.gradle",
    "apps/mobile/modules/wave-native/expo-module.config.json",
    "apps/mobile/modules/wave-native/android/src/main/AndroidManifest.xml",
    "apps/mobile/modules/wave-glass/android/src/main/AndroidManifest.xml",
    "apps/desktop/native/Cargo.toml",
    "apps/desktop/native/Cargo.lock",
    "apps/desktop/native/engine/Cargo.toml",
    "apps/desktop/native/media/Cargo.toml",
    "apps/desktop/native/node/Cargo.toml",
    "apps/desktop/scripts/build-native.ts",
    // Signing and release
    "apps/mobile/certs/certificate.pem",
    "apps/mobile/scripts/check-release-tag.ts",
    "apps/desktop/electron.vite.config.ts",
    "apps/desktop/scripts/package-release.ts",
    "apps/updates/scripts/bucket.ts",
    "apps/updates/scripts/publish.ts",
    "apps/updates/scripts/promote.ts",
    "apps/updates/scripts/desktop-release.ts",
    "apps/updates/src/desktopSignature.ts",
    "apps/updates/src/publish.ts",
    "apps/updates/src/release.ts",
    "apps/updates/setup.sh",
    "apps/updates/wrangler.toml",
    "apps/sync/setup.sh",
    "apps/sync/wrangler.toml",
    // CI and the repo's tooling
    ".github/workflows/ci.yml",
    ".githooks/pre-commit",
    ".cargo/config.toml",
    ".oxlintrc.json",
    ".claude/settings.json",
    ".gemini/settings.json",
    "scripts/ci/run-tests.ts",
    "scripts/check-guards.sh",
    "scripts/merge-ticket.sh",
    // The loops' own files
    "scripts/loops/decide.ts",
    "docs/agents/loops.md",
    "AGENTS.md",
  ]) {
    assert.ok(existsSync(new URL(`../../${path}`, import.meta.url)), `${path} no longer exists`);
    assert.equal(by(path).merge, "owner", path);
    assert.match(by(path).reason, /is protected/, path);
  }
  assert.match(by("README.md").reason, /outside/);
  assert.equal(by(free, { stopped: true }).merge, "owner");
  const never = parseDefinition({ ...raw, autonomy: { level: "owner" } });
  assert.equal(by(free, { definition: never }).merge, "owner");
  assert.equal(by(free, { paths: [] }).merge, "owner");
});

test("an invalid definition is refused, saying what is wrong and where", () => {
  for (const [change, message] of [
    [{ score: { ...raw.score, better: "bigger" } }, /score\.better.*"lower" or "higher"/],
    [{ score: { ...raw.score, noise: -1 } }, /score\.noise/],
    [{ inventory: [] }, /inventory/],
    [{ inventory: [{ name: "home", weight: 0 }] }, /inventory\[0\]\.weight/],
    [{ inventory: [raw.inventory[0], raw.inventory[0]] }, /home.*twice/],
    [{ inventory: [{ name: "home", weight: 1, justifed: "x" }] }, /inventory\[0\].*justifed/],
    [{ guardMetrics: undefined }, /guardMetrics/],
    [{ paths: [""] }, /paths\[0\]/],
    [{ autonomy: { level: "full" } }, /autonomy\.level/],
    [{ autonomy: { level: "earned" } }, /autonomy\.mergeOnly/],
    [{ limits: { hours: 3, roundsWithoutGain: 3 } }, /limits\.hours/],
    [{ limits: { hours: 2, roundsWithoutGain: null } }, /limits\.roundsWithoutGain/],
    [{ name: "ci-speed" }, /autonomy\.level.*ci-speed/],
    [{ name: "development-quality" }, /autonomy\.level/],
    [{ name: "security" }, /autonomy\.level/],
    [{ emergency: undefined }, /emergency/],
    [{ acceptance: undefined }, /acceptance/],
    [{ alarms: [{ metric: "spend", atLeast: 5 }] }, /alarms\[0\].*atLeast/],
    [{ hardLimits: [], acceptance: null, alarms: [{ metric: "spend", above: 5 }] }, /acceptance/],
    [{ observing: "yes" }, /observing/],
    [{ name: "../elsewhere" }, /name/],
  ] as const)
    assert.throws(() => parseDefinition({ ...raw, ...change }), message);
});

test("attempts are read from the tracking issue's comments, only from logins that can write to the repo", () => {
  const block = (result: string, pr: unknown = 7) =>
    `A note.\n\n\`\`\`loop-attempt\n${JSON.stringify({ at: "2020-01-01", item: "home", idea: "x", result, pr })}\n\`\`\`\n`;
  const comment = (author_association: string, body: string, id = 1) => ({
    author_association,
    body,
    created_at: night(id),
    html_url: `https://example.com/comment-${id}`,
  });
  const { read: attempts, damaged } = attemptsFromComments([
    comment("OWNER", block("open"), 3),
    comment("NONE", block("reverted")),
    comment("CONTRIBUTOR", block("great")),
    comment("OWNER", "Only a note."),
    comment(
      "COLLABORATOR",
      block("accepted").replace("loop-attempt", "loop-attempt  ").replaceAll("\n", "\r\n"),
      2,
    ),
    comment("OWNER", block("great"), 4),
    comment("OWNER", "```loop-attempt\n{ cut", 5),
    comment("OWNER", "```loop-attempt\nnull\n```", 6),
  ]);
  // The date is the comment's own, whatever the block says.
  assert.deepEqual(
    attempts.map(({ result, at }) => [result, at]),
    [
      ["open", night(3)],
      ["accepted", night(2)],
    ],
  );
  assert.deepEqual(
    damaged.map((line) => line.split(": ")[0]),
    [4, 5, 6].map((id) => `https://example.com/comment-${id}`),
  );
});
