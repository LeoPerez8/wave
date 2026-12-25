import assert from "node:assert/strict";
import { test as nodeTest } from "node:test";

import {
  isTakenOutOf,
  madeForYouPlaylists,
  parseTakenOut,
  restoreTakenOut,
  storedTakenOut,
  SYNCED_VALUE_MAX,
  takenOutSetting,
  takenOutSongs,
  takeOutKeyOf,
  takeOutSong,
  madeForYouSongsToRead,
  type MadeForYouId,
  type MadeForYouInputs,
  type MadeForYouListening,
  type MadeForYouPlaylist,
  type MadeForYouSong,
  type SmartRules,
  type SmartSong,
} from "./index.ts";
import { en } from "./catalogueEn.ts";
import { ptBR } from "./cataloguePtBr.ts";
import { madeForYouName } from "./index.ts";
import { inZone, zoned } from "./testZone.ts";

// Taking a song out of a smart playlist (#2821): on Forgotten favorites, Just arrived and Never
// played the owner takes one song out of that playlist only, and can bring it back.

const NEW_YORK = "America/New_York";
const test = (name: string, run: () => void | Promise<void>) =>
  nodeTest(name, inZone(NEW_YORK, run));

const at = (month: number, day: number, hour = 0) =>
  zoned(NEW_YORK, () => new Date(2026, month - 1, day, hour).getTime());

const NOW = at(12, 17, 15);

const heard = (id: number, over: Partial<MadeForYouListening> = {}): MadeForYouListening => ({
  id,
  addedAt: at(1, 1),
  recordingKey: `album ${id}\u001fsomeone\u001fsong ${id}`,
  lastCountedAt: null,
  countedBeforeToday: false,
  starredAt: null,
  ...over,
});

const inputs = (
  over: Partial<MadeForYouInputs<MadeForYouSong>> = {},
): MadeForYouInputs<MadeForYouSong> => ({
  now: NOW,
  arrived: [],
  listening: [],
  rows: new Map(),
  disliked: () => false,
  dislikedStream: () => false,
  ytMusic: true,
  releases: null,
  chart: null,
  chartCopies: { byVideo: new Map(), byRecording: new Map() },
  ...over,
});

/** The playlists from [over], each song Core picks from the light read having its row. */
const playlists = (over: Partial<MadeForYouInputs<MadeForYouSong>>) => {
  const all = inputs(over);
  const wanted = new Set(madeForYouSongsToRead(all));
  const rows = new Map(all.listening.filter((song) => wanted.has(song.id)).map((s) => [s.id, s]));
  return madeForYouPlaylists({ ...all, rows });
};

const ids = (playlist: MadeForYouPlaylist<MadeForYouSong> | undefined) =>
  playlist?.songs.map((entry) => (entry.source === "library" ? entry.track.id : null));

const of = (id: MadeForYouId, over: Partial<MadeForYouInputs<MadeForYouSong>>) =>
  ids(playlists(over).find((playlist) => playlist.id === id));

/** 60 forgotten favorites, the oldest activity first by id. */
const favorites = Array.from({ length: 60 }, (_, index) =>
  heard(index + 1, {
    starredAt: at(1, 1),
    lastCountedAt: at(1, 1) + index * 60_000,
    countedBeforeToday: true,
  }),
);

test("a song taken out of Forgotten favorites leaves it, and the next one takes its place", () => {
  const before = of("forgotten-favorites", { listening: favorites });
  assert.equal(before?.length, 50);
  assert.equal(before?.at(-1), 50);
  const after = of("forgotten-favorites", {
    listening: favorites,
    takenOut: {
      lists: { "forgotten-favorites": [{ key: "album 2\u001fsomeone\u001fsong 2", at: NOW }] },
      arrivedKeys: new Map(),
    },
  });
  assert.equal(after?.length, 50);
  assert.equal(after?.includes(2), false);
  assert.deepEqual(after?.slice(0, 3), [1, 3, 4]);
  assert.equal(after?.at(-1), 51);
});

/** 60 songs never played. */
const unplayed = Array.from({ length: 60 }, (_, index) => heard(index + 1));

test("a song taken out of Never played leaves today's draw and another song fills it", () => {
  const before = of("never-played", { listening: unplayed })!;
  assert.equal(before.length, 50);
  const out = before[0]!;
  const after = of("never-played", {
    listening: unplayed,
    takenOut: {
      lists: { "never-played": [{ key: `album ${out}\u001fsomeone\u001fsong ${out}`, at: NOW }] },
      arrivedKeys: new Map(),
    },
  })!;
  assert.equal(after.length, 50);
  assert.equal(after.includes(out), false);
  // The others keep the day's order; one more joins at the end.
  assert.deepEqual(after.slice(0, 49), before.slice(1));
});

test("a song taken out of Just arrived leaves it by its recording key", () => {
  const arrived = [
    { id: 1, addedAt: at(12, 10) },
    { id: 2, addedAt: at(12, 11) },
    { id: 3, addedAt: at(12, 12) },
  ];
  const takenOut = {
    lists: { "just-arrived": [{ key: "album 2\u001fsomeone\u001fsong 2", at: NOW }] },
    arrivedKeys: new Map([
      [1, "album 1\u001fsomeone\u001fsong 1"],
      [2, "album 2\u001fsomeone\u001fsong 2"],
    ]),
  };
  assert.deepEqual(of("just-arrived", { arrived }), [3, 2, 1]);
  assert.deepEqual(of("just-arrived", { arrived, takenOut }), [3, 1]);
});

test("a song not keyed yet can't be taken out, and an entry stored by its id names no song", () => {
  const arrived = [
    { id: 1, addedAt: at(12, 10) },
    { id: 2, addedAt: at(12, 11) },
  ];
  const keyed = new Map([[1, "album 1\u001fsomeone\u001fsong 1"]]);
  const shown = playlists({ arrived, takenOut: { lists: {}, arrivedKeys: keyed } }).find(
    (playlist) => playlist.id === "just-arrived",
  )!;
  // Song 2 has no recording key yet: neither the swipe nor the menu offers to take it out.
  assert.deepEqual(
    shown.songs.map((entry) => takeOutKeyOf("just-arrived", entry)),
    [null, "album 1\u001fsomeone\u001fsong 1"],
  );
  // A list stored by an earlier Wave with song 2's id here leaves nothing out, keyed or not.
  const lists = { "just-arrived": [{ key: "#2", at: NOW }] };
  assert.deepEqual(
    of("just-arrived", { arrived, takenOut: { lists, arrivedKeys: new Map() } }),
    [2, 1],
  );
  const both = new Map([...keyed, [2, "album 2\u001fsomeone\u001fsong 2"]]);
  assert.deepEqual(of("just-arrived", { arrived, takenOut: { lists, arrivedKeys: both } }), [2, 1]);
});

test("two phones: a song taken out on one leaves the same song on the other, whatever its id there", () => {
  const keyOf = (n: number) => `album ${n}\u001fsomeone\u001fsong ${n}`;
  // Phone A files songs 1 to 3 as ids 1 to 3; phone B the same songs as 11 to 13, and its id 2
  // is another song.
  const phoneA = [1, 2, 3].map((n) => heard(n, { starredAt: at(1, n) }));
  const phoneB = [
    ...[1, 2, 3].map((n) => heard(10 + n, { starredAt: at(1, n), recordingKey: keyOf(n) })),
    heard(2, { starredAt: at(1, 9), recordingKey: keyOf(9) }),
  ];
  const onA = playlists({ listening: phoneA }).find((p) => p.id === "forgotten-favorites")!;
  const second = onA.songs.find((entry) => entry.source === "library" && entry.track.id === 2)!;
  const key = takeOutKeyOf("forgotten-favorites", second)!;
  const synced = parseTakenOut(storedTakenOut(takeOutSong([], key, NOW)!));
  const takenOut = { lists: { "forgotten-favorites": synced }, arrivedKeys: new Map() };
  assert.deepEqual(of("forgotten-favorites", { listening: phoneA, takenOut }), [1, 3]);
  assert.deepEqual(of("forgotten-favorites", { listening: phoneB, takenOut }), [11, 13, 2]);
  // A list an earlier Wave stored by phone A's id 2 takes nothing out on either phone.
  const old = {
    lists: { "forgotten-favorites": [{ key: "#2", at: NOW }] },
    arrivedKeys: new Map(),
  };
  assert.deepEqual(of("forgotten-favorites", { listening: phoneA, takenOut: old }), [1, 2, 3]);
  assert.deepEqual(
    of("forgotten-favorites", { listening: phoneB, takenOut: old }),
    [11, 12, 13, 2],
  );
});

test("taken out of one playlist, a song stays in the others", () => {
  // Song 1: a forgotten favorite never played since its star, so in Never played too.
  const listening = [heard(1, { starredAt: at(1, 1) }), heard(2, { starredAt: at(1, 2) })];
  const arrived = [{ id: 1, addedAt: at(12, 10) }];
  const takenOut = {
    lists: { "forgotten-favorites": [{ key: "album 1\u001fsomeone\u001fsong 1", at: NOW }] },
    arrivedKeys: new Map([[1, "album 1\u001fsomeone\u001fsong 1"]]),
  };
  assert.deepEqual(of("forgotten-favorites", { listening, arrived, takenOut }), [2]);
  assert.deepEqual(of("just-arrived", { listening, arrived, takenOut }), [1]);
  assert.deepEqual(of("never-played", { listening, arrived, takenOut })?.sort(), [1, 2]);
});

test("only Forgotten favorites, Just arrived and Never played take songs out", () => {
  const entry = { source: "library", track: { id: 1 }, recordingKey: "a\u001fb" } as const;
  for (const id of ["forgotten-favorites", "just-arrived", "never-played"] as const)
    assert.equal(takeOutKeyOf(id, entry), "a\u001fb", id);
  for (const id of ["throwback-1y", "throwback-3m", "releases-for-you", "global-top"] as const)
    assert.equal(takeOutKeyOf(id, entry), null, id);
  const lists = { "never-played": [{ key: "a\u001fb", at: NOW }] };
  assert.equal(isTakenOutOf(lists, "throwback-1y", "a\u001fb"), false);
});

test("each playlist keeps its list under a synced setting of its own", () => {
  assert.equal(
    takenOutSetting("forgotten-favorites"),
    "settings.smartTakenOut.forgotten-favorites",
  );
  assert.equal(takenOutSetting("just-arrived"), "settings.smartTakenOut.just-arrived");
  assert.equal(takenOutSetting("never-played"), "settings.smartTakenOut.never-played");
});

test("an entry stored by id names no song: it stays as it came, uncounted and unlisted", () => {
  const old = [{ key: "#7", at: 1 }];
  const list = takeOutSong(old, "a\u001fb\u001fc", 2)!;
  assert.deepEqual(list, [
    { key: "a\u001fb\u001fc", at: 2 },
    { key: "#7", at: 1 },
  ]);
  assert.deepEqual(takenOutSongs(list), [{ key: "a\u001fb\u001fc", at: 2 }]);
  assert.deepEqual(restoreTakenOut(list, ["a\u001fb\u001fc"]), old);
  assert.deepEqual(parseTakenOut(storedTakenOut(list)), list);
  assert.deepEqual(takenOutSongs(old), []);
  // A song with only a Library song's # in its title is still a song.
  assert.deepEqual(takenOutSongs([{ key: "#1\u001fx", at: 1 }]), [{ key: "#1\u001fx", at: 1 }]);
});

test("the newest song taken out comes first, and Undo or Restore brings songs back", () => {
  const one = takeOutSong([], "a", 1)!;
  const two = takeOutSong(one, "b", 2)!;
  assert.deepEqual(two, [
    { key: "b", at: 2 },
    { key: "a", at: 1 },
  ]);
  assert.deepEqual(restoreTakenOut(two, ["b"]), [{ key: "a", at: 1 }]);
  assert.deepEqual(restoreTakenOut(two, ["a", "b"]), []);
  // Restoring a song not in the list leaves the list as it was.
  assert.equal(restoreTakenOut(two, ["c"]), two);
});

test("the list survives a round trip through its setting; nothing taken out stores nothing", () => {
  const list = [
    { key: "album\u001fartist\u001ftitle\u001f1.3", at: NOW },
    { key: "#12", at: NOW - 1000 },
  ];
  assert.deepEqual(parseTakenOut(storedTakenOut(list)), list);
  assert.equal(storedTakenOut([]), null);
  assert.deepEqual(parseTakenOut(null), []);
});

test("a stored list that isn't one reads as none, and bad entries are left out", () => {
  assert.deepEqual(parseTakenOut("not json"), []);
  assert.deepEqual(parseTakenOut('{"a":1}'), []);
  assert.deepEqual(
    parseTakenOut(JSON.stringify([["a", 1], ["", 2], [3, 4], ["b", "x"], "c", ["a", 5], ["d", 6]])),
    [
      { key: "a", at: 1 },
      { key: "d", at: 6 },
    ],
  );
});

/** A recording key as long as a real one with a long album and title, at [index]. */
const longKey = (index: number) =>
  `the very best of the greatest hits collection ${index}\u001fthe band with a long name\u001fa song with a title of some length ${index}\u001f1.${index % 20}`;

test("a long list fits one synced setting until it reaches the sync service's longest value", () => {
  let list: readonly { key: string; at: number }[] = [];
  let count = 0;
  for (;;) {
    const next = takeOutSong(list, longKey(count), NOW + count);
    if (next === null) break;
    list = next;
    count += 1;
  }
  const stored = storedTakenOut(list)!;
  assert.ok(stored.length <= SYNCED_VALUE_MAX);
  assert.equal(SYNCED_VALUE_MAX, 16_384);
  // About 60 characters of key: well over a hundred songs per playlist.
  assert.ok(count >= 100, `${count} songs fit`);
  assert.deepEqual(parseTakenOut(stored), list);
  // Past it, the song stays in, and the list is as it was.
  assert.equal(takeOutSong(list, longKey(count), NOW), null);
  // Short keys go much further.
  let short: readonly { key: string; at: number }[] = [];
  for (let index = 0; index < 400; index++) short = takeOutSong(short, `#${index}`, NOW) ?? short;
  assert.equal(short.length, 400);
});

test("taking out, the list and its menu read in both languages", () => {
  const name = (strings: typeof en) => madeForYouName("forgotten-favorites", strings);
  assert.equal(en.madeForYou.takenOut.toast(name(en)), "Removed from Forgotten favorites");
  assert.equal(ptBR.madeForYou.takenOut.toast(name(ptBR)), "Tirada de Favoritas esquecidas");
  assert.equal(en.madeForYou.takenOut.title, "Removed from This Playlist");
  assert.equal(ptBR.madeForYou.takenOut.title, "Tiradas desta playlist");
  assert.equal(en.madeForYou.takenOut.removedOn("Dec 3"), "Removed on Dec 3");
  assert.equal(ptBR.madeForYou.takenOut.removedOn("3 de dez."), "Tirada em 3 de dez.");
  assert.equal(en.madeForYou.takenOut.restore, "Restore");
  assert.equal(ptBR.madeForYou.takenOut.restore, "Restaurar");
  assert.equal(en.madeForYou.takenOut.empty, "Empty List");
  assert.equal(ptBR.madeForYou.takenOut.empty, "Esvaziar lista");
  assert.equal(en.madeForYou.takenOut.emptyQuestion, "Empty the list?");
  assert.equal(ptBR.madeForYou.takenOut.emptyQuestion, "Esvaziar a lista?");
  assert.equal(
    en.madeForYou.takenOut.emptyMessage(name(en)),
    "All these songs can come back to Forgotten favorites.",
  );
  assert.equal(
    ptBR.madeForYou.takenOut.emptyMessage(name(ptBR)),
    "Todas estas músicas podem voltar para Favoritas esquecidas.",
  );
  assert.equal(
    en.madeForYou.takenOut.full(name(en)),
    "Can't remove more songs from Forgotten favorites. Restore some first.",
  );
  assert.equal(
    ptBR.madeForYou.takenOut.full(name(ptBR)),
    "Não dá para tirar mais músicas de Favoritas esquecidas. Restaure algumas antes.",
  );
  assert.equal(en.madeForYou.takenOut.actions, "List actions");
  assert.equal(ptBR.madeForYou.takenOut.actions, "Ações da lista");
});

test("a page shown before a song was taken out finds it by its recording key", () => {
  const lists = {
    "never-played": [
      { key: "k2", at: NOW },
      { key: "#3", at: NOW },
    ],
  };
  assert.equal(isTakenOutOf(lists, "never-played", "k2"), true);
  assert.equal(isTakenOutOf(lists, "never-played", "k3"), false);
  assert.equal(isTakenOutOf(lists, "never-played", undefined), false);
  assert.equal(isTakenOutOf(lists, "just-arrived", "k2"), false);
  assert.equal(isTakenOutOf(lists, "throwback-1y", "k2"), false);
});

/** [favorites] as the owner's rules read them: the same songs with their length. */
const smartFavorites: SmartSong[] = favorites.map((song) => ({ ...song, durationMs: 180_000 }));

/** Forgotten favorites by the owner's rules: 3 months instead of 6, still 50, played longest ago. */
const threeMonths: SmartRules = {
  match: "all",
  rules: [
    { field: "favorite", op: "is", value: null },
    { field: "lastPlayed", op: "moreThan", value: { count: 3, unit: "month" } },
  ],
  limit: { count: 50, keep: "playedLongestAgo" },
};

const songTwoOut = {
  lists: { "forgotten-favorites": [{ key: "album 2\u001fsomeone\u001fsong 2", at: NOW }] },
  arrivedKeys: new Map(),
} as const;

test("a song taken out stays out whatever the owner's rules, and the next one takes its place", () => {
  const ruled = (over: Partial<MadeForYouInputs<MadeForYouSong>>) =>
    of("forgotten-favorites", {
      listening: favorites,
      smartSongs: smartFavorites,
      smartRules: { "forgotten-favorites": { kind: "rules", rules: threeMonths } },
      ...over,
    });
  assert.equal(ruled({})?.at(-1), 50);
  const after = ruled({ takenOut: songTwoOut });
  assert.equal(after?.length, 50);
  assert.equal(after?.includes(2), false);
  assert.deepEqual(after?.slice(0, 3), [1, 3, 4]);
  assert.equal(after?.at(-1), 51);
  assert.ok(
    madeForYouSongsToRead({
      ...inputs({ listening: favorites, takenOut: songTwoOut }),
      smartSongs: smartFavorites,
      smartRules: { "forgotten-favorites": { kind: "rules", rules: threeMonths } },
    }).includes(51),
  );
});

test("going back to Wave's own rules keeps the songs taken out out", () => {
  const original = of("forgotten-favorites", {
    listening: favorites,
    smartSongs: smartFavorites,
    smartRules: {},
    takenOut: songTwoOut,
  });
  assert.equal(original?.includes(2), false);
  assert.equal(original?.at(-1), 51);
});
