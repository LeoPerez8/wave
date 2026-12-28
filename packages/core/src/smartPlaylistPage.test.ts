import assert from "node:assert/strict";
import { test } from "node:test";

import { en } from "./catalogueEn.ts";
import { ptBR } from "./cataloguePtBr.ts";
import {
  autoChildren,
  autoPageItems,
  autoPlaylistsTabItems,
  autoSmartPlaylistOf,
  madeForYouEmpty,
  madeForYouHomeCards,
  madeForYouLine,
  madeForYouPlaylists,
  smartPlaylistChoices,
  smartPlaylistCountLine,
  smartPlaylistOnPage,
  smartPlaylistReason,
  smartPlaylistsInPlaylists,
  smartRulesOriginal,
  type MadeForYouInputs,
  type MadeForYouPlaylist,
  type SmartRule,
  type SmartRules,
  type SmartRulesId,
  type SmartSong,
  type StoredSmartRules,
} from "./index.ts";

const NOW = new Date(2026, 11, 17, 15).getTime();

const owned = (match: SmartRules["match"], ...rules: SmartRule[]): StoredSmartRules => ({
  kind: "rules",
  rules: { match, rules, limit: null },
});

const FAVORITE: SmartRule = { field: "favorite", op: "is", value: null };
const NOT_FAVORITE: SmartRule = { field: "favorite", op: "isNot", value: null };
const NEVER: SmartRule = { field: "lastPlayed", op: "never", value: null };
const THREE_MONTHS: SmartRule = {
  field: "lastPlayed",
  op: "moreThan",
  value: { count: 3, unit: "month" },
};
const LAST_WEEK: SmartRule = { field: "added", op: "inTheLast", value: { count: 1, unit: "week" } };

test("the page explains Wave's original rules while cards keep their short summaries", () => {
  const id = "forgotten-favorites";
  const original = { kind: "rules", rules: smartRulesOriginal(id) } as const;
  for (const stored of [undefined, null, original]) {
    assert.equal(
      smartPlaylistReason(id, ptBR, NOW, stored),
      "Favoritas que você não ouve há pelo menos 6 meses.",
    );
    assert.equal(
      smartPlaylistReason(id, en, NOW, stored),
      "Favorites you haven't played in at least 6 months.",
    );
    assert.equal(madeForYouLine(id, ptBR, NOW, stored), "Sem tocar há 6 meses ou mais");
  }
  assert.equal(
    smartPlaylistReason("just-arrived", ptBR, NOW),
    "Músicas que você adicionou à Biblioteca nos últimos 30 dias.",
  );
  assert.equal(
    smartPlaylistReason("never-played", en, NOW),
    "Each day, Wave picks up to 50 songs you hadn't played before today.",
  );
  assert.equal(
    smartPlaylistReason(id, ptBR, NOW, owned("any", LAST_WEEK, NEVER)),
    "Adicionada na última semana ou nunca tocada",
  );
  assert.equal(smartPlaylistReason("throwback-1y", en, NOW), "Week of Dec 14–20, 2025");
});

test("an empty playlist with the owner's rules says why from its rules, in both languages", () => {
  const favoriteUnplayed = owned("all", FAVORITE, THREE_MONTHS);
  assert.equal(
    madeForYouEmpty("forgotten-favorites", en, NOW, favoriteUnplayed),
    "There's no song in your Library that's a favorite and played more than 3\u00a0months ago.",
  );
  assert.equal(
    madeForYouEmpty("forgotten-favorites", ptBR, NOW, favoriteUnplayed),
    "Não há na Biblioteca nenhuma música favorita e tocada há mais de 3\u00a0meses.",
  );
  const newOrNever = owned("any", LAST_WEEK, NEVER);
  assert.equal(
    madeForYouEmpty("never-played", en, NOW, newOrNever),
    "There's no song in your Library added in the last week or that you've never played.",
  );
  assert.equal(
    madeForYouEmpty("never-played", ptBR, NOW, newOrNever),
    "Não há na Biblioteca nenhuma música adicionada na última semana ou nunca tocada.",
  );
});

test("three rules or more are listed with commas before the last joins them", () => {
  const three = owned("all", NOT_FAVORITE, LAST_WEEK, NEVER);
  assert.equal(
    madeForYouEmpty("just-arrived", en, NOW, three),
    "There's no song in your Library that isn't a favorite, added in the last week and that you've never played.",
  );
  assert.equal(
    madeForYouEmpty("just-arrived", ptBR, NOW, three),
    "Não há na Biblioteca nenhuma música não favorita, adicionada na última semana e nunca tocada.",
  );
});

test("the original rules keep phase 1's sentences, stored or not", () => {
  for (const id of ["forgotten-favorites", "just-arrived", "never-played"] as const) {
    const phaseOne = madeForYouEmpty(id, ptBR, NOW);
    assert.equal(madeForYouEmpty(id, ptBR, NOW, null), phaseOne);
    assert.equal(
      madeForYouEmpty(id, ptBR, NOW, { kind: "rules", rules: smartRulesOriginal(id) }),
      phaseOne,
    );
  }
  assert.equal(
    madeForYouEmpty("forgotten-favorites", en, NOW),
    "You've played all your favorites in the last 6 months.",
  );
});

const DAY = 86_400_000;

/** A Library song's light row: added a year back, never played, no star, 3 minutes. */
const song = (id: number, over: Partial<SmartSong> = {}): SmartSong => ({
  id,
  addedAt: NOW - 400 * DAY - id,
  recordingKey: `key-${id}`,
  lastCountedAt: null,
  countedBeforeToday: false,
  starredAt: null,
  durationMs: 180_000,
  ...over,
});

/** Favorites 1 to 4 starred a year back, played 2 and 7 months ago; 5 and 6 never played. */
const LIBRARY: readonly SmartSong[] = [
  song(1, { starredAt: NOW - 365 * DAY, lastCountedAt: NOW - 60 * DAY, countedBeforeToday: true }),
  song(2, { starredAt: NOW - 365 * DAY, lastCountedAt: NOW - 210 * DAY, countedBeforeToday: true }),
  song(3, { starredAt: NOW - 365 * DAY, lastCountedAt: NOW - 60 * DAY, countedBeforeToday: true }),
  song(4, { starredAt: NOW - 365 * DAY, lastCountedAt: NOW - 210 * DAY, countedBeforeToday: true }),
  song(5),
  song(6),
];

/** The lists Made for you works out with [rules] for Forgotten favorites, the light rows read or not. */
const listsWith = (
  rules: StoredSmartRules | null,
  smartSongs: readonly SmartSong[] | "unread" = LIBRARY,
): MadeForYouPlaylist<SmartSong>[] => {
  const inputs: MadeForYouInputs<SmartSong> = {
    now: NOW,
    arrived: LIBRARY,
    listening: LIBRARY,
    rows: new Map(LIBRARY.map((one) => [one.id, one])),
    disliked: () => false,
    dislikedStream: () => false,
    ytMusic: false,
    releases: null,
    chart: null,
    chartCopies: { byVideo: new Map(), byRecording: new Map() },
    smartRules: { "forgotten-favorites": rules },
    smartSongs: smartSongs === "unread" ? undefined : smartSongs,
  };
  return madeForYouPlaylists(inputs);
};

const forgotten = (
  lists: readonly MadeForYouPlaylist<SmartSong>[],
  id: SmartRulesId = "forgotten-favorites",
) => lists.find((list) => list.id === id)!;

const idsOf = (list: MadeForYouPlaylist<SmartSong>) =>
  list.songs.map((entry) => (entry.source === "library" ? entry.track.id : null));

/** Favorites unplayed for [count] months, the 50 played longest ago. */
const unplayed = (count: number): StoredSmartRules => ({
  kind: "rules",
  rules: {
    ...smartRulesOriginal("forgotten-favorites"),
    rules: [FAVORITE, { field: "lastPlayed", op: "moreThan", value: { count, unit: "month" } }],
  },
});

test("after a save the open page keeps its old list, updating, until the new list is ready", () => {
  const opened = forgotten(listsWith(null));
  assert.deepEqual(idsOf(opened), [2, 4]);
  const saved = unplayed(1);
  // Made for you hasn't worked the lists out again yet: the old one stays, updating.
  assert.deepEqual(smartPlaylistOnPage(opened, opened, saved), {
    playlist: opened,
    updating: true,
  });
  // Worked out by the new rules but waiting for every song's light row.
  const waiting = forgotten(listsWith(saved, "unread"));
  assert.equal(waiting.status, "loading");
  assert.deepEqual(smartPlaylistOnPage(opened, waiting, saved), {
    playlist: opened,
    updating: true,
  });
  const ready = forgotten(listsWith(saved));
  assert.deepEqual(idsOf(ready), [2, 4, 1, 3]);
  assert.deepEqual(smartPlaylistOnPage(opened, ready, saved), { playlist: ready, updating: false });
});

test("an open page whose rules haven't changed keeps its list, not updating", () => {
  const saved = unplayed(3);
  const opened = forgotten(listsWith(saved));
  // Made for you worked it out again (a play, a new song): the open page doesn't change by itself.
  const again = forgotten(listsWith(saved, [...LIBRARY, song(7, { starredAt: NOW - 365 * DAY })]));
  assert.deepEqual(smartPlaylistOnPage(opened, again, saved), {
    playlist: opened,
    updating: false,
  });
  assert.deepEqual(smartPlaylistOnPage(opened, undefined, saved), {
    playlist: opened,
    updating: false,
  });
});

test("Restore Original and a newer Wave's rules from another phone reach an open page too", () => {
  const opened = forgotten(listsWith(unplayed(1)));
  const original = forgotten(listsWith(null));
  assert.deepEqual(smartPlaylistOnPage(opened, opened, null), { playlist: opened, updating: true });
  assert.deepEqual(smartPlaylistOnPage(opened, original, null), {
    playlist: original,
    updating: false,
  });
  const newer: StoredSmartRules = { kind: "newer", stored: '{"version":2}' };
  const unknown = forgotten(listsWith(newer));
  assert.deepEqual(smartPlaylistOnPage(opened, unknown, newer), {
    playlist: unknown,
    updating: false,
  });
});

test("the count line: the songs, their length and how many are missing from the phone", () => {
  const list = forgotten(listsWith(unplayed(1)));
  const facts = { durationMs: 12 * 60_000, missing: 0 };
  assert.equal(smartPlaylistCountLine(list, false, facts, en), "4 songs · 12 min");
  assert.equal(
    smartPlaylistCountLine(list, false, { ...facts, missing: 1 }, en),
    "4 songs · 12 min · 1 missing",
  );
  assert.equal(
    smartPlaylistCountLine(list, false, { ...facts, missing: 3 }, ptBR),
    "4 músicas · 12 min · 3 ausentes",
  );
  assert.equal(
    smartPlaylistCountLine(list, false, { ...facts, missing: 1 }, ptBR),
    "4 músicas · 12 min · 1 ausente",
  );
  assert.equal(
    smartPlaylistCountLine(list, false, { ...facts, missing: 2 }, en),
    "4 songs · 12 min · 2 missing",
  );
});

test("Throwbacks, New releases for you and Global top keep phase 1's count line, missing songs or not", () => {
  const songs = [{ source: "library", track: { id: 1 } }] as const;
  const facts = { durationMs: 3 * 60_000, missing: 1 };
  for (const id of ["throwback-1y", "releases-for-you", "global-top"] as const) {
    const list = { id, status: "ready", songs } as const;
    assert.equal(smartPlaylistCountLine(list, false, facts, en), "1 song · 3 min", id);
    assert.equal(smartPlaylistCountLine(list, false, facts, ptBR), "1 música · 3 min", id);
  }
  for (const id of ["forgotten-favorites", "just-arrived", "never-played"] as const) {
    const list = { id, status: "ready", songs } as const;
    assert.equal(smartPlaylistCountLine(list, false, facts, en), "1 song · 3 min · 1 missing", id);
  }
});

test("the count line says Updating… while the new list is worked out, in place of the old count", () => {
  const list = forgotten(listsWith(unplayed(1)));
  const facts = { durationMs: 12 * 60_000, missing: 1 };
  assert.equal(smartPlaylistCountLine(list, true, facts, en), "Updating…");
  assert.equal(smartPlaylistCountLine(list, true, facts, ptBR), "Atualizando…");
  const empty = forgotten(listsWith(owned("all", FAVORITE, NEVER)));
  assert.deepEqual(empty.songs, []);
  assert.equal(
    smartPlaylistCountLine(empty, true, { durationMs: 0, missing: 0 }, ptBR),
    "Atualizando…",
  );
  // Opened before every song's light row was read.
  const waiting = forgotten(listsWith(unplayed(1), "unread"));
  assert.equal(
    smartPlaylistCountLine(waiting, false, { durationMs: 0, missing: 0 }, ptBR),
    "Atualizando…",
  );
});

test("an empty list has no count line; one that reads the network says it's looking", () => {
  const none = { durationMs: 0, missing: 0 };
  const empty = forgotten(listsWith(owned("all", FAVORITE, NEVER)));
  assert.equal(smartPlaylistCountLine(empty, false, none, en), null);
  const globalTop = { id: "global-top", status: "loading", songs: [] } as const;
  assert.equal(smartPlaylistCountLine(globalTop, false, none, en), "Getting the chart…");
});

const NEWER: StoredSmartRules = {
  kind: "newer",
  stored: JSON.stringify({ version: 2, match: "all", rules: [], limit: null }),
};

test("a newer Wave's rules: no Home card, still in Playlists when shown there, nothing to play", () => {
  const lists = listsWith(NEWER);
  const list = forgotten(lists);
  assert.deepEqual([list.status, list.songs, list.rules], ["ready", [], NEWER]);
  assert.ok(!madeForYouHomeCards(lists).some((card) => card.id === "forgotten-favorites"));
  assert.ok(madeForYouHomeCards(listsWith(null)).some((card) => card.id === "forgotten-favorites"));
  assert.deepEqual(
    smartPlaylistsInPlaylists(lists, ["forgotten-favorites"], false).map((one) => one.id),
    ["forgotten-favorites"],
  );
});

test("in the car a newer Wave's rules say so and to update Wave, in both languages", () => {
  const list = forgotten(listsWith(NEWER));
  const smart = autoSmartPlaylistOf(list, (track): track is SmartSong => track !== null);
  const [row] = autoPlaylistsTabItems(
    { smart: [smart], shown: ["forgotten-favorites"], ytMusic: false, playlists: [] },
    ptBR,
  );
  assert.equal(row?.title, "Favoritas esquecidas");
  assert.equal(row?.subtitle, "✦ Esta playlist usa uma regra mais nova");
  const open = { type: "list", list: { kind: "smart", id: "forgotten-favorites" } } as const;
  const shuffle = autoChildren(open, 0, 10)?.items ?? [];
  const [empty] = autoPageItems(open, 0, shuffle, ptBR, list);
  assert.deepEqual(
    [empty?.title, empty?.subtitle, empty?.playable],
    ["Esta playlist usa uma regra mais nova", "Atualize o Wave para tocar as músicas dela.", false],
  );
  assert.deepEqual(
    [
      autoPageItems(open, 0, shuffle, en, list)[0]?.title,
      autoPageItems(open, 0, shuffle, en, list)[0]?.subtitle,
    ],
    ["This playlist uses a newer rule", "Update Wave to play its songs."],
  );
});

test("in the car an empty playlist with the owner's rules says why from them", () => {
  const rules = owned("all", FAVORITE, NEVER);
  const list = forgotten(listsWith(rules));
  const open = { type: "list", list: { kind: "smart", id: "forgotten-favorites" } } as const;
  const shuffle = autoChildren(open, 0, 10)?.items ?? [];
  assert.equal(
    autoPageItems(open, 0, shuffle, ptBR, list)[0]?.title,
    "Não há na Biblioteca nenhuma música favorita e nunca tocada.",
  );
  assert.equal(
    autoPageItems(open, 0, shuffle, ptBR, { status: "ready" })[0]?.title,
    ptBR.madeForYou.empty.forgottenFavorites,
  );
});

test("only Forgotten favorites, Just arrived and Never played edit rules and take songs out", () => {
  for (const id of ["throwback-1y", "throwback-3m", "releases-for-you", "global-top"] as const) {
    const choices = smartPlaylistChoices(id, {
      rules: owned("all", FAVORITE),
      takenOut: [{ key: "k", at: NOW }],
      shown: false,
    });
    assert.deepEqual(choices, {
      editRules: null,
      newer: false,
      menu: [{ kind: "showInPlaylists" }],
    });
  }
  assert.deepEqual(
    smartPlaylistChoices("just-arrived", { rules: null, takenOut: [], shown: true }),
    {
      editRules: "just-arrived",
      newer: false,
      menu: [{ kind: "editRules" }, { kind: "removeFromPlaylists" }],
    },
  );
});

test("the menu: Edit Rules, the songs taken out with their count, Restore Original, Show or Remove", () => {
  const takenOut = [
    { key: "a\u001fb\u001fc", at: NOW },
    { key: "d\u001fe\u001ff", at: NOW - 1 },
    // Stored by an earlier Wave by a song's id: it names no song, so it isn't counted.
    { key: "#7", at: NOW - 2 },
  ];
  assert.deepEqual(
    smartPlaylistChoices("forgotten-favorites", {
      rules: owned("all", FAVORITE, THREE_MONTHS),
      takenOut,
      shown: true,
    }).menu,
    [
      { kind: "editRules" },
      { kind: "takenOut", count: 2 },
      { kind: "restoreOriginal" },
      { kind: "removeFromPlaylists" },
    ],
  );
  // The original rules, stored or not, offer no Restore Original; only an entry by id, no list.
  const original = { kind: "rules", rules: smartRulesOriginal("never-played") } as const;
  for (const rules of [null, undefined, original])
    assert.deepEqual(
      smartPlaylistChoices("never-played", { rules, takenOut: [takenOut[2]!], shown: false }).menu,
      [{ kind: "editRules" }, { kind: "showInPlaylists" }],
    );
});

test("a newer Wave's rules can't be edited here; Restore Original and the list stay", () => {
  const newer = { kind: "newer", stored: '{"version":9}' } as const;
  assert.deepEqual(
    smartPlaylistChoices("never-played", {
      rules: newer,
      takenOut: [{ key: "k\u001fx", at: NOW }],
      shown: false,
    }),
    {
      editRules: null,
      newer: true,
      menu: [
        { kind: "takenOut", count: 1 },
        { kind: "restoreOriginal" },
        { kind: "showInPlaylists" },
      ],
    },
  );
});
