import assert from "node:assert/strict";
import { test } from "node:test";

import {
  discovery,
  statsWindow,
  type DiscoveryArtistPlays,
  type DiscoveryPlays,
  type DiscoverySourcePlays,
  PLAY_CONTEXT_KINDS,
} from "./index.ts";

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 25, 12);
const window = statsWindow("month", NOW);
const daysAgo = (days: number) => NOW - days * DAY;

const song = (countedPlays: number, firstHeard: number, songId = 0, latest = 0) => ({
  songId,
  countedPlays,
  firstHeard,
  latest,
});

const artist = (
  id: string,
  countedPlays: number,
  firstDaysAgo: number,
  latestDaysAgo: number,
): DiscoveryArtistPlays => ({
  id,
  sortKey: id,
  countedPlays,
  listenedMs: countedPlays * 180_000,
  latestPlayAt: daysAgo(latestDaysAgo),
  firstHeard: firstDaysAgo === Infinity ? 0 : daysAgo(firstDaysAgo),
  firstSong: `${id}'s first`,
});
const source = (
  kind: string | null,
  countedPlays: number,
  ended = countedPlays,
  skipped = 0,
  id: string | null = null,
): DiscoverySourcePlays => ({
  context: kind === null ? null : { kind, id },
  countedPlays,
  ended,
  skipped,
});
const show = (plays: Partial<DiscoveryPlays<DiscoveryArtistPlays>>) =>
  discovery({ songs: [], artists: [], sources: [], ...plays }, window);

test("new songs are ranked by counted plays then recency with no artist cap", () => {
  const songs = Array.from({ length: 13 }, (_, index) =>
    song(13 - index, daysAgo(2), index + 1, daysAgo(index % 2)),
  );
  const shown = show({ songs: [song(100, daysAgo(40), 99, daysAgo(0)), ...songs] });
  assert.deepEqual(
    shown.songs.map(({ songId }) => songId),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
  );
  assert.deepEqual(
    show({ songs: [song(1, 0, 20, NOW), song(2, daysAgo(1), 21, daysAgo(1))] }).songs.map(
      ({ songId }) => songId,
    ),
    [21],
  );
  assert.deepEqual(
    show({
      songs: [song(3, daysAgo(2), 30, daysAgo(3)), song(3, daysAgo(2), 31, daysAgo(1))],
    }).songs.map(({ songId }) => songId),
    [31, 30],
  );
});

test("new music is the share of plays of songs first heard in the period, and how many songs", () => {
  const shown = show({
    songs: [song(20, daysAgo(12)), song(8, daysAgo(1)), song(60, daysAgo(400)), song(12, 0)],
  });
  assert.deepEqual(shown.newMusic, { songs: 2, newPercent: 28, knownPercent: 72 });
});

test("a song first heard as the period starts is new; one an import knew is not", () => {
  assert.equal(show({ songs: [song(5, daysAgo(30)), song(5, 0)] }).newMusic?.songs, 1);
});

test("a little of either side never rounds away", () => {
  assert.deepEqual(show({ songs: [song(1, daysAgo(2)), song(900, 0)] }).newMusic, {
    songs: 1,
    newPercent: 1,
    knownPercent: 99,
  });
  assert.equal(show({ songs: [song(900, daysAgo(2)), song(1, 0)] }).newMusic?.newPercent, 99);
});

test("new music is left out with under 10 plays, nothing new, or nothing known", () => {
  assert.equal(show({ songs: [song(4, daysAgo(2)), song(5, 0)] }).newMusic, null);
  assert.equal(show({ songs: [song(40, 0)] }).newMusic, null);
  assert.equal(show({ songs: [song(40, daysAgo(2))] }).newMusic, null);
});

test("discovered artists are those first heard in the period, the most played first", () => {
  const shown = show({
    artists: [
      artist("korn", 17, 20, 2),
      artist("old", 90, 31, 1),
      artist("imported", 50, Infinity, 1),
      artist("kendrick", 42, 25, 0),
    ],
  });
  assert.deepEqual(
    shown.artists.map(({ id, countedPlays, firstSong, stayed }) => [
      id,
      countedPlays,
      firstSong,
      stayed,
    ]),
    [
      ["kendrick", 42, "kendrick's first", true],
      ["korn", 17, "korn's first", true],
    ],
  );
});

test("an artist stayed when played in the period's last quarter", () => {
  const stayed = (latest: number) =>
    show({ artists: [artist("a", 3, 29, latest)] }).artists[0]?.stayed;
  assert.equal(stayed(7.5), true);
  assert.equal(stayed(7.6), false);
});

test("all discovered artists are available beyond the first ten", () => {
  const artists = Array.from({ length: 14 }, (_, i) => artist(`a${i}`, 20 - i, 9, 1));
  assert.deepEqual(
    show({ artists }).artists.map(({ countedPlays }) => countedPlays),
    [20, 19, 18, 17, 16, 15, 14, 13, 12, 11, 10, 9, 8, 7],
  );
});

test("the five largest sources show, each with its share of plays and the share skipped from it", () => {
  const shown = show({
    sources: [
      source("magic", 38, 100, 23),
      source("songs", 27, 50, 22),
      source("playlist", 14, 26, 12),
      source("artist", 12, 40, 30),
      source("album", 5, 9, 6),
      source("search", 4, 4, 1),
    ],
  });
  assert.deepEqual(shown.sources, [
    { source: "magicQueue", percent: 38, size: 1, skippedPercent: 23 },
    { source: "songs", percent: 27, size: 27 / 38, skippedPercent: 44 },
    { source: "playlists", percent: 14, size: 14 / 38, skippedPercent: 46 },
    { source: "artists", percent: 12, size: 12 / 38, skippedPercent: 75 },
    { source: "albums", percent: 5, size: 5 / 38, skippedPercent: 67 },
  ]);
});

test("every play context Wave has is in the source it belongs to", () => {
  const sourceOf = (kind: string | null, id: string | null = null) =>
    show({ sources: [source(kind, 10, 10, 0, id)] }).sources[0]?.source;
  const groups: Record<string, readonly string[]> = {
    magicQueue: ["magic", "orbit"],
    dj: ["dj", "jam"],
    mixes: ["discoverMix", "mix", "related", "newReleases"],
    playlists: ["playlist", "ytPlaylist", "smart"],
    albums: ["album", "ytAlbum"],
    artists: ["artist", "artistSongs", "ytArtist"],
    songs: ["songs"],
    // A Search tap's session is recorded as its song's.
    search: ["search", "song"],
    other:
      "link recentSong home favorites genre stats artist-stats history party listeningNow libraryHealth files albums artists genres playlists replay recap".split(
        " ",
      ),
  };
  assert.deepEqual(Object.values(groups).flat().toSorted(), PLAY_CONTEXT_KINDS.toSorted());
  for (const [group, kinds] of Object.entries(groups))
    for (const kind of kinds) assert.equal(sourceOf(kind), group, kind);
  assert.equal(sourceOf(null), "other");
  assert.equal(sourceOf("constructor"), "other");
  // A mix played again from Recently played is still that mix.
  assert.equal(sourceOf("replay", "magic:17"), "magicQueue");
  assert.equal(sourceOf("replay", "discoverMix:artist:korn"), "mixes");
});

test("contexts of one source add up", () => {
  assert.deepEqual(
    show({ sources: [source("album", 6, 8, 2), source("ytAlbum", 4, 12, 8)] }).sources,
    [{ source: "albums", percent: 100, size: 1, skippedPercent: 50 }],
  );
});

test("a source with no counted play is left out, and one with no ended play says no skipped share", () => {
  const shown = show({ sources: [source("songs", 10, 0, 0), source("search", 0, 6, 6)] });
  assert.deepEqual(
    shown.sources.map(({ source: name, skippedPercent }) => [name, skippedPercent]),
    [["songs", null]],
  );
});

test("sources are left out with under 10 plays", () => {
  assert.deepEqual(show({ sources: [source("songs", 9)] }).sources, []);
});
