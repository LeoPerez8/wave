import assert from "node:assert/strict";
import { test } from "node:test";

import {
  NO_HELD_SONGS,
  artistSongLeading,
  artistSongOrder,
  ytArtistPageRanks,
  inLibraryFilter,
  libraryFinder,
  pagePlayback,
  songsInPlace,
  type MixedSong,
  type SongSortKey,
  type YtSong,
} from "./index.ts";

const track = (id: number, title: string) => ({
  id,
  title,
  artist: "Bad Omens",
  durationMs: 200_000,
  path: `/music/${id}.flac` as string | null,
});
type Track = ReturnType<typeof track>;

const yt = (videoId: string, title: string): YtSong => ({
  videoId,
  title,
  artists: ["Bad Omens"],
  durationMs: 200_000,
  album: null,
  artworkUrl: null,
  explicit: false,
});

const library = (song: Track): MixedSong<YtSong, Track> => ({ source: "library", track: song });
const stream = (song: YtSong): MixedSong<YtSong, Track> => ({ source: "stream", song });
const onlinePopular = { sort: "popular", online: true } as const;

test("Online Popular mixes files and streams in YouTube Music's order, ranking every row", () => {
  const ghost = track(1, "Ghost");
  const pretend = track(2, "Just Pretend");
  const decisions = yt("a", "Bad Decisions");
  const zero = yt("d", "Zero");
  const rows = [library(ghost), library(pretend), stream(decisions), stream(zero)];

  assert.deepEqual(
    artistSongOrder(
      rows,
      [decisions, yt("b", "Just Pretend"), yt("c", "Ghost"), zero],
      onlinePopular,
    ),
    [
      { ...stream(decisions), popularRank: 1 },
      { ...library(pretend), popularRank: 2 },
      { ...library(ghost), popularRank: 3 },
      { ...stream(zero), popularRank: 4 },
    ],
  );
});

test("Library songs outside the ranking follow it in song name order without a number", () => {
  const ghost = track(1, "Ghost");
  const zulu = track(2, "Zulu Demo");
  const amber = track(3, "The Ámber Demo");
  const decisions = yt("a", "Bad Decisions");
  assert.deepEqual(
    artistSongOrder(
      [library(zulu), library(ghost), library(amber), stream(decisions)],
      [decisions, yt("b", "Ghost")],
      onlinePopular,
    ),
    [
      { ...stream(decisions), popularRank: 1 },
      { ...library(ghost), popularRank: 2 },
      { ...library(amber), popularRank: undefined },
      { ...library(zulu), popularRank: undefined },
    ],
  );
});

test("every other sort keeps the Library-first list and shows no ranks", () => {
  const ghost = library(track(1, "Ghost"));
  const decisions = stream(yt("a", "Bad Decisions"));
  const sorts: readonly SongSortKey[] = ["title", "artist", "album", "added", "starred"];
  for (const sort of sorts) {
    for (const online of [true, false]) {
      assert.deepEqual(
        artistSongOrder([ghost, decisions], [yt("a", "Bad Decisions"), yt("b", "Ghost")], {
          sort,
          online,
        }),
        [
          { ...ghost, popularRank: undefined },
          { ...decisions, popularRank: undefined },
        ],
      );
    }
  }
});

test("Library Popular ranks the Library's songs by place, with gaps, unranked ones after in given order", () => {
  const ghost = library(track(1, "Ghost"));
  const zero = library(track(2, "Zero"));
  const demo = library(track(3, "Demo"));
  const amber = library(track(4, "Amber"));
  assert.deepEqual(
    artistSongOrder(
      [demo, zero, amber, ghost],
      [yt("a", "Bad Decisions"), yt("b", "Ghost"), yt("c", "Bad Omens"), yt("z", "Zero")],
      { sort: "popular", online: false },
    ),
    [
      { ...ghost, popularRank: 2 },
      { ...zero, popularRank: 4 },
      { ...demo, popularRank: undefined },
      { ...amber, popularRank: undefined },
    ],
  );
});

test("before a ranking is saved the list stays in its existing order with no ranks", () => {
  const rows = [library(track(1, "Zero")), library(track(2, "Ghost"))];
  assert.deepEqual(artistSongOrder(rows, null, onlinePopular), [
    { ...rows[0], popularRank: undefined },
    { ...rows[1], popularRank: undefined },
  ]);
});

test("repeated ranking entries keep their first place and leave no gaps or repeated stream rows", () => {
  const ghost = library(track(1, "Ghost"));
  const decisions = stream(yt("a", "Bad Decisions"));
  const zero = stream(yt("z", "Zero"));
  assert.deepEqual(
    artistSongOrder(
      [ghost, decisions, decisions, zero],
      [
        yt("g", "Ghost"),
        yt("g2", "Ghost"),
        yt("a", "Bad Decisions"),
        yt("a", "Bad Decisions"),
        yt("z", "Zero"),
      ],
      onlinePopular,
    ),
    [
      { ...ghost, popularRank: 1 },
      { ...decisions, popularRank: 2 },
      { ...zero, popularRank: 3 },
    ],
  );
});

test("a finished download keeps its ranked row and plays the Library's file", () => {
  const ghost = track(1, "Ghost");
  const decisions = yt("a", "Bad Decisions");
  const popular = [decisions, yt("g", "Ghost")];
  const before = songsInPlace(NO_HELD_SONGS, [decisions], libraryFinder([ghost]), (s) => s.id);
  const downloaded = track(2, "Bad Decisions (Remastered 2011)");
  const after = songsInPlace(
    before.held,
    [decisions],
    libraryFinder([ghost, downloaded]),
    (s) => s.id,
  );
  const shown = artistSongOrder([library(ghost), ...after.songs], popular, onlinePopular);
  assert.deepEqual(shown, [
    { source: "library", song: decisions, track: downloaded, popularRank: 1 },
    { ...library(ghost), popularRank: 2 },
  ]);
  assert.deepEqual(pagePlayback(shown), { kind: "library", tracks: [downloaded, ghost] });
});

test("a ranking arriving reorders the displayed list without changing playback already started", () => {
  const ghost = library(track(1, "Ghost"));
  const decisions = stream(yt("a", "Bad Decisions"));
  const before = artistSongOrder([ghost, decisions], null, onlinePopular);
  const playing = pagePlayback(before);
  const after = artistSongOrder(
    before,
    [yt("a", "Bad Decisions"), yt("g", "Ghost")],
    onlinePopular,
  );
  assert.deepEqual(after, [
    { ...decisions, popularRank: 1 },
    { ...ghost, popularRank: 2 },
  ]);
  assert.deepEqual(playing, {
    kind: "mixed",
    songs: [
      { ...ghost, popularRank: undefined },
      { ...decisions, popularRank: undefined },
    ],
  });
  assert.deepEqual(pagePlayback(after), { kind: "mixed", songs: after });
});

const ranked = <R extends MixedSong<YtSong, Track>>(row: R, popularRank: number | undefined) => ({
  ...row,
  popularRank,
});

test("In Library narrows a mixed list to the Library's songs and the favorites without a file", () => {
  const ghost = ranked(library(track(1, "Ghost")), 1);
  const decisions = ranked(stream(yt("a", "Bad Decisions")), 2);
  const zero = ranked(stream(yt("b", "Zero")), 3);
  const rows = [ghost, decisions, zero];

  assert.deepEqual(inLibraryFilter(rows, new Set(["b"]), true), {
    offered: true,
    rows: [ghost, zero],
  });
});

test("In Library keeps a missing song, which the Library has without a file here", () => {
  const missing = ranked(library({ ...track(1, "Ghost"), path: null }), undefined);
  const decisions = ranked(stream(yt("a", "Bad Decisions")), undefined);

  assert.deepEqual(inLibraryFilter([decisions, missing], new Set(), true).rows, [missing]);
});

test("In Library keeps each row's Popular rank, gaps included", () => {
  const rows = [
    ranked(library(track(1, "Ghost")), 1),
    ranked(stream(yt("a", "Bad Decisions")), 2),
    ranked(library(track(2, "Just Pretend")), 3),
    ranked(stream(yt("b", "Zero")), 4),
    ranked(stream(yt("c", "Mayday")), 5),
  ];

  assert.deepEqual(
    inLibraryFilter(rows, new Set(["c"]), true).rows.map((row) => row.popularRank),
    [1, 3, 5],
  );
});

test("In Library isn't offered over a list of only Library songs or only streams", () => {
  const files = [ranked(library(track(1, "Ghost")), 1), ranked(library(track(2, "Zero")), 2)];
  const streams = [ranked(stream(yt("a", "Ghost")), 1), ranked(stream(yt("b", "Zero")), 2)];

  assert.deepEqual(inLibraryFilter(files, new Set(), true), { offered: false, rows: files });
  assert.deepEqual(inLibraryFilter(streams, new Set(), true), { offered: false, rows: streams });
});

test("In Library isn't offered when every stream is a favorite without a file", () => {
  const rows = [ranked(library(track(1, "Ghost")), 1), ranked(stream(yt("a", "Zero")), 2)];

  assert.deepEqual(inLibraryFilter(rows, new Set(["a"]), true), { offered: false, rows });
});

test("In Library off shows every row while still offering the pill", () => {
  const rows = [ranked(library(track(1, "Ghost")), 1), ranked(stream(yt("a", "Zero")), 2)];

  assert.deepEqual(inLibraryFilter(rows, new Set(), false), { offered: true, rows });
});

test("a YouTube Music artist page ranks its songs by their place in its list, and In Library keeps those ranks with gaps", () => {
  const ghost = track(1, "Ghost");
  const rows = [
    library(ghost),
    stream(yt("v2", "Like A Villain")),
    stream(yt("v3", "Just Pretend")),
    library(track(4, "Glass Houses")),
  ];
  const page = ytArtistPageRanks(rows);
  assert.deepEqual(
    page.map((row) => row.popularRank),
    [1, 2, 3, 4],
  );
  assert.equal(page[0]!.source === "library" && page[0]!.track, ghost);
  assert.deepEqual(
    inLibraryFilter(page, new Set(["v3"]), true).rows.map((row) => row.popularRank),
    [1, 3, 4],
  );
});

test("an artist page's song leads with its rank's cell while the list is ranked, empty for an unranked song", () => {
  // Popular with the list known (a Library artist's), or a YouTube Music artist's list itself.
  assert.deepEqual(artistSongLeading(3, true), { kind: "rankedCover", number: 3 });
  assert.deepEqual(artistSongLeading(undefined, true), { kind: "rankedCover", number: undefined });
  // Another sort: a song keeps its rank's cell only while it still has a rank.
  assert.deepEqual(artistSongLeading(2, false), { kind: "rankedCover", number: 2 });
  assert.deepEqual(artistSongLeading(undefined, false), { kind: "cover" });
});

/** The leading cells of a ranked artist page's rows. */
const rankedLeading = (rows: readonly { readonly popularRank: number | undefined }[]) =>
  rows.map((row) => artistSongLeading(row.popularRank, true));

test("a Library artist's and a YouTube Music artist's ranked songs line up the same", () => {
  const libraryPage = artistSongOrder(
    [library(track(1, "Like a Villain")), stream(yt("v2", "Just Pretend"))],
    [yt("v2", "Just Pretend"), yt("v1", "Like a Villain")],
    onlinePopular,
  );
  const page = ytArtistPageRanks([
    stream(yt("v2", "Just Pretend")),
    stream(yt("v1", "Like a Villain")),
  ]);
  assert.deepEqual(rankedLeading(libraryPage), rankedLeading(page));
  assert.deepEqual(rankedLeading(page), [
    { kind: "rankedCover", number: 1 },
    { kind: "rankedCover", number: 2 },
  ]);
});

test("unranked songs' names are each read once, a ranked song's never", () => {
  let reads = 0;
  const counted = (id: string, title: string) => ({
    source: "stream" as const,
    song: {
      ...yt(id, title),
      get title() {
        reads++;
        return title;
      },
    },
  });
  const songs = Array.from({ length: 30 }, (_, i) => counted(`v${i}`, `Song ${(i * 7) % 30}`));
  const order = artistSongOrder(
    [...songs, counted("top", "Zebra")],
    [yt("top", "Zebra")],
    onlinePopular,
  );
  assert.equal(reads, 30);
  assert.equal(order[0]!.popularRank, 1);
  assert.equal(order.length, 31);
});
