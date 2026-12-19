// Local days around a daylight-saving change: New York moved its clocks on 8 March 2026.
process.env.TZ = "America/New_York";
import assert from "node:assert/strict";
import { test } from "node:test";

import { en } from "./catalogueEn.ts";
import { ptBR } from "./cataloguePtBr.ts";
import {
  isMadeForYouId,
  justArrivedFrom,
  madeForYouEmpty,
  madeForYouHomeCards,
  madeForYouName,
  madeForYouPlaylists,
  madeForYouSummary,
  type MadeForYouInputs,
  type MadeForYouPlaylist,
} from "./index.ts";

interface Song {
  readonly id: number;
  readonly addedAt: number;
}

const at = (month: number, day: number, hour = 0, minute = 0) =>
  new Date(2026, month - 1, day, hour, minute).getTime();

const NOW = at(12, 17, 15);

const inputs = (over: Partial<MadeForYouInputs<Song>> = {}): MadeForYouInputs<Song> => ({
  now: NOW,
  arrived: [],
  disliked: () => false,
  dislikedVideo: () => false,
  ytMusic: false,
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
  assert.equal(madeForYouSummary("just-arrived", en), "Added in the last 30 days");
  assert.equal(madeForYouSummary("just-arrived", ptBR), "Adicionadas nos últimos 30 dias");
  assert.equal(
    madeForYouEmpty("just-arrived", en),
    "Nothing new in your Library in the last 30 days.",
  );
  assert.equal(
    madeForYouEmpty("just-arrived", ptBR),
    "Nada novo na Biblioteca nos últimos 30 dias.",
  );
});

test("a page knows its playlist's id, and not another's", () => {
  assert.equal(isMadeForYouId("just-arrived"), true);
  assert.equal(isMadeForYouId("never-played-someday"), false);
  assert.equal(isMadeForYouId(""), false);
});
