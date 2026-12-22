import assert from "node:assert/strict";
import { test } from "node:test";

import {
  albumInfoLine,
  albumPageCredit,
  albumPageItems,
  albumPageLengthMs,
  catalogueOf,
  joinedAlbumPageSongs,
  libraryAlbumPageSongs,
  songRowShape,
  ytAlbumPageSongs,
  type AlbumPageItem,
  type MixedSong,
  type YtSong,
} from "./index.ts";

const words = catalogueOf("en").library;

interface Track {
  readonly id: number;
  readonly title: string;
  readonly artist: string;
  readonly trackNumber: number | null;
  readonly discNumber: number | null;
  readonly durationMs: number;
}

const track = (id: number, disc: number | null, number: number | null = id): Track => ({
  id,
  title: `Track ${id}`,
  artist: "Caetano Veloso",
  trackNumber: number,
  discNumber: disc,
  durationMs: 180_000,
});

const ytSong = (videoId: string, artists: readonly string[] = ["BaianaSystem"]): YtSong => ({
  videoId,
  title: videoId,
  artists,
  album: "O Mundo Dá Voltas",
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});

/** What a page shows, in order: "disc 2" for a head, the row's number for a song ("-" without). */
const shown = <S extends YtSong, L>(items: readonly AlbumPageItem<S, L>[]): string[] =>
  items.map((item) =>
    item.type === "disc" ? `disc ${item.disc}` : String(item.entry.number ?? "-"),
  );

test("a Library album with one disc lists its tracks by number, with no disc heads", () => {
  const items = albumPageItems(libraryAlbumPageSongs([track(1, 1), track(2, 1), track(3, null)]));
  assert.deepEqual(shown(items), ["1", "2", "3"]);
});

test("a Library album with two discs heads each disc, and a head acts on its disc's songs", () => {
  const items = albumPageItems(
    libraryAlbumPageSongs([track(1, 1), track(2, 1, 2), track(3, 2, 1), track(4, 2, 2)]),
  );
  assert.deepEqual(shown(items), ["disc 1", "1", "2", "disc 2", "1", "2"]);
  const second = items[3];
  assert.equal(second?.type, "disc");
  if (second?.type !== "disc") return;
  assert.deepEqual(
    second.songs.map((entry) => (entry.song.source === "library" ? entry.song.track.id : null)),
    [3, 4],
  );
});

test("a track without a number leaves its number empty, and a gap stays a gap", () => {
  const items = albumPageItems(
    libraryAlbumPageSongs([track(1, 1), track(2, 1, null), track(5, 1)]),
  );
  assert.deepEqual(shown(items), ["1", "-", "5"]);
});

test("a streamed album numbers its songs by place when the page gives no numbers", () => {
  const songs: MixedSong<YtSong, Track>[] = [
    { source: "stream", song: ytSong("a") },
    { source: "stream", song: ytSong("b") },
  ];
  const items = albumPageItems(
    ytAlbumPageSongs(songs, [{ trackNumber: null, discNumber: null }, { trackNumber: null }]),
  );
  assert.deepEqual(shown(items), ["1", "2"]);
});

test("a streamed album with several discs heads each disc", () => {
  const songs: MixedSong<YtSong, Track>[] = ["a", "b", "c"].map((id) => ({
    source: "stream",
    song: ytSong(id),
  }));
  const items = albumPageItems(
    ytAlbumPageSongs(songs, [
      { trackNumber: 1, discNumber: 1 },
      { trackNumber: 2, discNumber: 1 },
      { trackNumber: 1, discNumber: 2 },
    ]),
  );
  assert.deepEqual(shown(items), ["disc 1", "1", "2", "disc 2", "1"]);
});

test("a streamed album the Library partly has lists its Library songs as the Library's", () => {
  const songs: MixedSong<YtSong, Track>[] = [
    { source: "library", track: track(9, 1) },
    { source: "stream", song: ytSong("b") },
  ];
  const entries = ytAlbumPageSongs(songs, [{ trackNumber: 1 }, { trackNumber: 2 }]);
  assert.deepEqual(
    entries.map((entry) => entry.song.source),
    ["library", "stream"],
  );
  assert.deepEqual(shown(albumPageItems(entries)), ["1", "2"]);
});

test("a Library album joined with its release keeps the heads of the discs it opened with", () => {
  const layout = [track(1, 1), track(2, 2, 1)];
  const items = albumPageItems(
    joinedAlbumPageSongs<YtSong, Track>(layout, [
      { source: "library", track: layout[0]!, number: 1 },
      { source: "stream", song: ytSong("x"), number: 2 },
      { source: "library", track: layout[1]!, number: 3 },
      { source: "stream", song: ytSong("y"), number: 4 },
    ]),
  );
  assert.deepEqual(shown(items), ["disc 1", "1", "2", "disc 2", "3", "4"]);
});

test("a song downloaded during the visit brings no disc head of its own", () => {
  const layout = [track(1, 1)];
  const items = albumPageItems(
    joinedAlbumPageSongs<YtSong, Track>(layout, [
      { source: "library", track: layout[0]!, number: 1 },
      { source: "library", track: track(7, 2), number: 2 },
    ]),
  );
  assert.deepEqual(shown(items), ["1", "2"]);
});

test("a song downloaded during the visit joins its disc's menu and length, and moves no head", () => {
  const layout = [track(1, 1), track(3, 2, 1)];
  const items = albumPageItems(
    joinedAlbumPageSongs<YtSong, Track>(layout, [
      { source: "library", track: layout[0]!, number: 1 },
      { source: "library", track: track(2, 1), number: 2 },
      { source: "library", track: layout[1]!, number: 1 },
      { source: "stream", song: ytSong("x"), number: 2 },
    ]),
  );
  assert.deepEqual(shown(items), ["disc 1", "1", "2", "disc 2", "1", "2"]);
  const discs = items.flatMap((item) => (item.type === "disc" ? [item.songs] : []));
  assert.deepEqual(
    discs.map((songs) => songs.map(({ song }) => (song.source === "library" ? song.track.id : 0))),
    [[1, 2], [3]],
  );
});

test("the info line reads genre, year, songs and length", () => {
  assert.equal(
    albumInfoLine({ genre: "MPB", year: 1972, songs: 12, lengthMs: 52 * 60_000 }, words),
    "MPB · 1972 · 12 songs · 52 min",
  );
});

test("the info line leaves out a genre or year it doesn't know, and a length it can't tell", () => {
  assert.equal(
    albumInfoLine({ genre: null, year: 2019, songs: 10, lengthMs: 41 * 60_000 }, words),
    "2019 · 10 songs · 41 min",
  );
  assert.equal(albumInfoLine({ genre: null, year: null, songs: 1, lengthMs: 0 }, words), "1 song");
});

test("an album's length counts the songs whose length is known", () => {
  const songs: MixedSong<YtSong, Track>[] = [
    { source: "library", track: track(1, 1) },
    { source: "stream", song: ytSong("b") },
    { source: "stream", song: { ...ytSong("c"), durationMs: null } },
  ];
  assert.equal(albumPageLengthMs(ytAlbumPageSongs(songs, [])), 380_000);
});

test("a streamed track credited as the album sits on one line; a feature keeps two", () => {
  const album = albumPageCredit({ artists: ["BaianaSystem"], compilation: false });
  const row = (song: YtSong) =>
    songRowShape({ kind: "ytMusic", song }, { leading: { kind: "trackNumber", number: 1 }, album })
      .oneLine;
  assert.equal(row(ytSong("a")), true);
  assert.equal(row(ytSong("b", ["BaianaSystem", "Gilberto Gil"])), false);
});

test("a compilation's tracks each keep their artist's line", () => {
  const album = albumPageCredit({ artists: ["Various Artists"], compilation: true });
  assert.equal(
    songRowShape(
      { kind: "ytMusic", song: ytSong("a", ["Various Artists"]) },
      { leading: { kind: "trackNumber", number: 1 }, album },
    ).oneLine,
    false,
  );
});

test("an album credited as written keeps its own spelling of the credit", () => {
  assert.deepEqual(albumPageCredit({ credit: "Caetano Veloso & Gal Costa", compilation: false }), {
    credit: "Caetano Veloso & Gal Costa",
    compilation: false,
  });
});
