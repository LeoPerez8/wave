import assert from "node:assert/strict";
import { test as nodeTest } from "node:test";

import { en } from "./catalogueEn.ts";
import { ptBR } from "./cataloguePtBr.ts";
import {
  forgottenFavoritesBefore,
  isMadeForYouId,
  justArrivedFrom,
  madeForYouEmpty,
  madeForYouHomeCards,
  madeForYouName,
  madeForYouPlaylists,
  madeForYouSongsToRead,
  madeForYouSummary,
  type MadeForYouInputs,
  type MadeForYouPlaylist,
} from "./index.ts";
import { inZone, zoned } from "./testZone.ts";

interface Song {
  readonly id: number;
  readonly addedAt: number;
}

// Local days around a daylight-saving change: New York moved its clocks on 8 March 2026.
const NEW_YORK = "America/New_York";
// Register here so node:test attributes the timing to this file.
const test = (name: string, run: () => void | Promise<void>) =>
  nodeTest(name, inZone(NEW_YORK, run));

const at = (month: number, day: number, hour = 0, minute = 0) =>
  zoned(NEW_YORK, () => new Date(2026, month - 1, day, hour, minute).getTime());

const NOW = at(12, 17, 15);

const inputs = (over: Partial<MadeForYouInputs<Song>> = {}): MadeForYouInputs<Song> => ({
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

const justArrived = (over: Partial<MadeForYouInputs<Song>> = {}) =>
  madeForYouPlaylists(inputs(over)).find((playlist) => playlist.id === "just-arrived")!;

const ids = (playlist: MadeForYouPlaylist<Song>) =>
  playlist.songs.map((entry) => (entry.source === "library" ? entry.track.id : null));

test("Just arrived starts at local midnight 30 days before today, whatever the hour now", () => {
  assert.equal(justArrivedFrom(NOW), at(11, 17));
  assert.equal(justArrivedFrom(at(12, 17, 23, 59)), at(11, 17));
  assert.equal(justArrivedFrom(at(12, 18, 0, 1)), at(11, 18));
  const songs = [
    { id: 1, addedAt: at(11, 16, 23, 59) },
    { id: 2, addedAt: at(11, 17) },
    { id: 3, addedAt: at(12, 17, 14) },
  ];
  assert.deepEqual(ids(justArrived({ arrived: songs })), [3, 2]);
  // The list moves on at local midnight, not 24 hours after a song was added.
  assert.deepEqual(ids(justArrived({ now: at(12, 18, 0, 1), arrived: songs })), [3]);
});

test("the 30 days are calendar days across a daylight-saving change", () => {
  const now = at(4, 1, 9);
  assert.equal(justArrivedFrom(now), at(3, 2));
  const songs = [
    { id: 1, addedAt: at(3, 1, 23, 30) },
    { id: 2, addedAt: at(3, 2, 0, 30) },
  ];
  assert.deepEqual(ids(justArrived({ now, arrived: songs })), [2]);
});

test("Just arrived is newest first with no limit, ties by date added then id", () => {
  const day = at(12, 10, 12);
  const songs = [
    { id: 9, addedAt: day },
    { id: 4, addedAt: day },
    { id: 7, addedAt: day + 1 },
    ...Array.from({ length: 120 }, (_, index) => ({ id: 100 + index, addedAt: at(12, 1) })),
  ];
  const listed = ids(justArrived({ arrived: songs }));
  assert.deepEqual(listed.slice(0, 3), [7, 4, 9]);
  assert.equal(listed.length, 123);
  assert.deepEqual(listed.slice(3, 5), [100, 101]);
});

test("a disliked song is never in Just arrived", () => {
  const songs = [
    { id: 1, addedAt: at(12, 15) },
    { id: 2, addedAt: at(12, 16) },
  ];
  assert.deepEqual(ids(justArrived({ arrived: songs, disliked: (song) => song.id === 2 })), [1]);
});

test("Home's section has a card per playlist with songs, and none when all are empty", () => {
  const empty = madeForYouPlaylists(inputs({ arrived: [{ id: 1, addedAt: at(10, 1) }] }));
  assert.deepEqual(madeForYouHomeCards(empty), []);
  const one = madeForYouPlaylists(inputs({ arrived: [{ id: 1, addedAt: at(12, 1) }] }));
  assert.deepEqual(
    madeForYouHomeCards(one).map((playlist) => playlist.id),
    ["just-arrived"],
  );
});

test("names, the summary line and the empty sentence read in both languages", () => {
  assert.equal(madeForYouName("just-arrived", en), "Just arrived");
  assert.equal(madeForYouName("just-arrived", ptBR), "Chegaram há pouco");
  assert.equal(madeForYouSummary("just-arrived", en, NOW), "Added in the last 30 days");
  assert.equal(madeForYouSummary("just-arrived", ptBR, NOW), "Adicionadas nos últimos 30 dias");
  assert.equal(
    madeForYouEmpty("just-arrived", en, NOW),
    "Nothing new in your Library in the last 30 days.",
  );
  assert.equal(
    madeForYouEmpty("just-arrived", ptBR, NOW),
    "Nada novo na Biblioteca nos últimos 30 dias.",
  );
});

test("a page knows its playlist's id, and not another's", () => {
  assert.equal(isMadeForYouId("just-arrived"), true);
  assert.equal(isMadeForYouId("releases-for-you"), true);
  assert.equal(isMadeForYouId("global-top"), true);
  assert.equal(isMadeForYouId("never-played-someday"), false);
  assert.equal(isMadeForYouId(""), false);
});

// Forgotten favorites and Never played (#2425) read every Library song's listening in one light
// read, pick their songs from it, and take the full rows of only those they picked.

interface Heard extends Song {
  readonly recordingKey: string | null;
  readonly lastCountedAt: number | null;
  readonly countedBeforeToday: boolean;
  readonly starredAt: number | null;
}

const heard = (id: number, over: Partial<Heard> = {}): Heard => ({
  id,
  addedAt: at(1, 1),
  recordingKey: `song ${id}|someone`,
  lastCountedAt: null,
  countedBeforeToday: false,
  starredAt: null,
  ...over,
});

/** The playlists at [now] from [listening], each picked song's row being its listening. */
const picked = (listening: readonly Heard[], over: Partial<MadeForYouInputs<Song>> = {}) => {
  const now = over.now ?? NOW;
  const disliked = over.disliked ?? (() => false);
  const wanted = new Set(madeForYouSongsToRead({ now, listening, disliked }));
  const rows = new Map(listening.filter((song) => wanted.has(song.id)).map((s) => [s.id, s]));
  return madeForYouPlaylists(inputs({ listening, rows, ...over }));
};

const forgotten = (listening: readonly Heard[], over: Partial<MadeForYouInputs<Song>> = {}) =>
  ids(picked(listening, over).find((playlist) => playlist.id === "forgotten-favorites")!);

const neverPlayed = (listening: readonly Heard[], over: Partial<MadeForYouInputs<Song>> = {}) =>
  ids(picked(listening, over).find((playlist) => playlist.id === "never-played")!);

test("a favorite never played is forgotten 6 calendar months after its star, not the day after", () => {
  const songs = [
    heard(1, { starredAt: at(5, 10, 20) }),
    heard(2, { starredAt: at(12, 16, 9) }),
    heard(3, { starredAt: at(6, 17, 23, 59) }),
    heard(4, { starredAt: at(6, 18, 0, 1) }),
  ];
  // Today is 17 Dec: 17 June is 6 months ago, 18 June isn't yet.
  assert.deepEqual(forgotten(songs), [1, 3]);
  assert.equal(forgottenFavoritesBefore(NOW), at(6, 18));
  // At midnight the window moves a day.
  assert.deepEqual(forgotten(songs, { now: at(12, 18, 0, 1) }), [1, 3, 4]);
});

test("a played favorite's last activity is its latest counted play, whenever it was starred", () => {
  const songs = [
    heard(1, { starredAt: at(1, 2), lastCountedAt: at(7, 1), countedBeforeToday: true }),
    heard(2, { starredAt: at(12, 1), lastCountedAt: at(3, 3), countedBeforeToday: true }),
    heard(3, { starredAt: at(1, 2), lastCountedAt: at(12, 17, 10) }),
    heard(4, { lastCountedAt: at(2, 2), countedBeforeToday: true }),
  ];
  // 1 was played 5 months ago; 2 was starred this month but last played in March; 4 is no favorite.
  assert.deepEqual(forgotten(songs), [2]);
});

test("a day the month 6 back doesn't have becomes its last day", () => {
  const now = at(8, 31, 12);
  assert.equal(forgottenFavoritesBefore(now), at(3, 1));
  const songs = [heard(1, { starredAt: at(2, 28, 22) }), heard(2, { starredAt: at(3, 1, 8) })];
  assert.deepEqual(forgotten(songs, { now }), [1]);
});

test("Forgotten favorites is oldest activity first, up to 50, ties newest added then id", () => {
  const songs = [
    heard(1, { starredAt: at(3, 1), addedAt: at(1, 1) }),
    heard(2, { starredAt: at(3, 1), addedAt: at(1, 5) }),
    heard(3, { starredAt: at(2, 1), lastCountedAt: at(2, 20), countedBeforeToday: true }),
    heard(4, { starredAt: at(1, 1), lastCountedAt: at(1, 20), countedBeforeToday: true }),
    ...Array.from({ length: 60 }, (_, index) => heard(100 + index, { starredAt: at(5, 1) })),
  ];
  const listed = forgotten(songs);
  assert.equal(listed.length, 50);
  assert.deepEqual(listed.slice(0, 5), [4, 3, 2, 1, 100]);
});

test("a song with no counted play before today is a Never played candidate, 50 a day at most", () => {
  const songs = [
    heard(1, { lastCountedAt: at(3, 1), countedBeforeToday: true }),
    heard(2),
    heard(3, { lastCountedAt: at(12, 17, 9) }),
    heard(4, { lastCountedAt: at(12, 17, 9), countedBeforeToday: true }),
  ];
  assert.deepEqual(neverPlayed(songs).sort(), [2, 3]);
  const many = Array.from({ length: 80 }, (_, index) => heard(index + 1));
  assert.equal(neverPlayed(many).length, 50);
});

test("Never played's pick is the same all day, and another the next day", () => {
  const songs = Array.from({ length: 200 }, (_, index) => heard(index + 1));
  const morning = neverPlayed(songs, { now: at(12, 17, 0, 1) });
  assert.deepEqual(neverPlayed(songs, { now: at(12, 17, 23, 59) }), morning);
  const tomorrow = neverPlayed(songs, { now: at(12, 18, 0, 1) });
  assert.notDeepEqual(tomorrow, morning);
  assert.notDeepEqual([...tomorrow].sort(), [...morning].sort());
});

test("two phones pick the same songs: the draw scores the recording key, not the id", () => {
  const here = Array.from({ length: 120 }, (_, index) => heard(index + 1));
  const there = here.map((song) => ({ ...song, id: song.id + 5000 }));
  assert.deepEqual(
    neverPlayed(there).map((id) => id! - 5000),
    neverPlayed(here),
  );
});

test("a song added mid-day swaps at most one of the pick, the rest keeping their order", () => {
  const songs = Array.from({ length: 150 }, (_, index) => heard(index + 1));
  const before = neverPlayed(songs);
  for (let added = 1000; added < 1040; added++) {
    const after = neverPlayed([...songs, heard(added, { addedAt: at(12, 17, 14) })]);
    assert.equal(after.length, 50);
    const left = before.filter((id) => !after.includes(id));
    assert.ok(left.length <= 1, `song ${added} swapped ${left.length}`);
    assert.deepEqual(
      after.filter((id) => id !== added),
      before.filter((id) => !left.includes(id)),
    );
  }
});

test("a Never played song played today stays until tomorrow", () => {
  const songs = Array.from({ length: 120 }, (_, index) => heard(index + 1));
  const today = neverPlayed(songs);
  const played = today[7]!;
  const after = songs.map((song) =>
    song.id === played ? { ...song, lastCountedAt: at(12, 17, 15, 30) } : song,
  );
  assert.deepEqual(neverPlayed(after, { now: at(12, 17, 15, 31) }), today);
  // Tomorrow its play was before today.
  const next = after.map((song) =>
    song.id === played ? { ...song, countedBeforeToday: true } : song,
  );
  assert.equal(neverPlayed(next, { now: at(12, 18, 9) }).includes(played), false);
});

test("a disliked song is in neither Forgotten favorites nor Never played", () => {
  const songs = [heard(1, { starredAt: at(1, 5) }), heard(2, { starredAt: at(1, 6) }), heard(3)];
  const disliked = (song: { readonly id: number }) => song.id !== 3 && song.id !== 2;
  assert.deepEqual(forgotten(songs, { disliked }), [2]);
  assert.deepEqual(neverPlayed(songs, { disliked }).sort(), [2, 3]);
});

test("a picked song whose row isn't read yet is left out rather than drawn blank", () => {
  const songs = [heard(1, { starredAt: at(1, 5) }), heard(2)];
  const playlists = madeForYouPlaylists(inputs({ listening: songs, rows: new Map() }));
  assert.deepEqual(
    playlists.map((playlist) => [playlist.id, playlist.songs.length]),
    [
      ["releases-for-you", 0],
      ["global-top", 0],
      ["forgotten-favorites", 0],
      ["just-arrived", 0],
      ["never-played", 0],
    ],
  );
});

test("Home's cards keep the section's order: Forgotten favorites, Just arrived, Never played", () => {
  const songs = [heard(1, { starredAt: at(1, 5) }), heard(2, { addedAt: at(12, 10) })];
  const playlists = picked(songs, { arrived: [{ id: 2, addedAt: at(12, 10) }] });
  assert.deepEqual(
    madeForYouHomeCards(playlists).map((playlist) => playlist.id),
    ["forgotten-favorites", "just-arrived", "never-played"],
  );
});

test("Forgotten favorites and Never played read in both languages", () => {
  assert.equal(madeForYouName("forgotten-favorites", en), "Forgotten favorites");
  assert.equal(madeForYouName("forgotten-favorites", ptBR), "Favoritas esquecidas");
  assert.equal(madeForYouName("never-played", en), "Never played");
  assert.equal(madeForYouName("never-played", ptBR), "Nunca tocadas");
  assert.equal(
    madeForYouSummary("forgotten-favorites", en, NOW),
    "Not played for 6 months or more",
  );
  assert.equal(madeForYouSummary("forgotten-favorites", ptBR, NOW), "Sem tocar há 6 meses ou mais");
  assert.equal(madeForYouSummary("never-played", en, NOW), "Every day · 50 never played");
  assert.equal(madeForYouSummary("never-played", ptBR, NOW), "Todo dia · 50 nunca tocadas");
  assert.equal(
    madeForYouEmpty("forgotten-favorites", en, NOW),
    "You've played all your favorites in the last 6 months.",
  );
  assert.equal(
    madeForYouEmpty("forgotten-favorites", ptBR, NOW),
    "Você tocou todas as suas favoritas nos últimos 6 meses.",
  );
  assert.equal(
    madeForYouEmpty("never-played", en, NOW),
    "You've played every song in your Library.",
  );
  assert.equal(
    madeForYouEmpty("never-played", ptBR, NOW),
    "Você já tocou todas as músicas da Biblioteca.",
  );
  assert.equal(isMadeForYouId("forgotten-favorites"), true);
  assert.equal(isMadeForYouId("never-played"), true);
});
