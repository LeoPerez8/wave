import assert from "node:assert/strict";
import { test as nodeTest } from "node:test";

import { en } from "./catalogueEn.ts";
import { ptBR } from "./cataloguePtBr.ts";
import {
  madeForYouEmpty,
  madeForYouHomeCards,
  madeForYouLoading,
  madeForYouName,
  madeForYouPlaylists,
  releasesForYouPlaylist,
  madeForYouReleaseLine,
  madeForYouSummary,
  parseKeptReleasesForYou,
  RELEASES_FOR_YOU_ARTISTS,
  releasesForYouArtists,
  releasesForYouDue,
  releasesForYouWindow,
  storedKeptReleasesForYou,
  type EntityPlayTotals,
  type FollowRelease,
  type MadeForYouInputs,
  type MadeForYouRelease,
} from "./index.ts";
import { inZone, zoned } from "./testZone.ts";

interface Song {
  readonly id: number;
  readonly addedAt: number;
}

interface Stream {
  readonly videoId: string;
}

// Local days around a daylight-saving change: New York moved its clocks on 8 March 2026.
const NEW_YORK = "America/New_York";
// Register here so node:test attributes the timing to this file.
const test = (name: string, run: () => void | Promise<void>) =>
  nodeTest(name, inZone(NEW_YORK, run));

const DAY = 86_400_000;

const at = (month: number, day: number, hour = 0) =>
  zoned(NEW_YORK, () => new Date(2026, month - 1, day, hour).getTime());

const NOW = at(12, 17, 15);

/** A release of the kept lookup: a Library album's songs, YT Music's, or neither. */
const release = (
  key: string,
  releaseDate: string,
  over: Partial<MadeForYouRelease<Song, Stream>> = {},
): MadeForYouRelease<Song, Stream> => ({
  key,
  artistKey: "artist",
  type: "album",
  releaseDate,
  library: null,
  ytMusic: null,
  ...over,
});

/** [titles] as YT Music's songs of the release [key], video ids `key:1`, `key:2`… */
const streamed = (key: string, ...titles: string[]) =>
  titles.map((title, index) => ({ title, song: { videoId: `${key}:${index + 1}` } }));

/** [titles] as a Library album's songs, ids from [first] on. */
const filed = (first: number, ...titles: string[]) =>
  titles.map((title, index) => ({ title, song: { id: first + index, addedAt: at(12, 1) } }));

const inputs = (
  releases: readonly MadeForYouRelease<Song, Stream>[] | null,
  over: Partial<MadeForYouInputs<Song, Stream>> = {},
): MadeForYouInputs<Song, Stream> => ({
  now: NOW,
  arrived: [],
  listening: [],
  rows: new Map(),
  disliked: () => false,
  dislikedStream: () => false,
  ytMusic: true,
  releases: releases === null ? null : { releases, hidden: [] },
  chart: null,
  chartCopies: { byVideo: new Map(), byRecording: new Map() },
  ...over,
});

const releasesForYou = (
  releases: readonly MadeForYouRelease<Song, Stream>[] | null,
  over: Partial<MadeForYouInputs<Song, Stream>> = {},
) => madeForYouPlaylists(inputs(releases, over)).find((list) => list.id === "releases-for-you")!;

/** The playlist's songs as `id` (Library) or `videoId` (YT Music). */
const listed = (
  releases: readonly MadeForYouRelease<Song, Stream>[] | null,
  over: Partial<MadeForYouInputs<Song, Stream>> = {},
) =>
  releasesForYou(releases, over).songs.map((entry) =>
    entry.source === "library" ? entry.track.id : entry.song.videoId,
  );

test("the Home shortcut needs only the release inputs of the same smart playlist", () => {
  const releases = [
    release("a", "2026-12-15", { ytMusic: streamed("a", "A") }),
    release("b", "2026-12-12", { library: filed(1, "B") }),
  ];
  for (const ytMusic of [true, false]) {
    const { now, disliked, dislikedStream, releases: kept } = inputs(releases);
    assert.deepEqual(
      releasesForYouPlaylist({ now, disliked, dislikedStream, ytMusic, releases: kept }),
      releasesForYou(releases, { ytMusic }),
    );
  }
});

test("releases are newest first (tie: the key), each one's songs in album order", () => {
  const releases = [
    release("b", "2026-12-10", { ytMusic: streamed("b", "B1", "B2") }),
    release("c", "2026-12-15", { ytMusic: streamed("c", "C1", "C2", "C3") }),
    release("a", "2026-12-10", { ytMusic: streamed("a", "A1") }),
  ];
  assert.deepEqual(listed(releases), ["c:1", "c:2", "c:3", "a:1", "b:1", "b:2"]);
  const songs = releasesForYou(releases).songs;
  // Each release's first song carries its line.
  assert.deepEqual(
    songs.map((entry) => [entry.release?.key, entry.release?.first]),
    [
      ["c", true],
      ["c", false],
      ["c", false],
      ["a", true],
      ["b", true],
      ["b", false],
    ],
  );
  assert.equal(songs[0]!.release?.type, "album");
  assert.equal(songs[0]!.release?.releasedAt, at(12, 15));
});

const titles = (count: number, prefix: string) =>
  Array.from({ length: count }, (_, index) => `${prefix}${index + 1}`);

test("the list stops at 50 songs, in the middle of an album", () => {
  const releases = [
    release("new", "2026-12-16", { ytMusic: streamed("new", ...titles(30, "N")) }),
    release("old", "2026-12-01", { ytMusic: streamed("old", ...titles(30, "O")) }),
  ];
  const songs = listed(releases);
  assert.equal(songs.length, 50);
  assert.equal(songs[29], "new:30");
  assert.equal(songs[30], "old:1");
  assert.equal(songs[49], "old:20");
});

test("a song on a single and on its later album goes in once, under the album", () => {
  const releases = [
    release("single", "2026-11-25", {
      type: "single",
      ytMusic: streamed("single", "Night Drive (feat. Someone)"),
    }),
    release("album", "2026-12-12", {
      ytMusic: streamed("album", "Intro", "night drive", "Outro"),
    }),
  ];
  assert.deepEqual(listed(releases), ["album:1", "album:2", "album:3"]);
  // Another artist's song of the same title is another song.
  const other = release("other", "2026-11-25", {
    artistKey: "someone else",
    ytMusic: streamed("other", "Night Drive"),
  });
  assert.deepEqual(listed([...releases, other]), ["album:1", "album:2", "album:3", "other:1"]);
});

test("a joint release, kept once for each of its artists, is in once: a song goes in once", () => {
  const joint = (artistKey: string) =>
    release("deezer:1", "2026-12-12", {
      artistKey,
      type: "single",
      library: filed(1, "Together", "Together (Remix)"),
    });
  const songs = listed([joint("a"), joint("b")]);
  assert.deepEqual(songs, [1, 2]);
  // One release line, and no song twice for the list's keys.
  assert.deepEqual(
    releasesForYou([joint("a"), joint("b")]).songs.map((entry) => entry.release?.first),
    [true, false],
  );
  // Its song on one of its artists' later album goes in once, under the album.
  const album = release("deezer:2", "2026-12-14", {
    artistKey: "b",
    ytMusic: streamed("deezer:2", "Intro", "Together"),
  });
  assert.deepEqual(listed([joint("a"), album, joint("b")]), ["deezer:2:1", "deezer:2:2", 2]);
});

test("a Library song on two releases goes in once", () => {
  const releases = [
    release("deluxe", "2026-12-14", { library: filed(1, "One", "Two") }),
    release("standard", "2026-12-12", { artistKey: "other", library: filed(1, "Uno", "Two") }),
  ];
  assert.deepEqual(listed(releases), [1, 2]);
});

test("a release hidden in the follow feed stays out", () => {
  const releases = [
    release("kept", "2026-12-12", { ytMusic: streamed("kept", "K") }),
    release("hidden", "2026-12-14", { ytMusic: streamed("hidden", "H") }),
  ];
  assert.deepEqual(
    releasesForYou(null, { releases: { releases, hidden: ["hidden"] } }).songs.length,
    1,
  );
  assert.deepEqual(listed(null, { releases: { releases, hidden: ["hidden"] } }), ["kept:1"]);
});

test("a disliked song is out, a Library one or a streamed one, and its release's line moves on", () => {
  const releases = [
    release("lib", "2026-12-14", { library: filed(10, "L1", "L2") }),
    release("yt", "2026-12-12", { ytMusic: streamed("yt", "Y1", "Y2") }),
  ];
  const songs = releasesForYou(releases, {
    disliked: (song) => song.id === 10,
    dislikedStream: (song) => song.videoId === "yt:1",
  }).songs;
  assert.deepEqual(
    songs.map((entry) => (entry.source === "library" ? entry.track.id : entry.song.videoId)),
    [11, "yt:2"],
  );
  assert.deepEqual(
    songs.map((entry) => entry.release?.first),
    [true, true],
  );
});

test("a release in the Library plays from its files; YT Music's songs only stand in for one it lacks", () => {
  const releases = [
    release("both", "2026-12-14", {
      library: filed(1, "One", "Two"),
      ytMusic: streamed("both", "One", "Two"),
    }),
    release("streamed", "2026-12-12", { ytMusic: streamed("streamed", "S") }),
    release("nowhere", "2026-12-13"),
  ];
  assert.deepEqual(listed(releases), [1, 2, "streamed:1"]);
  // With YT Music off, only what the Library has.
  assert.deepEqual(listed(releases, { ytMusic: false }), [1, 2]);
});

test("a played song stays: nothing about plays leaves a song out", () => {
  const releases = [release("lib", "2026-12-14", { library: filed(1, "Played", "Not yet") })];
  const played = {
    id: 1,
    addedAt: at(12, 1),
    recordingKey: null,
    lastCountedAt: at(12, 16),
    countedBeforeToday: true,
    starredAt: null,
  };
  assert.deepEqual(listed(releases, { listening: [played] }), [1, 2]);
});

test("releases count from local midnight 30 days ago to today, none still to come", () => {
  const releases = [
    release("today", "2026-12-17", { ytMusic: streamed("today", "T") }),
    release("first", "2026-11-17", { ytMusic: streamed("first", "F") }),
    release("too old", "2026-11-16", { ytMusic: streamed("too old", "O") }),
    release("coming", "2026-12-18", { ytMusic: streamed("coming", "C") }),
    release("unknown day", "2026", { ytMusic: streamed("unknown day", "U") }),
  ];
  assert.deepEqual(listed(releases), ["today:1", "first:1"]);
  // At one minute past midnight the window has moved on a day.
  assert.deepEqual(listed(releases, { now: at(12, 18, 0) + 60_000 }), ["coming:1", "today:1"]);
});

test("before the first lookup answers it is loading, and has no Home card until it has songs", () => {
  const loading = releasesForYou(null);
  assert.equal(loading.status, "loading");
  assert.deepEqual(loading.songs, []);
  assert.deepEqual(
    madeForYouHomeCards(madeForYouPlaylists(inputs(null))).map((list) => list.id),
    [],
  );
  const empty = madeForYouPlaylists(inputs([]));
  assert.equal(empty.find((list) => list.id === "releases-for-you")!.status, "ready");
  assert.deepEqual(madeForYouHomeCards(empty), []);
  const one = madeForYouPlaylists(
    inputs([release("a", "2026-12-12", { ytMusic: streamed("a", "A") })], {
      arrived: [{ id: 1, addedAt: at(12, 1) }],
    }),
  );
  // Home's order: New releases for you before Just arrived.
  assert.deepEqual(
    madeForYouHomeCards(one).map((list) => list.id),
    ["releases-for-you", "just-arrived"],
  );
});

const artist = (
  id: number | string,
  countedPlays: number,
  over: Partial<EntityPlayTotals> = {},
) => ({
  id,
  sortKey: String(id),
  countedPlays,
  listenedMs: countedPlays * 180_000,
  latestPlayAt: NOW,
  ...over,
});

test("the artists are the 20 most played in the last 14 days; ties go to time listened, the latest play, the name", () => {
  assert.equal(RELEASES_FOR_YOU_ARTISTS, 20);
  assert.deepEqual(releasesForYouWindow(NOW), { from: NOW - 14 * DAY, to: NOW });
  const many = Array.from({ length: 25 }, (_, index) => artist(`artist ${index}`, 100 - index));
  assert.deepEqual(
    releasesForYouArtists(many).map((entry) => entry.id),
    many.slice(0, 20).map((entry) => entry.id),
  );
  const tied = [
    artist("by name b", 3, { listenedMs: 1, latestPlayAt: 1 }),
    artist("by name a", 3, { listenedMs: 1, latestPlayAt: 1 }),
    artist("latest", 3, { listenedMs: 1, latestPlayAt: 2 }),
    artist("longer", 3, { listenedMs: 2, latestPlayAt: 1 }),
    artist("more plays", 4),
    artist("never counted", 0),
  ];
  assert.deepEqual(
    releasesForYouArtists(tied).map((entry) => entry.id),
    ["more plays", "longer", "latest", "by name a", "by name b"],
  );
});

test("the lookup is due before its first run and 24 hours after the last", () => {
  assert.equal(releasesForYouDue(null, NOW), true);
  assert.equal(releasesForYouDue(NOW - DAY + 1, NOW), false);
  assert.equal(releasesForYouDue(NOW - DAY, NOW), true);
  // A clock set back doesn't wait for it to catch up.
  assert.equal(releasesForYouDue(NOW + DAY, NOW), true);
});

test("the release line names its kind and day in both languages", () => {
  const day = at(12, 12);
  assert.equal(
    madeForYouReleaseLine({ type: "single", releasedAt: day }, en, "en"),
    "Single · Dec 12",
  );
  assert.equal(madeForYouReleaseLine({ type: "ep", releasedAt: day }, en, "en"), "EP · Dec 12");
  assert.equal(
    madeForYouReleaseLine({ type: "album", releasedAt: day }, en, "en"),
    "Album · Dec 12",
  );
  assert.equal(
    madeForYouReleaseLine({ type: "single", releasedAt: day }, ptBR, "pt-BR"),
    "Single · 12 dez",
  );
  assert.equal(
    madeForYouReleaseLine({ type: "album", releasedAt: day }, ptBR, "pt-BR"),
    "Álbum · 12 dez",
  );
});

test("its name, summary, empty sentence, loading and offline lines read in both languages", () => {
  assert.equal(madeForYouName("releases-for-you", en), "New releases for you");
  assert.equal(madeForYouName("releases-for-you", ptBR), "Lançamentos pra você");
  assert.equal(madeForYouSummary("releases-for-you", en), "Every day · from your top 20 artists");
  assert.equal(madeForYouSummary("releases-for-you", ptBR), "Todo dia · dos seus 20 artistas");
  assert.equal(
    madeForYouEmpty("releases-for-you", en),
    "The artists you play most haven't released anything in the last 30 days.",
  );
  assert.equal(
    madeForYouEmpty("releases-for-you", ptBR),
    "Os artistas que você mais ouviu não lançaram nada nos últimos 30 dias.",
  );
  assert.equal(madeForYouLoading("releases-for-you", en), "Looking for new releases…");
  assert.equal(madeForYouLoading("releases-for-you", ptBR), "Procurando lançamentos…");
  // A playlist that reads only the phone is never loading.
  assert.equal(madeForYouLoading("just-arrived", en), null);
  assert.equal(madeForYouLoading("throwback-1y", en), null);
  assert.equal(en.madeForYou.offlineCount(7), "No connection: only the 7 in your Library play");
  assert.equal(ptBR.madeForYou.offlineCount(7), "Sem conexão: tocam só as 7 da Biblioteca");
  assert.equal(en.madeForYou.offlineCount(1), "No connection: only the 1 in your Library plays");
  assert.equal(ptBR.madeForYou.offlineCount(1), "Sem conexão: toca só a 1 da Biblioteca");
  assert.equal(en.madeForYou.offlineCount(0), "None of these songs can play without a connection");
  assert.equal(ptBR.madeForYou.offlineCount(0), "Nenhuma destas músicas toca sem conexão");
});

const keptRelease: FollowRelease = {
  key: "deezer:1",
  artistKey: "artist",
  title: "Release",
  type: "single",
  releaseDate: "2026-12-12",
  artworkUrl: null,
  explicit: false,
  browseId: "MPREb_1",
  videoIds: ["v1"],
  songs: [
    { videoId: "v1", title: "Song", artists: ["Artist"], durationMs: 1000, artworkUrl: null },
  ],
  recordingKeys: [],
  libraryAlbumId: 4,
};

test("the kept lookup reads back as it was stored, and anything else as nothing kept", () => {
  const kept = { ranAt: NOW, releases: [keptRelease], hidden: ["deezer:9"] };
  assert.deepEqual(parseKeptReleasesForYou(storedKeptReleasesForYou(kept)), kept);
  assert.equal(storedKeptReleasesForYou(null), null);
  assert.equal(parseKeptReleasesForYou(null), null);
  assert.equal(parseKeptReleasesForYou("not json"), null);
  assert.equal(parseKeptReleasesForYou(JSON.stringify({ version: 2, ranAt: NOW })), null);
  // A release missing what the page needs is dropped; the rest stay.
  const broken = JSON.stringify({
    version: 1,
    ranAt: NOW,
    hidden: [],
    releases: [keptRelease, { key: "deezer:2" }],
  });
  assert.deepEqual(parseKeptReleasesForYou(broken)?.releases, [keptRelease]);
});
