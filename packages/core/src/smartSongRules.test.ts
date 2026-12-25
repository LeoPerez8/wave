import assert from "node:assert/strict";
import { test as nodeTest } from "node:test";

import { en } from "./catalogueEn.ts";
import { ptBR } from "./cataloguePtBr.ts";
import {
  madeForYouLine,
  madeForYouPlaylists,
  parseSmartRules,
  smartBitrateChoices,
  smartMinuteChoices,
  smartPlayCountChoices,
  smartPlayWindows,
  smartReleasedRule,
  smartRuleAdded,
  smartRuleOps,
  smartRulesPick,
  smartRuleText,
  smartRuleWith,
  smartSongsWithTypedDates,
  storedSmartRules,
  typedReleaseKey,
  type MadeForYouInputs,
  type SmartPlayCounts,
  type SmartRule,
  type SmartRules,
  type SmartSong,
} from "./index.ts";
import { inZone, zoned } from "./testZone.ts";

// Release date, Duration, File quality and Plays (#2820). Local days around a daylight-saving
// change: New York moved its clocks on 8 March and 1 November 2026.
const NEW_YORK = "America/New_York";
const test = (name: string, run: () => void | Promise<void>) =>
  nodeTest(name, inZone(NEW_YORK, run));

const at = (month: number, day: number, hour = 0, minute = 0, year = 2026) =>
  zoned(NEW_YORK, () => new Date(year, month - 1, day, hour, minute).getTime());

const NOW = at(12, 17, 15);

/** A Library song's light row: a year in the Library, never played, 3 minutes, no date. */
const song = (id: number, over: Partial<SmartSong> = {}): SmartSong => ({
  id,
  addedAt: at(1, 1, 12, 0, 2025),
  recordingKey: `key-${id}`,
  lastCountedAt: null,
  countedBeforeToday: false,
  starredAt: null,
  durationMs: 180_000,
  ...over,
});

const only = (...rules: SmartRule[]): SmartRules => ({ match: "all", rules, limit: null });

/** The ids [rules] pick from [songs], in id order. */
const pick = (rules: SmartRules, songs: readonly SmartSong[], now = NOW) =>
  smartRulesPick(rules, songs, now, () => false)
    .map((one) => one.id)
    .sort((a, b) => a - b);

test("Release date before, after and between years, by the year of the date Wave shows", () => {
  const songs = [
    song(1, { released: "1979-12-31" }),
    song(2, { released: "1980" }),
    song(3, { released: "1989-06" }),
    song(4, { released: "1990-01-01" }),
    // No date at all, or none read: no Release date rule takes it.
    song(5, { released: null }),
    song(6),
  ];
  assert.deepEqual(pick(only({ field: "released", op: "before", value: 1980 }), songs), [1]);
  assert.deepEqual(pick(only({ field: "released", op: "after", value: 1989 }), songs), [4]);
  assert.deepEqual(
    pick(only({ field: "released", op: "between", value: { from: 1980, to: 1989 } }), songs),
    [2, 3],
  );
});

test("Duration more or less than a number of minutes; an unknown length matches neither", () => {
  const songs = [
    song(1, { durationMs: 299_999 }),
    song(2, { durationMs: 300_000 }),
    song(3, { durationMs: 300_001 }),
    song(4, { durationMs: 0 }),
  ];
  assert.deepEqual(pick(only({ field: "duration", op: "moreThan", value: 5 }), songs), [3]);
  assert.deepEqual(pick(only({ field: "duration", op: "lessThan", value: 5 }), songs), [1]);
});

test("File quality lossless, below and from a bitrate; a song with no file here matches none", () => {
  const songs = [
    song(1, { file: { lossless: true, bitrateKbps: 912 } }),
    song(2, { file: { lossless: true, bitrateKbps: null } }),
    song(3, { file: { lossless: false, bitrateKbps: 320 } }),
    song(4, { file: { lossless: false, bitrateKbps: 128 } }),
    // A lossy file whose bitrate isn't known is neither below nor from one.
    song(5, { file: { lossless: false, bitrateKbps: null } }),
    // A missing song, and one whose file wasn't read.
    song(6, { file: null }),
    song(7),
  ];
  assert.deepEqual(pick(only({ field: "quality", op: "lossless", value: null }), songs), [1, 2]);
  assert.deepEqual(pick(only({ field: "quality", op: "below", value: 320 }), songs), [4]);
  // A lossless file is as good as any bitrate.
  assert.deepEqual(pick(only({ field: "quality", op: "from", value: 320 }), songs), [1, 2, 3]);
});

const counts = (over: Partial<SmartPlayCounts>): SmartPlayCounts => ({
  allTime: 0,
  days30: 0,
  days90: 0,
  thisYear: 0,
  ...over,
});

test("Plays more or fewer than a number, over all time, 30 days, 90 days or this year", () => {
  const songs = [
    song(1, { playCounts: counts({ allTime: 40, thisYear: 12, days90: 6, days30: 2 }) }),
    song(2, { playCounts: counts({ allTime: 3, thisYear: 3, days90: 3, days30: 3 }) }),
    song(3, { playCounts: counts({}) }),
    // Counts not read: no Plays rule takes it.
    song(4),
  ];
  const plays = (op: "moreThan" | "lessThan", count: number, window: SmartPlayWindowName) =>
    pick(only({ field: "plays", op, value: { count, window } }), songs);
  assert.deepEqual(plays("moreThan", 10, "allTime"), [1]);
  assert.deepEqual(plays("moreThan", 10, "thisYear"), [1]);
  assert.deepEqual(plays("moreThan", 2, "days90"), [1, 2]);
  assert.deepEqual(plays("moreThan", 2, "days30"), [2]);
  assert.deepEqual(plays("moreThan", 0, "days30"), [1, 2]);
  // A song never played has 0 plays: fewer than any number.
  assert.deepEqual(plays("lessThan", 3, "allTime"), [3]);
  assert.deepEqual(plays("lessThan", 3, "days30"), [1, 3]);
});

type SmartPlayWindowName = "allTime" | "days30" | "days90" | "thisYear";

test("the Plays windows start at local midnight, across daylight saving and the new year", () => {
  // 17 December: 30 days back crosses the change on 1 November, 90 days back is 18 September.
  assert.deepEqual(smartPlayWindows(NOW), {
    days30: at(11, 17),
    days90: at(9, 18),
    thisYear: at(1, 1),
  });
  // On 1 January this year starts that midnight, and 30 days back is last year's 2 December.
  assert.deepEqual(smartPlayWindows(at(1, 1, 0, 5, 2027)), {
    days30: at(12, 2),
    days90: at(10, 3),
    thisYear: at(1, 1, 0, 0, 2027),
  });
  // 31 March: 30 days back is 1 March, before the change on 8 March, still at midnight.
  assert.equal(smartPlayWindows(at(3, 31, 23, 59)).days30, at(3, 1));
  assert.equal(new Date(smartPlayWindows(at(3, 31, 23, 59)).days30).getHours(), 0);
});

test("Release date goes by a date the owner typed, here or from another phone", () => {
  const named = (id: number, title: string, released: string | null) => ({
    ...song(id, { released }),
    title,
    artist: "Night Ferry",
    album: "Harbor",
  });
  const songs = [named(1, "Amber Tide", "2021-03-12"), named(2, "Glass Lamp", "2021-03-12")];
  const typed = {
    [typedReleaseKey({ title: "Amber Tide", artist: "Night Ferry", album: "Harbor" })]: "1984-05",
  };
  const dated = smartSongsWithTypedDates(songs, typed);
  assert.deepEqual(
    dated.map((one) => one.released),
    ["1984-05", "2021-03-12"],
  );
  assert.deepEqual(pick(only({ field: "released", op: "before", value: 1990 }), dated), [1]);
  assert.equal(smartSongsWithTypedDates(songs, {}), songs);
});

test("an edited playlist picks by these rules through Made for you", () => {
  const songs = [
    song(1, { durationMs: 420_000, file: { lossless: true, bitrateKbps: 900 } }),
    song(2, { durationMs: 420_000, file: { lossless: false, bitrateKbps: 128 } }),
    song(3, { durationMs: 120_000, file: { lossless: true, bitrateKbps: 900 } }),
  ];
  const rules: SmartRules = only(
    { field: "duration", op: "moreThan", value: 6 },
    { field: "quality", op: "lossless", value: null },
  );
  const given: MadeForYouInputs<SmartSong> = {
    now: NOW,
    arrived: [],
    listening: [],
    rows: new Map(songs.map((one) => [one.id, one])),
    disliked: () => false,
    dislikedStream: () => false,
    ytMusic: true,
    releases: null,
    chart: null,
    chartCopies: { byVideo: new Map(), byRecording: new Map() },
    smartRules: { "never-played": { kind: "rules", rules } },
    smartSongs: songs,
  };
  const list = madeForYouPlaylists(given).find((one) => one.id === "never-played")!;
  assert.deepEqual(
    list.songs.map((entry) => (entry.source === "library" ? entry.track.id : null)),
    [1],
  );
});

const every: SmartRules = {
  match: "any",
  rules: [
    { field: "released", op: "before", value: 1980 },
    { field: "released", op: "after", value: 2010 },
    { field: "released", op: "between", value: { from: 1980, to: 1989 } },
    { field: "duration", op: "moreThan", value: 5 },
    { field: "duration", op: "lessThan", value: 3 },
    { field: "quality", op: "lossless", value: null },
    { field: "quality", op: "below", value: 256 },
    { field: "quality", op: "from", value: 320 },
    { field: "plays", op: "moreThan", value: { count: 10, window: "days30" } },
    { field: "plays", op: "lessThan", value: { count: 1, window: "allTime" } },
    { field: "plays", op: "moreThan", value: { count: 5, window: "days90" } },
    { field: "plays", op: "lessThan", value: { count: 3, window: "thisYear" } },
  ],
  limit: null,
};

test("these rules round-trip through what's stored; values this Wave doesn't know read as newer", () => {
  const text = storedSmartRules("never-played", { kind: "rules", rules: every });
  assert.deepEqual(parseSmartRules(text), { kind: "rules", rules: every });
  const unknown = [
    { field: "released", op: "before", value: 85 },
    { field: "released", op: "between", value: { from: 1990, to: 1980 } },
    { field: "released", op: "between", value: 1980 },
    { field: "released", op: "on", value: 1980 },
    { field: "duration", op: "moreThan", value: 0 },
    { field: "duration", op: "lessThan", value: 2.5 },
    { field: "quality", op: "lossless", value: 320 },
    { field: "quality", op: "below", value: "256" },
    { field: "plays", op: "moreThan", value: { count: -1, window: "allTime" } },
    { field: "plays", op: "moreThan", value: { count: 3, window: "lastWeek" } },
    { field: "plays", op: "moreThan", value: { count: 3, window: "allTime", skips: true } },
  ];
  for (const rule of unknown) {
    const stored = JSON.stringify({ version: 1, match: "all", rules: [rule], limit: null });
    assert.deepEqual(parseSmartRules(stored), { kind: "newer", stored }, stored);
  }
});

const nbsp = (text: string) => text.replaceAll("\u00a0", " ");

test("each rule's row reads as its field and value, in both languages", () => {
  const read = (strings: typeof en) =>
    every.rules.map((rule) => {
      const text = smartRuleText(rule, strings);
      return nbsp(`${text.field}: ${text.value}`);
    });
  assert.deepEqual(read(en), [
    "Release date: before 1980",
    "Release date: after 2010",
    "Release date: from 1980 to 1989",
    "Duration: more than 5 min",
    "Duration: less than 3 min",
    "File quality: lossless",
    "File quality: below 256 kbps",
    "File quality: from 320 kbps",
    "Plays: more than 10 times in the last 30 days",
    "Plays: fewer than 1 time",
    "Plays: more than 5 times in the last 90 days",
    "Plays: fewer than 3 times this year",
  ]);
  assert.deepEqual(read(ptBR), [
    "Data de lançamento: antes de 1980",
    "Data de lançamento: depois de 2010",
    "Data de lançamento: de 1980 a 1989",
    "Duração: mais de 5 min",
    "Duração: menos de 3 min",
    "Qualidade do arquivo: sem perdas",
    "Qualidade do arquivo: abaixo de 256 kbps",
    "Qualidade do arquivo: a partir de 320 kbps",
    "Reproduções: mais de 10 vezes nos últimos 30 dias",
    "Reproduções: menos de 1 vez",
    "Reproduções: mais de 5 vezes nos últimos 90 dias",
    "Reproduções: menos de 3 vezes neste ano",
  ]);
});

test("the ✦ line names these rules in both languages", () => {
  const line = (strings: typeof en, ...rules: SmartRule[]) =>
    nbsp(
      madeForYouLine("never-played", strings, NOW, {
        kind: "rules",
        rules: { match: "all", rules, limit: null },
      }) ?? "",
    );
  const released = { field: "released", op: "between", value: { from: 1980, to: 1989 } } as const;
  const plays = {
    field: "plays",
    op: "moreThan",
    value: { count: 10, window: "thisYear" },
  } as const;
  const lossless = { field: "quality", op: "lossless", value: null } as const;
  const short = { field: "duration", op: "lessThan", value: 3 } as const;
  assert.equal(
    line(en, released, plays),
    "Released from 1980 to 1989 · played more than 10 times this year",
  );
  assert.equal(
    line(ptBR, released, plays),
    "Lançada de 1980 a 1989 · tocada mais de 10 vezes neste ano",
  );
  assert.equal(line(en, lossless, short), "Lossless · shorter than 3 min");
  assert.equal(line(ptBR, lossless, short), "Sem perdas · com menos de 3 min");
  assert.equal(
    line(
      en,
      { field: "released", op: "after", value: 2010 },
      { field: "duration", op: "moreThan", value: 6 },
    ),
    "Released after 2010 · longer than 6 min",
  );
  assert.equal(
    line(
      ptBR,
      { field: "released", op: "before", value: 1980 },
      { field: "quality", op: "from", value: 320 },
    ),
    "Lançada antes de 1980 · a partir de 320 kbps",
  );
  assert.equal(
    line(ptBR, { field: "plays", op: "lessThan", value: { count: 1, window: "days90" } }),
    "Tocada menos de 1 vez nos últimos 90 dias",
  );
  assert.equal(line(en, { field: "quality", op: "below", value: 192 }), "Below 192 kbps");
});

test("the value cards: each field's operators, its rule as added, and its choices", () => {
  assert.deepEqual(smartRuleOps("released"), ["before", "after", "between"]);
  assert.deepEqual(smartRuleOps("duration"), ["moreThan", "lessThan"]);
  assert.deepEqual(smartRuleOps("quality"), ["lossless", "below", "from"]);
  assert.deepEqual(smartRuleOps("plays"), ["moreThan", "lessThan"]);
  assert.deepEqual(smartRuleAdded("released"), { field: "released", op: "before", value: 2000 });
  assert.deepEqual(smartRuleAdded("duration"), { field: "duration", op: "moreThan", value: 5 });
  assert.deepEqual(smartRuleAdded("quality"), { field: "quality", op: "lossless", value: null });
  assert.deepEqual(smartRuleAdded("plays"), {
    field: "plays",
    op: "lessThan",
    value: { count: 5, window: "allTime" },
  });
  // Switching operators keeps what it can of the value.
  const before = { field: "released", op: "before", value: 1985 } as const;
  assert.deepEqual(smartRuleWith(before, "between").value, { from: 1985, to: 1994 });
  assert.deepEqual(smartRuleWith(smartRuleWith(before, "between"), "after").value, 1985);
  const lossless = { field: "quality", op: "lossless", value: null } as const;
  assert.deepEqual(smartRuleWith(lossless, "from"), { field: "quality", op: "from", value: 256 });
  assert.deepEqual(smartRuleWith(lossless, "below", 192), {
    field: "quality",
    op: "below",
    value: 192,
  });
  assert.deepEqual(smartRuleWith(smartRuleWith(lossless, "below", 192), "lossless").value, null);
  const plays = { field: "plays", op: "lessThan", value: { count: 5, window: "allTime" } } as const;
  assert.deepEqual(smartRuleWith(plays, "moreThan", { count: 10, window: "days30" }).value, {
    count: 10,
    window: "days30",
  });
  // A value this field doesn't take keeps the one it had.
  assert.deepEqual(smartRuleWith(plays, "moreThan", 10).value, { count: 5, window: "allTime" });
  // Choices, the rule's own in its place.
  assert.deepEqual(smartMinuteChoices(5), [2, 3, 4, 5, 6, 8, 10, 15]);
  assert.deepEqual(smartMinuteChoices(7), [2, 3, 4, 5, 6, 7, 8, 10, 15]);
  assert.deepEqual(smartBitrateChoices(160), [128, 160, 192, 256, 320]);
  assert.deepEqual(smartPlayCountChoices("moreThan", 5), [0, 1, 3, 5, 10, 25, 50, 100]);
  assert.deepEqual(smartPlayCountChoices("lessThan", 2), [1, 2, 3, 5, 10, 25, 50, 100]);
  assert.equal(nbsp(ptBR.smartRules.song.minutes(5)), "5 min");
  assert.equal(ptBR.smartRules.song.windows.days30, "Últimos 30 dias");
});

test("Release date's card makes its rule from typed years, in either order", () => {
  assert.deepEqual(smartReleasedRule("before", " 1985 ", ""), {
    field: "released",
    op: "before",
    value: 1985,
  });
  assert.deepEqual(smartReleasedRule("between", "1999", "1990"), {
    field: "released",
    op: "between",
    value: { from: 1990, to: 1999 },
  });
  assert.equal(smartReleasedRule("after", "85", ""), null);
  assert.equal(smartReleasedRule("after", "", ""), null);
  assert.equal(smartReleasedRule("between", "1990", ""), null);
  assert.equal(smartReleasedRule("before", "0999", ""), null);
});
