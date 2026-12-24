import assert from "node:assert/strict";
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
  hardLimits: [{ metric: "spend", above: 7 }],
  emergency: "Stop the spending first.",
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

type Given = Partial<Parameters<typeof decideRound>[0]>;
const decide = (given: Given = {}): Round =>
  decideRound({
    definition,
    report: report(),
    history: [],
    attempts: [],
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

test("row 1: a paused loop does nothing, even at a hard limit, until the owner resumes it", () => {
  const quiet: HistoryLine[] = [past(3), past(2), past(1)];
  const round = decide({ history: quiet, report: everything });
  assert.deepEqual(chosen(round), NOTHING);
  assert.match(round.reason, /paused/i);
  assert.deepEqual(round.limitsReached, ["spend is 8, above 7"]);

  const resumed = decide({
    history: [...quiet, { at: night(0.5), resumed: true }],
    report: everything,
  });
  assert.equal(resumed.action, "fix-now");
});

test("row 2: a hard limit comes before an open PR and a failed measurement", () => {
  const round = decide({ report: everything, attempts: [attempt("open", 1, { pr: 42 })] });
  assert.equal(round.action, "fix-now");
  assert.match(round.reason, /spend is 8, above 7/);
  assert.equal(round.emergency, "Stop the spending first.");
  assert.deepEqual(round.openPrs, [42]);
});

test("row 3: an open PR comes before a failed measurement", () => {
  const failed = report([], { failed: "The source was down" });
  const round = decide({ report: failed, attempts: [attempt("open", 1, { pr: 42 })] });
  assert.deepEqual(chosen(round), NOTHING);
  assert.match(round.reason, /#42/);
  const settled = [attempt("open", 2, { pr: 42 }), attempt("accepted", 1, { pr: 42 })];
  assert.deepEqual(decide({ attempts: settled }).openPrs, []);
});

test("row 4: a failed, invalid, incomplete or mixed measurement never leads to a change", () => {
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
    assert.equal(round.withoutGain, 1);
  }
});

test("row 5: coverage that fell sends the round to the new gap, before a larger old one", () => {
  const before = past(1, {
    report: report(good.slice(1).map((i) => ({ ...i, measuredAt: night(1) }))),
  });
  assert.equal(before.coverage, 0.4);
  const round = decide({ history: [before], report: report([item("search", 80)]) });
  assert.deepEqual(chosen(round), { action: "cover", item: "settings" });
  assert.match(round.reason, /fell from 40% to 30%/);
});

test("row 5: a night whose measurement failed isn't what coverage is compared with", () => {
  const failed = past(1, { report: null });
  const round = decide({ history: [past(2), failed], report: report(good.slice(0, 2)) });
  assert.match(round.reason, /fell from 100% to 90%/);
});

test("row 6: a blind spot larger than the worst problem's weighted gap is covered", () => {
  // home is 20% over its target's share: (125 - 100) / 125 x 0.6 = 0.12, under search's 0.3.
  const round = decide({ report: report([item("home", 125), item("settings", 70)]) });
  assert.deepEqual(chosen(round), { action: "cover", item: "search" });
});

test("row 7: a problem outside the noise is improved when its weighted gap is larger", () => {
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

test("row 7: the worst problem by weight comes first, whichever direction is better", () => {
  const caught = parseDefinition({
    ...raw,
    score: { name: "% caught", better: "higher", target: 100, noise: 5 },
  });
  const items = [item("home", 80), item("search", 50), item("settings", 0)];
  // 0.2 x 0.6 = 0.12, 0.5 x 0.3 = 0.15, 1 x 0.1 = 0.1.
  assert.equal(decide({ definition: caught, report: report(items) }).item, "search");
});

test("row 7: a problem inside the noise is improved once it repeats for three rounds", () => {
  const near = (daysAgo: number) =>
    report([item("home", 105, { measuredAt: night(daysAgo) }), ...good.slice(1)]);
  const one = past(1, { report: near(1) });
  const two = past(2, { report: near(2) });
  const loop = parseDefinition({ ...raw, limits: { hours: 2, roundsWithoutGain: null } });
  const now = { definition: loop, report: near(0) };
  assert.equal(decide({ ...now, history: [one] }).action, "nothing");
  assert.deepEqual(chosen(decide({ ...now, history: [two, one] })), {
    action: "improve",
    item: "home",
  });
  assert.equal(decide({ ...now, history: [two, past(1)] }).action, "nothing");
  // A second run in one night is still one round.
  assert.equal(decide({ ...now, history: [one, one, { ...one, at: NOW }] }).action, "nothing");
});

test("row 8: nothing to do counts a round without a gain", () => {
  const round = decide({ history: [past(1)] });
  assert.deepEqual(chosen(round), NOTHING);
  assert.equal(round.withoutGain, 2);
});

test("discarded attempts count towards the pause and an accepted one restarts the count", () => {
  const failed = [attempt("discarded", 3), attempt("rejected", 2)];
  assert.match(decide({ history: [past(1)], attempts: failed }).reason, /paused/i);
  assert.equal(
    decide({ history: [past(1)], attempts: [...failed, attempt("accepted", 1.5)] }).withoutGain,
    2,
  );
});

test("a loop without a pause limit keeps watching", () => {
  const loop = parseDefinition({ ...raw, limits: { hours: 2, roundsWithoutGain: null } });
  const history = [past(4), past(3), past(2), past(1)];
  assert.equal(decide({ definition: loop, history, report: everything }).action, "fix-now");
});

test("an item counts only when its measurement is reliable, recent, large and varied enough", () => {
  for (const [rest, why] of [
    [{ unreliable: "The timer stopped" }, /timer stopped/],
    [{ measuredAt: night(3) }, /older than 2 days/],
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

test("nothing measured gives no score, with no coverage beside it", () => {
  const round = decide({ report: report([]) });
  assert.equal(round.score, null);
  assert.equal(round.coverage, 0);
  assert.equal(round.uncovered.length, 3);
});

const accepted = (count: number, from = 30) =>
  Array.from({ length: count }, (_, i) => attempt("accepted", from - i));
const FREE = ["apps/mobile/src/home/Home.tsx"];

test("ten accepted PRs in a row let the loop merge its own", () => {
  const by = (attempts: Attempt[]) =>
    whoMerges({ definition, attempts, paths: FREE, stopped: false }).merge;
  assert.equal(by(accepted(9)), "owner");
  assert.equal(by(accepted(10)), "loop");
  assert.equal(by([...accepted(9), attempt("corrected", 21), attempt("accepted", 20)]), "owner");
  assert.equal(
    by([...accepted(9), attempt("discarded", 21, { pr: null }), attempt("accepted", 20)]),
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
  const by = (attempts: Attempt[]) =>
    whoMerges({ definition, attempts, paths: FREE, stopped: false }).merge;
  assert.equal(by(reverted), "owner");
  assert.equal(by([...reverted, ...accepted(9, 4)]), "owner");
  assert.equal(by([...reverted, ...accepted(10, 4)]), "loop");
});

test("a protected path, one outside the loop's, or the stop switch always needs the owner", () => {
  const everywhere = parseDefinition({
    ...raw,
    paths: ["apps/", "packages/", "scripts/", ".github/", "docs/", "patches/", "package.json"],
  });
  const by = (path: string, given: object = {}) =>
    whoMerges({
      definition: everywhere,
      attempts: accepted(10),
      paths: [...FREE, path],
      stopped: false,
      ...given,
    });
  assert.equal(by("apps/mobile/src/lib/time.ts").merge, "loop");
  for (const path of [
    "apps/sync/src/sessions.ts",
    "apps/mobile/src/settings/accountSignIn.ts",
    "packages/client/src/db/migrations.ts",
    "apps/mobile/package.json",
    "package.json",
    "patches/some-package.patch",
    "apps/mobile/plugins/withHermesFlags.ts",
    "apps/mobile/modules/wave-native/android/build.gradle",
    "apps/updates/src/desktopSignature.ts",
    ".github/workflows/ci.yml",
    "scripts/ci/run-tests.ts",
    "scripts/loops/decide.ts",
    "docs/agents/loops.md",
  ]) {
    assert.equal(by(path).merge, "owner", path);
    assert.ok(by(path).reason.includes(path), path);
  }
  assert.equal(by("README.md").merge, "owner");
  assert.equal(by("apps/mobile/src/lib/time.ts", { stopped: true }).merge, "owner");
  assert.equal(
    by("apps/mobile/src/lib/time.ts", {
      definition: parseDefinition({ ...raw, autonomy: { level: "owner" } }),
    }).merge,
    "owner",
  );
  assert.equal(
    whoMerges({ definition, attempts: accepted(10), paths: [], stopped: false }).merge,
    "owner",
  );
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
    [{ emergency: undefined }, /emergency/],
    [{ name: "../elsewhere" }, /name/],
  ] as const)
    assert.throws(() => parseDefinition({ ...raw, ...change }), message);
});

test("attempts are read from the tracking issue's comments, only from logins that can write to the repo", () => {
  const { at, item, idea } = attempt("accepted");
  const block = (result: string) =>
    `A note.\n\n\`\`\`loop-attempt\n${JSON.stringify({ at, item, idea, result, pr: 7 })}\n\`\`\`\n`;
  const comments = [
    { author_association: "OWNER", body: block("open") },
    { author_association: "NONE", body: block("reverted") },
    { author_association: "CONTRIBUTOR", body: block("reverted") },
    { author_association: "OWNER", body: "Only a note." },
    { author_association: "COLLABORATOR", body: block("accepted").replaceAll("\n", "\r\n") },
  ];
  assert.deepEqual(
    attemptsFromComments(comments).map(({ result }) => result),
    ["open", "accepted"],
  );
  assert.throws(
    () => attemptsFromComments([{ author_association: "OWNER", body: block("great") }]),
    /result/,
  );
});
