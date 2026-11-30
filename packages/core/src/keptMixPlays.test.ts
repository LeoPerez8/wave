import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  finishSteps,
  keptPlayedFinderSteps,
  mixArtistTotalsSteps,
  mixCreditedArtistsSteps,
  mixStreamedTotalsSteps,
  playedFinder,
  rankEntityPlays,
  recordingKey,
  streamedArtistsMemo,
  streamedRowsNeedArtists,
  topEntityPlaysSteps,
  type EntityPlayTotals,
  type MixSongCredits,
  type MixSongPlays,
  type MixStreamedRow,
  type PlayedArtistKey,
  type YtAlbumSong,
} from "./index.ts";

const yt = (
  videoId: string,
  title: string,
  artists: string[],
  album: string | null = null,
): YtAlbumSong => ({
  videoId,
  title,
  artists,
  album,
  albumId: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});
const key = (title: string, albumArtist: string, album: string | null = null) =>
  recordingKey({ title, album, albumArtist, discNumber: null, trackNumber: null });

const probes = [
  yt("a", "Glory Box", ["Portishead"]),
  yt("b", "Roads", ["Portishead"]),
  yt("c", "Teardrop", ["Massive Attack"], "Mezzanine Hits"),
  yt("d", "Hyperballad", ["Björk"]),
  yt("e", "Sour Times", ["Portishead"]),
  yt("f", "Angel", ["Massive Attack"]),
];
const sameFinder = (finder: (song: YtAlbumSong) => boolean, keys: readonly string[], at: string) =>
  assert.deepEqual(probes.map(finder), probes.map(playedFinder([...keys])), `${at}: played songs`);

describe("A kept played finder", () => {
  const first = [key("Glory Box", "Portishead"), key("Teardrop", "Various", "Mezzanine Hits")];

  test("grows by the keys added and finds what a finder of every key finds", () => {
    const kept = finishSteps(keptPlayedFinderSteps(null, first));
    sameFinder(kept.played, first, "first");
    const more = [...first, key("Roads", "Portishead"), key("Hyperballad", "Björk")];
    const grown = finishSteps(keptPlayedFinderSteps(kept, more));
    assert.equal(grown, kept, "the same finder, grown");
    sameFinder(grown.played, more, "grown");
    assert.deepEqual([...grown.keys].sort(), [...new Set(more)].sort());
  });

  test("adds a key at a time", () => {
    const kept = finishSteps(keptPlayedFinderSteps(null, first));
    kept.add(key("Angel", "Massive Attack"));
    kept.add(key("Angel", "Massive Attack"));
    sameFinder(kept.played, [...first, key("Angel", "Massive Attack")], "added");
  });

  test("is built again when a key it holds is gone", () => {
    const kept = finishSteps(keptPlayedFinderSteps(null, first));
    const fewer = [key("Roads", "Portishead")];
    const rebuilt = finishSteps(keptPlayedFinderSteps(kept, fewer));
    assert.notEqual(rebuilt, kept);
    sameFinder(rebuilt.played, fewer, "rebuilt");
    sameFinder(kept.played, first, "the old finder as it was");
  });
});

const songs = (rows: [number, number, number, number][]): MixSongPlays[] =>
  rows.map(([trackId, countedPlays, listenedMs, latestPlayAt]) => ({
    trackId,
    countedPlays,
    listenedMs,
    latestPlayAt,
  }));
const credits = (rows: [number, [number, string][]][]): MixSongCredits[] =>
  rows.map(([id, artists]) => ({ id, credits: JSON.stringify(artists) }));

/** Each artist's totals as Home's mix inputs summed them before #1588: every song, every read. */
const summed = (played: readonly MixSongPlays[], credited: readonly MixSongCredits[]) => {
  const totals = new Map(played.map((row) => [row.trackId, row]));
  const artists = new Map<number, EntityPlayTotals>();
  for (const row of credited) {
    const total = totals.get(row.id);
    for (const [id, sortKey] of JSON.parse(row.credits) as [number, string][]) {
      if (total === undefined) continue;
      const previous = artists.get(id);
      artists.set(id, {
        id,
        sortKey,
        countedPlays: (previous?.countedPlays ?? 0) + total.countedPlays,
        listenedMs: (previous?.listenedMs ?? 0) + total.listenedMs,
        latestPlayAt: Math.max(previous?.latestPlayAt ?? -Infinity, total.latestPlayAt),
      });
    }
  }
  return artists;
};
/** The rows of the songs [ids] among [played] and [credited], as a kept read reads them again. */
const of = (
  ids: number[],
  played: readonly MixSongPlays[],
  credited: readonly MixSongCredits[],
) => ({
  ids,
  songs: played.filter((row) => ids.includes(row.trackId)),
  credits: credited.filter((row) => ids.includes(row.id)),
});
const byId = (map: ReadonlyMap<number, EntityPlayTotals>) =>
  [...map.values()].sort((a, b) => Number(a.id) - Number(b.id));

describe("A kept read's artist totals", () => {
  const before = songs([
    [1, 2, 200, 10],
    [2, 1, 100, 20],
    [4, 3, 300, 5],
  ]);
  const beforeCredits = credits([
    [1, [[10, "a"]]],
    [
      2,
      [
        [10, "a"],
        [11, "b"],
      ],
    ],
    [3, [[12, "c"]]],
    [
      4,
      [
        [11, "b"],
        [11, "b"],
      ],
    ],
  ]);

  test("from scratch, sum every played song's plays by its credited artists", () => {
    const kept = finishSteps(mixArtistTotalsSteps(before, beforeCredits, null));
    assert.deepEqual(byId(kept.artists), byId(summed(before, beforeCredits)));
  });

  test("after plays, add only the played songs' new plays and equal a sum from scratch", () => {
    const kept = finishSteps(mixArtistTotalsSteps(before, beforeCredits, null));
    // Song 2 played again, song 3 played for the first time.
    const after = songs([
      [1, 2, 200, 10],
      [2, 2, 250, 40],
      [3, 1, 90, 30],
      [4, 3, 300, 5],
    ]);
    const next = finishSteps(
      mixArtistTotalsSteps(after, beforeCredits, kept, of([2, 3], after, beforeCredits)),
    );
    assert.deepEqual(byId(next.artists), byId(summed(after, beforeCredits)));
    // A song's first play adds its credits row too, and a new artist.
    const later = [...after, ...songs([[5, 1, 10, 50]])];
    const laterCredits = [
      ...beforeCredits,
      ...credits([
        [
          5,
          [
            [13, "d"],
            [10, "a"],
          ],
        ],
      ]),
    ];
    const last = finishSteps(
      mixArtistTotalsSteps(later, laterCredits, next, of([5], later, laterCredits)),
    );
    assert.deepEqual(byId(last.artists), byId(summed(later, laterCredits)));
  });

  test("without the songs named, find the changed rows themselves", () => {
    const kept = finishSteps(mixArtistTotalsSteps(before, beforeCredits, null));
    const after = songs([
      [1, 3, 300, 60],
      [2, 1, 100, 20],
      [4, 3, 300, 5],
    ]);
    const next = finishSteps(mixArtistTotalsSteps(after, beforeCredits, kept));
    assert.deepEqual(byId(next.artists), byId(summed(after, beforeCredits)));
  });

  test("sum again from scratch when plays or credits went away", () => {
    const kept = finishSteps(mixArtistTotalsSteps(before, beforeCredits, null));
    const fewer = songs([
      [1, 2, 200, 10],
      [4, 3, 300, 5],
    ]);
    const next = finishSteps(mixArtistTotalsSteps(fewer, beforeCredits, kept));
    assert.deepEqual(byId(next.artists), byId(summed(fewer, beforeCredits)));
    const recredited = credits([
      [1, [[12, "c"]]],
      [
        2,
        [
          [10, "a"],
          [11, "b"],
        ],
      ],
      [4, [[11, "b"]]],
    ]);
    const again = finishSteps(
      mixArtistTotalsSteps(before, recredited, next, of([1, 4], before, recredited)),
    );
    assert.deepEqual(byId(again.artists), byId(summed(before, recredited)));
  });
});

describe("Streamed plays' totals", () => {
  const row = (
    videoId: string,
    over: Partial<MixStreamedRow> & Pick<MixStreamedRow, "countedPlays">,
  ): MixStreamedRow => ({
    videoId,
    recordingKey: null,
    trackId: null,
    credits: [],
    plays: over.countedPlays,
    countedListenedMs: over.countedPlays * 100,
    latestPlayAt: over.countedPlays * 10,
    firstPlayedAt: 1,
    song: yt(videoId, `Song ${videoId}`, ["Online"]),
    ...over,
  });
  const rows = [
    row("v1", { countedPlays: 2, trackId: 1, credits: [[10, "a"]], recordingKey: "k1" }),
    row("v2", { countedPlays: 1, song: null, recordingKey: "k2" }),
    row("v3", { countedPlays: 3 }),
    row("v4", { countedPlays: 0, recordingKey: "k4" }),
    row("v5", { countedPlays: 1, trackId: 1, credits: [[10, "a"]] }),
  ];
  const artistsOf = (song: Pick<YtAlbumSong, "artists">): readonly PlayedArtistKey[] =>
    song.artists.map((name) => ({ id: `artist:${name}`, name }));

  test("credit the Library songs' and the artists' plays, and know every recording key", () => {
    const part = finishSteps(mixStreamedTotalsSteps(rows, artistsOf));
    assert.deepEqual(part.keys, ["k1", "k2", "k4"]);
    assert.deepEqual(
      part.streamedPlays.map((plays) => [plays.song.videoId, plays.inLibrary]),
      [
        ["v1", true],
        ["v3", false],
        ["v4", false],
        ["v5", true],
      ],
    );
    assert.deepEqual(part.songs.get(1), { countedPlays: 3, listenedMs: 300, latestPlayAt: 20 });
    assert.deepEqual(
      [...part.artists.values()].map((artist) => [artist.id, artist.countedPlays]),
      [
        [10, 3],
        ["artist:Online", 3],
      ],
    );
    assert.equal(streamedRowsNeedArtists(rows), true);
    assert.equal(streamedRowsNeedArtists(rows.filter((r) => r.videoId !== "v3")), false);
  });

  test("combine with the Library's artist totals as one ranking", () => {
    const library = finishSteps(
      mixArtistTotalsSteps(
        songs([[1, 4, 400, 100]]),
        credits([
          [
            1,
            [
              [10, "a"],
              [11, "b"],
            ],
          ],
        ]),
        null,
      ),
    );
    const part = finishSteps(mixStreamedTotalsSteps(rows, artistsOf));
    const credited = finishSteps(mixCreditedArtistsSteps(library.artists, part.artists, 20));
    assert.deepEqual(
      credited.map((artist) => [artist.id, artist.countedPlays, artist.listenedMs]),
      [
        [10, 7, 700],
        [11, 4, 400],
        ["artist:Online", 3, 300],
      ],
    );
  });
});

describe("The top of a ranking", () => {
  test("is the ranking's first entries, whatever the order they arrive in", () => {
    const totals: EntityPlayTotals[] = Array.from({ length: 200 }, (_, i) => ({
      id: i % 3 === 0 ? `artist:${i}` : i,
      sortKey: `k${i % 17}`,
      countedPlays: (i * 7919) % 13,
      listenedMs: (i * 104_729) % 5,
      latestPlayAt: i % 4,
    }));
    for (const limit of [0, 1, 5, 20, 500])
      assert.deepEqual(
        finishSteps(topEntityPlaysSteps(totals, limit)),
        rankEntityPlays(totals, limit),
        `top ${limit}`,
      );
  });
});

describe("A streamed song's artists, remembered by video", () => {
  test("resolve once per video while its credit stays, and again when it changes", () => {
    let calls = 0;
    const artists = streamedArtistsMemo((song) => {
      calls++;
      return { artists: song.artists.map((name) => ({ id: name, name })), album: null };
    });
    const song = yt("v1", "A", ["X", "Y"]);
    assert.deepEqual(
      artists(song).map((a) => a.id),
      ["X", "Y"],
    );
    artists({ ...song, artists: ["X", "Y"] });
    assert.equal(calls, 1);
    assert.deepEqual(
      artists({ ...song, artists: ["Z"] }).map((a) => a.id),
      ["Z"],
    );
    assert.equal(calls, 2);
  });
});
