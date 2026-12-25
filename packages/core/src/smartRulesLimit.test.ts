import assert from "node:assert/strict";
import { test as nodeTest } from "node:test";

import { en } from "./catalogueEn.ts";
import { ptBR } from "./cataloguePtBr.ts";
import {
  madeForYouPlaylists,
  parseSmartRules,
  smartLimitCountChoices,
  smartLimitKeepChoices,
  smartLimitText,
  smartLimitWith,
  smartRulesNowLine,
  smartRulesPick,
  smartRulesPreview,
  type MadeForYouInputs,
  type SmartKeep,
  type SmartRules,
  type SmartSong,
} from "./index.ts";
import { inZone, zoned } from "./testZone.ts";

// The limit of a smart playlist's rules (#2818): how many songs, which stay, and their order.
const NEW_YORK = "America/New_York";
const test = (name: string, run: () => void | Promise<void>) =>
  nodeTest(name, inZone(NEW_YORK, run));

const at = (month: number, day: number, hour = 0, minute = 0, year = 2026) =>
  zoned(NEW_YORK, () => new Date(year, month - 1, day, hour, minute).getTime());

const NOW = at(12, 17, 15);

/** A Library song's light row: added a year back, never played, no star, 3 minutes. */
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

/** Every song that isn't a favorite, kept by [keep] up to [count]. */
const limited = (count: number, keep: SmartKeep): SmartRules => ({
  match: "all",
  rules: [{ field: "favorite", op: "isNot", value: null }],
  limit: { count, keep },
});

const pick = (rules: SmartRules, songs: readonly SmartSong[], now = NOW) =>
  smartRulesPick(rules, songs, now, () => false).map((one) => one.id);

/**
 * Played [plays] times, the last a month back. The windows read 0, so an order that read them
 * rather than the all-time count would tie every song.
 */
const played = (id: number, plays: number, over: Partial<SmartSong> = {}) =>
  song(id, {
    playCounts: { allTime: plays, days30: 0, days90: 0, thisYear: 0 },
    lastCountedAt: at(11, 17),
    countedBeforeToday: true,
    ...over,
  });

test("Most played keeps the songs with the most counted plays, ties newest added then id", () => {
  const songs = [
    played(1, 3),
    played(2, 12),
    song(3),
    played(4, 7, { addedAt: at(3, 1) }),
    played(5, 7, { addedAt: at(6, 1) }),
    played(6, 7, { addedAt: at(6, 1) }),
  ];
  assert.deepEqual(pick(limited(4, "mostPlayed"), songs), [2, 5, 6, 4]);
});

test("Least played keeps the songs played least, a never-played song first", () => {
  const songs = [played(1, 3), played(2, 1), song(3, { addedAt: at(2, 1) }), played(4, 1), song(5)];
  assert.deepEqual(pick(limited(4, "leastPlayed"), songs), [3, 5, 2, 4]);
});

test("a limit keeping the most or least played is this Wave's rules, not a newer Wave's", () => {
  for (const keep of ["mostPlayed", "leastPlayed"] as const) {
    const rules = limited(25, keep);
    assert.deepEqual(parseSmartRules(JSON.stringify({ version: 1, ...rules })), {
      kind: "rules",
      rules,
    });
  }
});

/** Made for you's inputs with [songs] as the Library's light rows and [rules] for [id]. */
const inputs = (
  songs: readonly SmartSong[],
  id: "forgotten-favorites" | "just-arrived" | "never-played",
  rules: SmartRules,
  now = NOW,
): MadeForYouInputs<SmartSong> => ({
  now,
  arrived: [],
  listening: [],
  rows: new Map(songs.map((one) => [one.id, one])),
  disliked: () => false,
  dislikedStream: () => false,
  ytMusic: true,
  releases: null,
  chart: null,
  chartCopies: { byVideo: new Map(), byRecording: new Map() },
  smartRules: { [id]: { kind: "rules", rules } },
  smartSongs: songs,
});

const listed = (given: MadeForYouInputs<SmartSong>, id: string) =>
  madeForYouPlaylists(given)
    .find((list) => list.id === id)!
    .songs.map((entry) => (entry.source === "library" ? entry.track.id : null));

test("Home, the page and the car list the kept songs in the limit's order", () => {
  const songs = [played(1, 2), played(2, 9), played(3, 5), song(4)];
  const rules = limited(3, "mostPlayed");
  assert.deepEqual(listed(inputs(songs, "just-arrived", rules), "just-arrived"), [2, 3, 1]);
  const least = limited(3, "leastPlayed");
  assert.deepEqual(listed(inputs(songs, "just-arrived", least), "just-arrived"), [4, 1, 3]);
});

test("Random through a limit holds for the local day and matches on two phones", () => {
  const rules = limited(10, "random");
  const phone = Array.from({ length: 60 }, (_, index) => played(index + 1, index % 4));
  // The other phone: the same recordings under other ids, read in another order.
  const other = phone.map((one) => ({ ...one, id: one.id + 500 })).reverse();
  const keys = (picked: readonly (number | null)[], from: readonly SmartSong[]) =>
    picked.map((id) => from.find((one) => one.id === id)!.recordingKey);
  const morning = listed(
    inputs(phone, "forgotten-favorites", rules, at(12, 17, 7)),
    "forgotten-favorites",
  );
  assert.equal(morning.length, 10);
  const night = listed(
    inputs(phone, "forgotten-favorites", rules, at(12, 17, 23, 58)),
    "forgotten-favorites",
  );
  assert.deepEqual(night, morning);
  const otherMorning = listed(
    inputs(other, "forgotten-favorites", rules, at(12, 17, 7)),
    "forgotten-favorites",
  );
  assert.deepEqual(keys(otherMorning, other), keys(morning, phone));
  const tomorrow = listed(
    inputs(phone, "forgotten-favorites", rules, at(12, 18, 7)),
    "forgotten-favorites",
  );
  assert.notDeepEqual(tomorrow, morning);
});

test("with no limit every match stays, newest added first, then id", () => {
  const songs = [
    played(1, 9, { addedAt: at(3, 1) }),
    played(2, 1, { addedAt: at(6, 1) }),
    song(3, { addedAt: at(6, 1) }),
  ];
  const rules: SmartRules = { ...limited(1, "mostPlayed"), limit: null };
  assert.deepEqual(pick(rules, songs), [2, 3, 1]);
});

test("the live count follows the limit: the kept songs and their length", () => {
  const songs = Array.from({ length: 38 }, (_, index) =>
    played(index + 1, index, { durationMs: index < 30 ? 200_000 : 400_000 }),
  );
  const most = smartRulesPreview(limited(25, "mostPlayed"), songs, NOW, () => false);
  // The 25 most played are songs 14 to 38: 17 of 200 s and 8 of 400 s.
  assert.deepEqual(most, { count: 25, durationMs: 17 * 200_000 + 8 * 400_000 });
  assert.equal(smartRulesNowLine(most, ptBR), "Agora: 25 músicas · 1 h 50 min");
  const all = smartRulesPreview(
    { ...limited(25, "mostPlayed"), limit: null },
    songs,
    NOW,
    () => false,
  );
  assert.equal(all.count, 38);
  assert.equal(smartRulesPreview(limited(250, "random"), songs, NOW, () => false).count, 38);
});

test("the limit card offers no limit, 25, 50, 100 and 250, and which songs stay", () => {
  assert.deepEqual(smartLimitCountChoices(null), [null, 25, 50, 100, 250]);
  assert.deepEqual(smartLimitCountChoices({ count: 50, keep: "random" }), [null, 25, 50, 100, 250]);
  // A count set elsewhere goes in its place.
  assert.deepEqual(smartLimitCountChoices({ count: 30, keep: "random" }), [
    null,
    25,
    30,
    50,
    100,
    250,
  ]);
  assert.deepEqual(smartLimitKeepChoices(), [
    "mostPlayed",
    "leastPlayed",
    "newestAdded",
    "playedLongestAgo",
    "random",
  ]);
  assert.deepEqual(
    smartLimitKeepChoices().map((keep) => ptBR.smartRules.keep[keep]),
    [
      "Mais tocadas",
      "Menos tocadas",
      "Adicionadas mais recentemente",
      "Tocadas há mais tempo",
      "Aleatórias",
    ],
  );
  assert.deepEqual(
    smartLimitKeepChoices().map((keep) => en.smartRules.keep[keep]),
    ["Most played", "Least played", "Most recently added", "Played longest ago", "Random"],
  );
});

test("choosing a count keeps which songs stay; from no limit, the newest added stay", () => {
  const forgotten = { count: 50, keep: "playedLongestAgo" } as const;
  assert.deepEqual(smartLimitWith(forgotten, { count: 100 }), {
    count: 100,
    keep: "playedLongestAgo",
  });
  assert.deepEqual(smartLimitWith(forgotten, { keep: "mostPlayed" }), {
    count: 50,
    keep: "mostPlayed",
  });
  assert.equal(smartLimitWith(forgotten, { count: null }), null);
  assert.deepEqual(smartLimitWith(null, { count: 25 }), { count: 25, keep: "newestAdded" });
  // Which songs stay means nothing without a limit.
  assert.equal(smartLimitWith(null, { keep: "random" }), null);
});

test("the limit row and the card's texts in both languages", () => {
  assert.equal(smartLimitText({ count: 25, keep: "mostPlayed" }, ptBR), "25 · Mais tocadas");
  assert.equal(smartLimitText({ count: 250, keep: "leastPlayed" }, en), "250 · Least played");
  assert.equal(ptBR.smartRules.keepLead, "Ficam as");
  assert.equal(en.smartRules.keepLead, "Keep the");
  assert.equal(ptBR.smartRules.limitCount(100), "100");
  assert.equal(en.smartRules.limitCount(100), "100");
});
