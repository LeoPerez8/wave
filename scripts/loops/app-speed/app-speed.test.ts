import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { COUNTED_KIND_NAMES } from "../../../packages/core/src/interactions.ts";
import {
  speedSummaryLine,
  type TimingKind,
  type TimingWindow,
} from "../../../packages/core/src/timing.ts";
import { decideRound } from "../decide.ts";
import { parseDefinition, parseReport, type Round } from "../format.ts";
import {
  AT_LEAST_30,
  CONDITIONS,
  inventoryOf,
  ON_EMULATOR,
  speedReport,
  TIMED,
  UNTIMED_SCREENS,
} from "./report.ts";
import { screensOf } from "./screens.ts";
import { summariesIn, type Summary, type Upload } from "./summaries.ts";

const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), "utf8");
const definition = parseDefinition(JSON.parse(read("scripts/loops/app-speed/definition.json")));
const kinds = Object.keys(TIMED) as TimingKind[];

const LATER = "phones already time it; it needs more use on more phones";
const NOW = Date.parse("2026-04-11T00:00:00Z");
const screens = screensOf([
  "_layout.tsx",
  "+not-found.tsx",
  "dev/glass.tsx",
  "(tabs)/_layout.tsx",
  "(tabs)/index.tsx",
  "(tabs)/albums/index.tsx",
  "(tabs)/albums/artist/[id].tsx",
  "library/artist/[id].tsx",
  "library/[section].tsx",
  "library/stats/index.tsx",
]);

/** An upload as a phone sends it, its summary written by the app's own code. */
const upload = (
  account: string,
  window: Partial<TimingWindow>,
  { model = "samsung SM-S999X", at = "2026-04-10T10:00:00.000Z" } = {},
): Upload => {
  const line = speedSummaryLine({
    since: NOW,
    version: "9.9.9-ti",
    commit: "abc1234",
    taps: [],
    screens: [],
    ...window,
  });
  assert.ok(line !== null);
  const head = `Wave 9.9.9-ti (build 1, main @ abc1234)\nAndroid 15 (API 35)\nPhone: ${model}`;
  return { account, text: `${head}\n\n${at} I app: Invented\n${at} I WaveTiming: ${line}\n` };
};
const times = <T>(count: number, value: T): T[] => Array.from({ length: count }, () => value);
const tab = (firstFrameMs: number) => ({
  kind: "tab" as const,
  screen: "/",
  firstFrameMs,
  jsFirstFrameMs: 999,
  responseMs: 888,
});
const report = (uploads: readonly Upload[]) =>
  parseReport(
    speedReport({
      summaries: summariesIn(uploads),
      screens,
      inventory: definition.inventory,
      now: NOW,
    }),
  );
const itemOf = (uploads: readonly Upload[], name: string) => {
  const item = report(uploads).items.find((one) => one.name === name);
  assert.ok(item !== undefined, name);
  return item;
};
const valueOf = (uploads: readonly Upload[], name: string) => {
  const item = itemOf(uploads, name);
  assert.ok(item.value !== null, name);
  return item;
};

test("every kind the app can write is read back, timed or counted", () => {
  const measurements = kinds.map((kind) => ({
    kind,
    screen: "Now Playing",
    responseMs: 1200,
    ...(kind === "choiceCard" ? {} : { firstFrameMs: 40, jsFirstFrameMs: 70 }),
  }));
  const interactions = Object.keys(COUNTED_KIND_NAMES).map((kind) => ({
    kind: kind as keyof typeof COUNTED_KIND_NAMES,
    screen: "/library/artist/[id]",
    count: 2,
  }));
  const [summary] = summariesIn([upload("a", { measurements, interactions })]);
  assert.deepEqual(
    summary?.kinds,
    kinds.map((kind) => {
      const ms = kind === "choiceCard" ? 1200 : 40;
      return { name: TIMED[kind], count: 1, median: ms, p90: ms };
    }),
  );
  assert.deepEqual(
    new Set(summary?.uses?.map(({ kind, screen, count }) => `${kind}|${screen}|${count}`)),
    new Set([
      ...kinds.map((kind) => `${TIMED[kind]}|Now Playing|1`),
      ...Object.values(COUNTED_KIND_NAMES).map((name) => `${name}|/library/artist/[id]|2`),
    ]),
  );
});

test("a first frame only some taps have is still read", () => {
  const measurements = [tab(40), tab(60), { kind: "tab" as const, screen: "/", responseMs: 5 }];
  const [summary] = summariesIn([upload("a", { measurements })]);
  assert.deepEqual(summary?.kinds, [{ name: "tab", count: 2, median: 50, p90: 60 }]);
});

test("a tap with only a response isn't judged by the first frame's budget", () => {
  const measurements = times(3, { kind: "tab" as const, screen: "/", responseMs: 90 });
  assert.equal(itemOf([upload("a", { measurements })], "tab").value, null);
});

test("a summary older than the window doesn't count, whenever it was uploaded", () => {
  const old = upload("a", { measurements: [tab(40)] }, { at: "2026-01-01T00:00:00.000Z" });
  assert.equal(summariesIn([old], NOW - 14 * 86_400_000).length, 0);
});

test("only a page the tabs repeat is shared, and a fixed name comes before the rest", () => {
  const more = screensOf([
    "library/stats.tsx",
    "settings/stats.tsx",
    "a/[...rest].tsx",
    "a/[id].tsx",
  ]);
  assert.equal(more.of("/settings/stats"), "/settings/stats");
  assert.equal(more.of("/a/1"), "/a/[id]");
  assert.equal(more.of("/a/1/2"), "/a/[...rest]");
});

test("a summary from before every interaction was counted says nothing of use", () => {
  const [summary] = summariesIn([upload("a", { measurements: [tab(40)] })]);
  assert.equal(summary?.uses, null);
});

test("the same line in two uploads counts once, and another person's counts apart", () => {
  const one = upload("a", { measurements: [tab(40)] });
  assert.equal(summariesIn([one, one, { ...one, account: "b" }]).length, 2);
});

test("a page the tabs repeat is one screen, and layouts and dev pages are none", () => {
  assert.deepEqual(screens.all, [
    "/",
    "/albums",
    "/library/[section]",
    "/library/artist/[id]",
    "/library/stats",
  ]);
  assert.equal(screens.of("/albums/artist/42"), "/library/artist/[id]");
  assert.equal(screens.of("/albums/artist/[id]"), "/library/artist/[id]");
  assert.equal(screens.of("/library/stats"), "/library/stats");
  assert.equal(screens.of("/library/favorites"), "/library/[section]");
  assert.equal(screens.of("/gone/for/good"), null);
});

test("the app's own router is read, and a new screen shows up without an edit", () => {
  const files = readdirSync(new URL("../../../apps/mobile/src/app", import.meta.url), {
    recursive: true,
    encoding: "utf8",
  }).filter((file) => file.endsWith(".tsx"));
  const before = screensOf(files);
  assert.ok(before.all.includes("/library/artist/[id]") && before.all.includes("/search"));
  const after = screensOf([...files, "invented.tsx"]);
  const { items } = parseReport(
    speedReport({
      summaries: summariesIn([upload("a", { measurements: [tab(40)] })]),
      screens: after,
      inventory: definition.inventory,
      now: NOW,
    }),
  );
  assert.deepEqual(
    items.find(({ name }) => name === "screen /invented"),
    { name: "screen /invented", value: null, weight: 1, later: LATER },
  );
});

test("each phone has the same say, however much it is used", () => {
  const heavy = upload("a", { measurements: times(900, tab(500)) });
  const light = ["b", "c", "d"].map((account) =>
    upload(account, { measurements: times(10, tab(50)) }),
  );
  // One phone in four is slow, so the slowest tenth is that phone's.
  assert.equal(valueOf([heavy, ...light], "tab").value, 1000);
  // One in twenty isn't, though most of the taps are its own.
  const many = Array.from({ length: 19 }, (_, at) =>
    upload(`light ${at}`, { measurements: times(10, tab(50)) }),
  );
  assert.equal(valueOf([heavy, ...many], "tab").value, 100);
});

test("a phone with one or two timings doesn't count as another phone", () => {
  const phones = ["a", "b"].map((account) => upload(account, { measurements: times(30, tab(50)) }));
  const barely = upload("c", { measurements: times(2, tab(5000)) });
  const item = valueOf([...phones, barely], "tab");
  assert.equal(item.samples, 60);
  assert.equal(item.value, 100);
  assert.deepEqual(item.conditions, []);
});

test("an item is covered only with enough phones, a slower one among them", () => {
  const phones = (models: readonly string[]) =>
    models.map((model, at) => upload(`${at}`, { measurements: times(30, tab(50)) }, { model }));
  const uncovered = (models: readonly string[]) => {
    const round = decideRound({
      definition,
      report: speedReport({
        summaries: summariesIn(phones(models)),
        screens,
        inventory: definition.inventory,
        now: NOW,
      }),
      history: { read: [], damaged: [] },
      attempts: { read: [], damaged: [] },
      merged: new Set(),
      stopped: false,
      now: new Date(NOW).toISOString(),
    });
    return round.uncovered.find(({ name }) => name === "tab")?.why;
  };
  const fast = "samsung SM-S999X";
  const slow = "samsung SM-A999X";
  assert.equal(uncovered([fast, slow]), `not measured on 3 phones; ${LATER}`);
  assert.equal(uncovered([fast, fast, fast]), `not measured on a slower phone; ${LATER}`);
  assert.equal(uncovered([fast, fast, slow]), undefined);
});

test("what only the emulator measures isn't covered, and the notes say so", () => {
  const uploads = [
    upload("a", {
      measurements: times(100, tab(50)),
      interactions: [{ kind: "scroll", screen: "/albums/artist/[id]", count: 300 }],
    }),
  ];
  assert.equal(itemOf(uploads, "scroll").value, null);
  const { metrics, notes } = report(uploads);
  assert.equal(metrics["timedPercentOfUse"], 25);
  assert.equal(metrics["emulatorOnlyPercentOfUse"], 75);
  assert.ok(notes.includes("Not timed: scroll, 75% of use: /library/artist/[id] 100%"));
  assert.ok(notes[0]?.includes("Too few phones: the weights need 3"));
  const scenarios = read("scripts/perf/scenarios.ts");
  for (const name of Object.values(ON_EMULATOR).flat())
    assert.ok(scenarios.includes(`name: "${name}"`), `perf.ts has no scenario ${name}`);
});

test("a round covers what no phone times, never what only needs more use", () => {
  const night = (
    at: string,
    uploads: readonly Upload[],
    history: readonly Round[],
    pages = screens,
  ) =>
    decideRound({
      definition,
      report: speedReport({
        summaries: summariesIn(uploads),
        screens: pages,
        inventory: definition.inventory,
        now: NOW,
      }),
      history: { read: history, damaged: [] },
      attempts: { read: [], damaged: [] },
      merged: new Set(),
      stopped: false,
      now: at,
    });
  const phones = (tabs: number) =>
    ["SM-S999X", "SM-S999X", "SM-A999X"].map((model, at) =>
      upload(`${at}`, { measurements: times(tabs, tab(50)) }, { model: `samsung ${model}` }),
    );
  const first = night("2026-04-11T00:00:00Z", phones(30), []);
  assert.equal(first.action, "cover");
  assert.equal(first.item, "scroll");
  // Tabs lost their coverage for want of use, so the next round still takes the scroll.
  const second = night("2026-04-12T00:00:00Z", phones(3), [first]);
  assert.ok(second.coverage < first.coverage);
  assert.ok(second.uncovered.find(({ name }) => name === "tab")?.why.endsWith(LATER));
  assert.equal(second.item, "scroll");
  // A screen the app gained lowers coverage too, and only its line in the inventory is missing.
  const more = night("2026-04-12T00:00:00Z", phones(30), [first], screensOf(["invented.tsx"]));
  assert.ok(more.coverage < first.coverage);
  assert.ok(more.uncovered.find(({ name }) => name === "screen /invented")?.why.endsWith(LATER));
  assert.equal(more.item, "scroll");
});

test("a page that never says its content shows isn't waiting for more use", () => {
  const app = "apps/mobile/src/app";
  for (const screen of UNTIMED_SCREENS) {
    const page = [`${app}${screen}.tsx`, `${app}${screen}/index.tsx`].find((path) =>
      existsSync(new URL(`../../../${path}`, import.meta.url)),
    );
    assert.ok(page !== undefined, `${screen} is gone from the app`);
    assert.ok(!read(page).includes("useScreenContent"), `${screen} is timed now`);
  }
  const { items } = parseReport(
    speedReport({
      summaries: summariesIn([upload("a", { measurements: [tab(40)] })]),
      screens: screensOf(UNTIMED_SCREENS.map((screen) => `${screen.slice(1)}.tsx`)),
      inventory: definition.inventory,
      now: NOW,
    }),
  );
  for (const screen of UNTIMED_SCREENS)
    assert.equal(items.find(({ name }) => name === `screen ${screen}`)?.later, null);
});

test("a screen is judged by its content, from a route with any id", () => {
  const content = (route: string) =>
    upload("a", {
      measurements: [tab(50)],
      screens: times(4, { route, firstFrameMs: 10, contentMs: 800, missedFrames: 0 }),
    });
  const uploads = [content("/albums/artist/7"), content("/library/artist/8")];
  // Two summaries of one phone, under the three it needs.
  assert.equal(itemOf(uploads, "screen /library/artist/[id]").value, null);
  const item = valueOf([...uploads, content("/library/artist/9")], "screen /library/artist/[id]");
  assert.equal(item.value, 200);
});

test("a phone's clock ahead of this one doesn't make its numbers unreliable", () => {
  const item = valueOf(
    [upload("a", { measurements: times(3, tab(50)) }, { at: "2026-04-12T00:00:00.000Z" })],
    "tab",
  );
  assert.equal(item.measuredAt, new Date(NOW).toISOString());
});

test("weights are each phone's share of use, and launch, import and sound have a floor", () => {
  const phone = (account: string, tabs: number, scrolls: number) =>
    upload(account, {
      measurements: times(tabs, tab(50)),
      interactions: [{ kind: "scroll", screen: "/library/artist/[id]", count: scrolls }],
    });
  // 20% and 60% tabs, though the second phone was used ten times as much. The third is too little.
  const summaries = summariesIn([phone("a", 20, 80), phone("b", 600, 400), phone("c", 1, 9)]);
  const weights = new Map(
    inventoryOf(summaries, screens).map(({ name, weight }) => [name, weight]),
  );
  assert.equal(weights.get("tab"), 400);
  assert.equal(weights.get("scroll"), 600);
  assert.equal(weights.get("skip"), 1);
  for (const name of AT_LEAST_30) assert.equal(weights.get(name), 30);
  // The openings' 400, split by where the use was.
  assert.equal(weights.get("screen /"), 160);
  assert.equal(weights.get("screen /library/artist/[id]"), 240);
  assert.equal(weights.get("screen /library/stats"), 1);
});

test("the definition has every interaction, and its conditions are the report's", () => {
  const names = new Set(definition.inventory.map(({ name }) => name));
  for (const name of [...Object.values(TIMED), ...Object.values(COUNTED_KIND_NAMES)])
    assert.ok(names.has(name), `${name} isn't in the inventory`);
  for (const name of AT_LEAST_30)
    assert.ok((definition.inventory.find((item) => item.name === name)?.weight ?? 0) >= 30, name);
  assert.deepEqual(definition.coverage.conditions, CONDITIONS);
  assert.equal(definition.observing, false);
});

test("no log in the window is a failed measurement, and nothing in a report names a person", () => {
  const none: readonly Summary[] = [];
  const given = { summaries: none, screens, inventory: definition.inventory, now: NOW };
  assert.notEqual(parseReport(speedReport(given)).failed, null);
  const text = JSON.stringify(report([upload("account-of-somebody", { measurements: [tab(5)] })]));
  assert.ok(!text.includes("somebody") && !text.includes("SM-S999X"));
});
