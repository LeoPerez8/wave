import assert from "node:assert/strict";
import { test as nodeTest } from "node:test";

import { en } from "./catalogueEn.ts";
import { ptBR } from "./cataloguePtBr.ts";
import {
  isSmartRulesId,
  madeForYouLine,
  madeForYouPlaylists,
  madeForYouReadsListening,
  madeForYouSongsToRead,
  parseSmartRules,
  smartRulesOriginal,
  smartLimitText,
  smartPeriodChoices,
  smartRuleAdded,
  smartRuleFieldGroups,
  smartRuleOps,
  smartRulesNowLine,
  smartRulesPick,
  smartRulesPreview,
  smartRuleText,
  smartRuleWith,
  smartRulesSaveable,
  storedSmartRules,
  SYNCED_VALUE_MAX,
  type MadeForYouInputs,
  type MadeForYouPlaylist,
  type SmartRules,
  type SmartRulesId,
  type SmartSong,
  type StoredSmartRules,
} from "./index.ts";
import { inZone, zoned } from "./testZone.ts";

// Local days around a daylight-saving change: New York moved its clocks on 8 March 2026.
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

const rowsOf = (songs: readonly SmartSong[]) => new Map(songs.map((one) => [one.id, one]));

const inputs = (
  songs: readonly SmartSong[],
  rules: Partial<Record<SmartRulesId, StoredSmartRules>>,
  over: Partial<MadeForYouInputs<SmartSong>> = {},
): MadeForYouInputs<SmartSong> => ({
  now: NOW,
  arrived: [],
  listening: [],
  rows: rowsOf(songs),
  disliked: () => false,
  dislikedStream: () => false,
  ytMusic: true,
  releases: null,
  chart: null,
  chartCopies: { byVideo: new Map(), byRecording: new Map() },
  smartRules: rules,
  smartSongs: songs,
  ...over,
});

const edited = (rules: SmartRules): StoredSmartRules => ({ kind: "rules", rules });

const playlist = (id: SmartRulesId, given: MadeForYouInputs<SmartSong>) =>
  madeForYouPlaylists(given).find((list) => list.id === id)!;

const ids = (list: MadeForYouPlaylist<SmartSong>) =>
  list.songs.map((entry) => (entry.source === "library" ? entry.track.id : null));

test("Forgotten favorites follows the owner's rules: 3 months instead of 6", () => {
  const songs = [
    song(1, { starredAt: at(1, 1), lastCountedAt: at(8, 1) }),
    song(2, { starredAt: at(1, 1), lastCountedAt: at(9, 17, 23, 59) }),
    song(3, { starredAt: at(1, 1), lastCountedAt: at(9, 18) }),
    song(4, { lastCountedAt: at(8, 1) }),
  ];
  const rules: SmartRules = {
    ...smartRulesOriginal("forgotten-favorites"),
    rules: [
      { field: "favorite", op: "is", value: null },
      { field: "lastPlayed", op: "moreThan", value: { count: 3, unit: "month" } },
    ],
  };
  const list = playlist(
    "forgotten-favorites",
    inputs(songs, { "forgotten-favorites": edited(rules) }),
  );
  assert.equal(list.status, "ready");
  assert.deepEqual(ids(list), [1, 2]);
});

test("rules stored as text read back as they were", () => {
  const rules = smartRulesOriginal("forgotten-favorites");
  assert.deepEqual(parseSmartRules(JSON.stringify({ version: 1, ...rules })), edited(rules));
});

/** The same Library as the phase 1 reads give it, and as the owner's rules read it. */
const phaseOneInputs = (songs: readonly SmartSong[], now = NOW): MadeForYouInputs<SmartSong> =>
  inputs(songs, {}, { now, arrived: songs, listening: songs, smartSongs: undefined });

/** A Library of 300 songs with every kind of listening: favorites, plays, today's, never. */
const varied = (now: number): SmartSong[] =>
  Array.from({ length: 300 }, (_, index) => {
    const day = 86_400_000;
    const played = index % 5 === 0 ? null : now - ((index * 7919) % 900) * day;
    return song(index + 1, {
      addedAt: now - ((index * 104_729) % 400) * day - index,
      recordingKey: index % 17 === 0 ? null : `rec-${index}`,
      lastCountedAt: index % 23 === 0 ? now - 3_600_000 : played,
      countedBeforeToday: index % 23 === 0 ? index % 2 === 0 : played !== null,
      starredAt: index % 3 === 0 ? now - ((index * 31) % 500) * day : null,
    });
  });

test("each original rule set picks exactly phase 1's songs, in phase 1's order", () => {
  const noDislike = () => false;
  const disliked = (one: { id: number }) => one.id % 4 === 0;
  for (const now of [NOW, at(3, 8, 12), at(8, 31, 9), at(2, 28, 23, 30)]) {
    const songs = varied(now);
    for (const dislike of [noDislike, disliked]) {
      const phaseOne = madeForYouPlaylists({ ...phaseOneInputs(songs, now), disliked: dislike });
      for (const id of ["forgotten-favorites", "just-arrived", "never-played"] as const) {
        const expected = ids(phaseOne.find((list) => list.id === id)!);
        assert.ok(expected.length > 0, `${id} has songs`);
        const picked = smartRulesPick(smartRulesOriginal(id), songs, now, dislike);
        assert.deepEqual(
          picked.map((one) => one.id),
          expected,
          id,
        );
      }
    }
  }
});

test("rules equal to the original, from another phone, run phase 1's reads", () => {
  const songs = varied(NOW);
  const phaseOne = madeForYouPlaylists(phaseOneInputs(songs));
  const stored = madeForYouPlaylists({
    ...phaseOneInputs(songs),
    smartRules: {
      "just-arrived": edited(smartRulesOriginal("just-arrived")),
      "never-played": null,
    },
  });
  assert.deepEqual(stored, phaseOne);
});

const only = (...rules: SmartRules["rules"]): SmartRules => ({ match: "all", rules, limit: null });

const pick = (rules: SmartRules, songs: readonly SmartSong[], now = NOW) =>
  smartRulesPick(rules, songs, now, () => false).map((one) => one.id);

const months = (count: number) => ({ count, unit: "month" as const });

test("Favorite is and is not", () => {
  const songs = [song(1, { starredAt: at(5, 1) }), song(2)];
  assert.deepEqual(pick(only({ field: "favorite", op: "is", value: null }), songs), [1]);
  assert.deepEqual(pick(only({ field: "favorite", op: "isNot", value: null }), songs), [2]);
});

test("Last played more than a period ago: a never-played favorite counts from its star", () => {
  const rule = only({ field: "lastPlayed", op: "moreThan", value: months(6) });
  const songs = [
    song(1, { lastCountedAt: at(6, 17, 23) }),
    song(2, { lastCountedAt: at(6, 18) }),
    song(3, { starredAt: at(6, 1) }),
    song(4, { starredAt: at(12, 1) }),
    song(5),
  ];
  assert.deepEqual(pick(rule, songs), [1, 3]);
});

test("Last played in the last period: only songs with a counted play since its first day", () => {
  const rule = only({ field: "lastPlayed", op: "inTheLast", value: { count: 1, unit: "week" } });
  const songs = [
    song(1, { lastCountedAt: at(12, 10) }),
    song(2, { lastCountedAt: at(12, 9, 23, 59) }),
    song(3, { lastCountedAt: at(12, 17, 9), countedBeforeToday: false }),
    song(4, { starredAt: at(12, 16) }),
  ];
  assert.deepEqual(pick(rule, songs), [1, 3]);
});

test("Last played never: a song first played today stays until tomorrow", () => {
  const rule = only({ field: "lastPlayed", op: "never", value: null });
  const songs = [
    song(1),
    song(2, { lastCountedAt: at(12, 17, 9), countedBeforeToday: false }),
    song(3, { lastCountedAt: at(12, 17, 9), countedBeforeToday: true }),
    song(4, { lastCountedAt: at(12, 16, 9), countedBeforeToday: true }),
  ];
  assert.deepEqual(pick(rule, songs), [1, 2]);
  assert.deepEqual(pick(rule, songs, at(12, 18, 0, 1)), [1]);
});

test("Date added in the last and more than a period, in calendar years", () => {
  const year = { count: 1, unit: "year" as const };
  const songs = [
    song(1, { addedAt: at(12, 17, 0, 0, 2025) }),
    song(2, { addedAt: at(12, 16, 23, 59, 2025) }),
    song(3, { addedAt: at(12, 18, 0, 0, 2025) }),
  ];
  assert.deepEqual(pick(only({ field: "added", op: "inTheLast", value: year }), songs), [3, 1]);
  assert.deepEqual(pick(only({ field: "added", op: "moreThan", value: year }), songs), [1, 2]);
});

test("a month a day lacks ends on its last day, and daylight saving moves nothing", () => {
  const rule = only({ field: "added", op: "inTheLast", value: months(6) });
  // 31 August − 6 months: 28 February.
  const august = at(8, 31, 10);
  const songs = [song(1, { addedAt: at(2, 28) }), song(2, { addedAt: at(2, 27, 23, 59) })];
  assert.deepEqual(pick(rule, songs, august), [1]);
  // Across the change on 8 March: a week back from 14 March starts at 7 March's local midnight.
  const week = only({ field: "added", op: "inTheLast", value: { count: 1, unit: "week" } });
  const spring = [song(3, { addedAt: at(3, 7) }), song(4, { addedAt: at(3, 6, 23, 30) })];
  assert.deepEqual(pick(week, spring, at(3, 14, 12)), [3]);
});

test("All rules narrows and Any rule widens", () => {
  const rules = [
    { field: "favorite", op: "is", value: null },
    { field: "added", op: "inTheLast", value: { count: 30, unit: "day" } },
  ] as const;
  const songs = [
    song(1, { starredAt: at(1, 1), addedAt: at(12, 10) }),
    song(2, { starredAt: at(1, 1) }),
    song(3, { addedAt: at(12, 1) }),
    song(4),
  ];
  assert.deepEqual(pick({ match: "all", rules, limit: null }, songs), [1]);
  assert.deepEqual(pick({ match: "any", rules, limit: null }, songs), [1, 3, 2]);
  assert.deepEqual(pick({ match: "any", rules: [], limit: null }, songs), []);
});

test("with no limit every match is newest added first, ties by id", () => {
  const songs = [
    song(5, { addedAt: at(12, 1) }),
    song(3, { addedAt: at(12, 1) }),
    song(9, { addedAt: at(12, 2) }),
  ];
  assert.deepEqual(pick(only({ field: "favorite", op: "isNot", value: null }), songs), [9, 3, 5]);
});

test("the limit keeps the first of its order: played longest ago, newest added", () => {
  const isNot = { field: "favorite", op: "isNot", value: null } as const;
  const songs = [
    song(1, { lastCountedAt: at(5, 1), addedAt: at(1, 1) }),
    song(2, { lastCountedAt: at(3, 1), addedAt: at(1, 1) }),
    song(3, { addedAt: at(2, 1) }),
    song(4, { lastCountedAt: at(3, 1), addedAt: at(1, 2) }),
  ];
  const limited = (keep: "playedLongestAgo" | "newestAdded") =>
    pick({ match: "all", rules: [isNot], limit: { count: 3, keep } }, songs);
  // Never played first; a tie goes to the newest added.
  assert.deepEqual(limited("playedLongestAgo"), [3, 4, 2]);
  assert.deepEqual(limited("newestAdded"), [3, 4, 1]);
});

test("Random draws by recording key for the local day: two Libraries agree, tomorrow differs", () => {
  const rules: SmartRules = {
    match: "all",
    rules: [{ field: "lastPlayed", op: "never", value: null }],
    limit: { count: 10, keep: "random" },
  };
  const phone = Array.from({ length: 80 }, (_, index) => song(index + 1));
  // Another phone: the same recordings under other ids, read in another order.
  const other = phone.map((one) => ({ ...one, id: one.id + 1000 })).reverse();
  const keys = (picked: readonly number[], from: readonly SmartSong[]) =>
    picked.map((id) => from.find((one) => one.id === id)!.recordingKey);
  const morning = pick(rules, phone, at(12, 17, 8));
  assert.equal(morning.length, 10);
  assert.deepEqual(pick(rules, phone, at(12, 17, 23, 59)), morning);
  assert.deepEqual(keys(pick(rules, other, at(12, 17, 8)), other), keys(morning, phone));
  assert.notDeepEqual(pick(rules, phone, at(12, 18, 8)), morning);
});

test("a disliked song never enters, whatever the rules", () => {
  const rules = only({ field: "favorite", op: "isNot", value: null });
  const songs = [song(1), song(2)];
  const list = playlist(
    "just-arrived",
    inputs(songs, { "just-arrived": edited(rules) }, { disliked: (one) => one.id === 1 }),
  );
  assert.deepEqual(ids(list), [2]);
});

test("an edited playlist waits for the light rows, and names its picks' rows to read", () => {
  const rules = only({ field: "favorite", op: "is", value: null });
  const songs = [song(1, { starredAt: at(1, 1) }), song(2)];
  const waiting = inputs(songs, { "never-played": edited(rules) }, { smartSongs: undefined });
  assert.equal(playlist("never-played", waiting).status, "loading");
  assert.deepEqual(playlist("never-played", waiting).songs, []);
  const read = inputs(songs, { "never-played": edited(rules) }, { rows: new Map() });
  assert.deepEqual(madeForYouSongsToRead(read), [1]);
  // A picked song whose row isn't read yet is left out.
  assert.deepEqual(ids(playlist("never-played", read)), []);
  assert.deepEqual(
    ids(playlist("never-played", inputs(songs, { "never-played": edited(rules) }))),
    [1],
  );
});

test("an edited playlist does none of phase 1's reads for itself", () => {
  // Phase 1 would pick 1 (a forgotten favorite) and 2 (never played); the owner's rules pick 3.
  const listening = [
    song(1, {
      starredAt: at(1, 1, 0, 0, 2025),
      lastCountedAt: at(1, 2, 0, 0, 2025),
      countedBeforeToday: true,
    }),
    song(2),
  ];
  const three = song(3, {
    starredAt: at(12, 1),
    lastCountedAt: at(12, 1),
    countedBeforeToday: true,
  });
  const songs = [...listening, three];
  const recent = edited(
    only({ field: "lastPlayed", op: "inTheLast", value: { count: 1, unit: "month" } }),
  );
  const toRead = (rules: Partial<Record<SmartRulesId, StoredSmartRules>>) =>
    madeForYouSongsToRead(inputs(songs, rules, { listening })).sort((a, b) => a - b);
  assert.deepEqual(toRead({}), [1, 2]);
  assert.deepEqual(toRead({ "forgotten-favorites": recent }), [2, 3]);
  assert.deepEqual(toRead({ "never-played": recent }), [1, 3]);
  assert.deepEqual(toRead({ "forgotten-favorites": recent, "never-played": recent }), [3]);
  const newer = { kind: "newer", stored: '{"version":9}' } as const;
  assert.deepEqual(toRead({ "forgotten-favorites": newer, "never-played": newer }), []);
  // The light listening read is needed only while Forgotten favorites or Never played follows
  // Wave's own rules.
  assert.equal(madeForYouReadsListening({}), true);
  assert.equal(madeForYouReadsListening({ "forgotten-favorites": recent }), true);
  assert.equal(madeForYouReadsListening({ "never-played": newer, "just-arrived": recent }), true);
  assert.equal(
    madeForYouReadsListening({ "forgotten-favorites": recent, "never-played": newer }),
    false,
  );
  // Rules equal to the original are the original: phase 1's read again.
  assert.equal(
    madeForYouReadsListening({
      "forgotten-favorites": recent,
      "never-played": edited(smartRulesOriginal("never-played")),
    }),
    true,
  );
});

test("a newer Wave's rules are kept exactly as stored, never dropped or rewritten", () => {
  const known = { field: "favorite", op: "is", value: null };
  const texts = [
    JSON.stringify({ version: 2, match: "all", rules: [known], limit: null }),
    JSON.stringify({
      version: 1,
      match: "all",
      rules: [known, { field: "mood", op: "is", value: ["Calm"] }],
      limit: null,
    }),
    JSON.stringify({
      version: 1,
      match: "all",
      rules: [{ field: "lastPlayed", op: "thisWeek", value: null }],
      limit: null,
    }),
    JSON.stringify({ version: 1, match: "most", rules: [known], limit: null }),
    JSON.stringify({
      version: 1,
      match: "all",
      rules: [known],
      limit: { count: 50, keep: "mostSkipped" },
    }),
    JSON.stringify({ version: 1, match: "all", rules: [known], limit: null, sort: "title" }),
    JSON.stringify({
      version: 1,
      match: "all",
      rules: [{ field: "added", op: "inTheLast", value: { count: 2, unit: "decade" } }],
      limit: null,
    }),
    "not json",
  ];
  for (const text of texts) {
    const stored = parseSmartRules(text);
    assert.deepEqual(stored, { kind: "newer", stored: text }, text);
    assert.equal(storedSmartRules("never-played", stored), text);
  }
  assert.equal(parseSmartRules(null), null);
  assert.equal(parseSmartRules(""), null);
});

test("a newer Wave's rules leave the playlist empty rather than wrong", () => {
  const songs = [song(1)];
  const list = playlist(
    "never-played",
    inputs(songs, { "never-played": { kind: "newer", stored: '{"version":9}' } }),
  );
  assert.deepEqual([list.status, list.songs], ["ready", []]);
});

test("the owner's rules round-trip through what's stored; the original stores nothing", () => {
  const rules: SmartRules = {
    match: "any",
    rules: [
      { field: "added", op: "moreThan", value: { count: 2, unit: "year" } },
      { field: "lastPlayed", op: "inTheLast", value: { count: 1, unit: "week" } },
      { field: "favorite", op: "isNot", value: null },
    ],
    limit: { count: 50, keep: "random" },
  };
  const text = storedSmartRules("just-arrived", edited(rules));
  assert.notEqual(text, null);
  assert.deepEqual(parseSmartRules(text), edited(rules));
  for (const id of ["forgotten-favorites", "just-arrived", "never-played"] as const) {
    assert.equal(storedSmartRules(id, edited(smartRulesOriginal(id))), null);
    assert.equal(storedSmartRules(id, null), null);
  }
  // Another playlist's original is the owner's own rules here.
  assert.notEqual(
    storedSmartRules("just-arrived", edited(smartRulesOriginal("never-played"))),
    null,
  );
});

test("Save needs a rule, and a long rule set still fits one synced setting", () => {
  assert.equal(smartRulesSaveable({ match: "all", rules: [], limit: null }), false);
  const long: SmartRules = {
    match: "any",
    rules: Array.from({ length: 40 }, (_, index) => ({
      field: "added",
      op: "inTheLast",
      value: { count: index + 1, unit: "week" },
    })),
    limit: { count: 250, keep: "newestAdded" },
  };
  assert.equal(smartRulesSaveable(long), true);
  assert.ok((storedSmartRules("just-arrived", edited(long)) ?? "").length <= SYNCED_VALUE_MAX);
});

test("only Forgotten favorites, Just arrived and Never played offer editing", () => {
  assert.deepEqual(["forgotten-favorites", "just-arrived", "never-played"].map(isSmartRulesId), [
    true,
    true,
    true,
  ]);
  assert.deepEqual(
    ["throwback-1y", "releases-for-you", "global-top", "anything"].map(isSmartRulesId),
    [false, false, false, false],
  );
});

test("the ✦ line describes the owner's rules in both languages, Wave's own line otherwise", () => {
  const forgotten = edited({
    match: "all",
    rules: [
      { field: "favorite", op: "is", value: null },
      { field: "lastPlayed", op: "moreThan", value: months(3) },
    ],
    limit: { count: 50, keep: "playedLongestAgo" },
  });
  assert.equal(
    madeForYouLine("forgotten-favorites", en, NOW, forgotten),
    "Favorite · played more than 3\u00a0months ago",
  );
  assert.equal(
    madeForYouLine("forgotten-favorites", ptBR, NOW, forgotten),
    "Favorita · tocada há mais de 3\u00a0meses",
  );
  const any = edited({
    match: "any",
    rules: [
      { field: "added", op: "inTheLast", value: { count: 1, unit: "week" } },
      { field: "lastPlayed", op: "never", value: null },
      { field: "favorite", op: "isNot", value: null },
    ],
    limit: null,
  });
  assert.equal(
    madeForYouLine("just-arrived", en, NOW, any),
    "Added in the last week or never played or not a favorite",
  );
  assert.equal(
    madeForYouLine("just-arrived", ptBR, NOW, any),
    "Adicionada na última semana ou nunca tocada ou não favorita",
  );
  const weeks = edited(
    only({ field: "lastPlayed", op: "inTheLast", value: { count: 2, unit: "week" } }),
  );
  assert.equal(
    madeForYouLine("never-played", ptBR, NOW, weeks),
    "Tocada nas últimas 2\u00a0semanas",
  );
  const year = edited(only({ field: "added", op: "moreThan", value: { count: 1, unit: "year" } }));
  assert.equal(madeForYouLine("never-played", en, NOW, year), "Added more than 1\u00a0year ago");
  assert.equal(madeForYouLine("never-played", ptBR, NOW, year), "Adicionada há mais de 1\u00a0ano");
  // Nothing stored, the original, or a playlist without rules: phase 1's line.
  assert.equal(madeForYouLine("just-arrived", ptBR, NOW), "Adicionadas nos últimos 30 dias");
  assert.equal(
    madeForYouLine("never-played", en, NOW, edited(smartRulesOriginal("never-played"))),
    "Every day · 50 never played",
  );
  assert.equal(madeForYouLine("global-top", en, NOW, any), "Every week · YouTube Music's chart");
  const newer = { kind: "newer", stored: "{}" } as const;
  assert.equal(
    madeForYouLine("never-played", ptBR, NOW, newer),
    "Esta playlist usa uma regra mais nova",
  );
});

test("a rule's row reads as its field and value, in both languages", () => {
  const rows = [
    { field: "favorite", op: "is", value: null },
    { field: "favorite", op: "isNot", value: null },
    { field: "lastPlayed", op: "moreThan", value: months(6) },
    { field: "lastPlayed", op: "inTheLast", value: { count: 1, unit: "month" } },
    { field: "lastPlayed", op: "never", value: null },
    { field: "added", op: "inTheLast", value: { count: 30, unit: "day" } },
    { field: "added", op: "moreThan", value: { count: 2, unit: "year" } },
  ] as const;
  const read = (strings: typeof en) =>
    rows.map((rule) => {
      const text = smartRuleText(rule, strings);
      return `${text.field}: ${text.value}`.replaceAll("\u00a0", " ");
    });
  assert.deepEqual(read(en), [
    "Favorite: Yes",
    "Favorite: No",
    "Last played: more than 6 months ago",
    "Last played: in the last month",
    "Last played: never",
    "Date added: in the last 30 days",
    "Date added: more than 2 years ago",
  ]);
  assert.deepEqual(read(ptBR), [
    "Favorita: Sim",
    "Favorita: Não",
    "Última reprodução: há mais de 6 meses",
    "Última reprodução: no último mês",
    "Última reprodução: nunca",
    "Data de adição: nos últimos 30 dias",
    "Data de adição: há mais de 2 anos",
  ]);
});

test("the live line counts the songs and their length; the limit row names its choice", () => {
  const songs = Array.from({ length: 38 }, (_, index) =>
    song(index + 1, { durationMs: index < 37 ? 255_000 : 405_000 }),
  );
  const rules = only({ field: "favorite", op: "isNot", value: null });
  const preview = smartRulesPreview(rules, songs, NOW, () => false);
  assert.deepEqual(preview, { count: 38, durationMs: 37 * 255_000 + 405_000 });
  assert.equal(smartRulesNowLine(preview, ptBR), "Agora: 38 músicas · 2 h 44 min");
  assert.equal(smartRulesNowLine(preview, en), "Now: 38 songs · 2 h 44 min");
  assert.equal(smartRulesNowLine({ count: 0, durationMs: 0 }, ptBR), "Agora: Nenhuma música");
  assert.equal(smartLimitText(smartRulesOriginal("never-played").limit, ptBR), "50 · Aleatórias");
  assert.equal(
    smartLimitText(smartRulesOriginal("forgotten-favorites").limit, en),
    "50 · Played longest ago",
  );
  assert.equal(smartLimitText(null, ptBR), "Sem limite");
});

test("Add Rule lists every field in its two groups, those not built yet marked", () => {
  const groups = smartRuleFieldGroups();
  assert.deepEqual(
    groups.map(({ group, fields }) => [
      group,
      fields.map(({ name, built }) => `${name}${built ? "" : "?"}`),
    ]),
    [
      ["song", ["genre", "artist", "album", "released", "duration", "quality"]],
      ["listening", ["favorite", "plays", "lastPlayed", "added"]],
    ],
  );
  assert.equal(ptBR.smartRules.groups.song, "A música");
  assert.equal(ptBR.smartRules.fields.lastPlayed, "Última reprodução");
  assert.deepEqual(smartRuleAdded("favorite"), { field: "favorite", op: "is", value: null });
});

test("the time card's operators and periods, Just arrived's 30 days in its place", () => {
  assert.deepEqual(smartRuleOps("lastPlayed"), ["moreThan", "inTheLast", "never"]);
  assert.deepEqual(smartRuleOps("added"), ["inTheLast", "moreThan"]);
  const label = (periods: readonly { count: number; unit: "day" | "week" | "month" | "year" }[]) =>
    periods.map(({ count, unit }) => ptBR.smartRules.period(count, unit).replace("\u00a0", " "));
  assert.deepEqual(label(smartPeriodChoices(months(6))), [
    "1 semana",
    "1 mês",
    "3 meses",
    "6 meses",
    "1 ano",
    "2 anos",
  ]);
  assert.deepEqual(label(smartPeriodChoices({ count: 30, unit: "day" })), [
    "1 semana",
    "30 dias",
    "1 mês",
    "3 meses",
    "6 meses",
    "1 ano",
    "2 anos",
  ]);
  const moreThan = { field: "lastPlayed", op: "moreThan", value: months(6) } as const;
  assert.deepEqual(smartRuleWith(moreThan, "never"), {
    field: "lastPlayed",
    op: "never",
    value: null,
  });
  assert.deepEqual(smartRuleWith(smartRuleWith(moreThan, "never"), "inTheLast"), {
    field: "lastPlayed",
    op: "inTheLast",
    value: months(6),
  });
  assert.deepEqual(smartRuleWith(moreThan, "inTheLast", { count: 1, unit: "year" }), {
    field: "lastPlayed",
    op: "inTheLast",
    value: { count: 1, unit: "year" },
  });
});

test("a playlist says which of the owner's rules it was worked out by", () => {
  const rules = only({ field: "favorite", op: "isNot", value: null });
  const songs = [song(1)];
  assert.deepEqual(
    playlist("just-arrived", inputs(songs, { "just-arrived": edited(rules) })).rules,
    edited(rules),
  );
  assert.equal(playlist("just-arrived", inputs(songs, {})).rules, undefined);
  assert.equal(
    playlist(
      "just-arrived",
      inputs(songs, { "just-arrived": edited(smartRulesOriginal("just-arrived")) }),
    ).rules,
    undefined,
  );
});
