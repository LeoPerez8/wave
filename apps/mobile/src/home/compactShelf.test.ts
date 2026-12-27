import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// The Library's Recently added shelf is denser than Home's (#2367): 104 dp
// covers 12 dp apart with captions 8 dp under them, so three whole covers with
// their captions sit above the mini player. Home's shelves keep their 152 dp
// covers 16 dp apart.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ AlbumShelf, MostPlayedAlbumRows, MostPlayedArtistRows, MixedSongRows }] =
  await loadWithStubs<[typeof import("./HomeSections.tsx")]>(
    [import.meta.resolve("./HomeSections.tsx")],
    {
      ...nativeStubs(),
      "@/lib/usePositions": stubModule("export const usePositions = () => new Map();"),
      "@/localisation/localisation": stubModule(
        "export const useLocalisation = () => ({ strings: {} });",
      ),
      "@/stats/PlayedEntityViews": stubModule(
        "export const PlayedAlbumCard = 'album', PlayedArtistCard = 'artist', PlayedAlbumRow = 'album-row', PlayedArtistRow = 'artist-row';",
      ),
      "@/catalog/CoverRow": stubModule(`
      export const COVER_ROW_TILE = 152;
      export const COMPACT_SHELF = { tile: 104, gap: 12, captionTop: 8, top: 32 };
      export const CoverRow = ({ children }) => children;`),
      "@/playback/snapshotSongs": stubModule(
        "export const playRankedSongs = rows => {globalThis.__rankedPlayback = rows;}, isSnapshotSong = () => false;",
      ),
      "@/playback/ActionsMenu": stubModule(
        "export const openAlbumActions = () => {}, openArtistActions = () => {};",
      ),
      "@/songs/mixedSongs": stubModule(`export const mixedSongEntry = () => null,
      openMixedSongActions = () => {}, runMixedSongSwipe = () => {}, songSelection = () => {};`),
      "@/songs/SongList": stubModule("export const SongPreview = 'songs';"),
      "@/playback/mixedItems": stubModule(`const item = (kind) => (x) => ({ kind, id: x.id });
      export const albumItem = item("album"), artistItem = item("artist"),
        onlineAlbumItem = item("online"), trackItem = item("track"), ytTrackItem = item("yt");`),
      "@/selection/useHomeSelection": stubModule("export const useHomeTiles = () => {};"),
      "./AlbumSongCard": stubModule(`
      export const AlbumSongCard = 'song';
      export const homeSongItem = (song) => ({ kind: "track", id: song.id });
      export const homeSongKey = (song) => String(song.id);
      export const playedAlbumShape = (album) =>
        ({ kind: "album", songCount: album.trackCount, song: album.trackCount === 1 ? { id: 99, title: "Only" } : undefined });
      export const usePlayedAlbumSongCounts = () => ({ library: new Map(), yt: {} });`),
      "@/stats/onlineAlbumActions": stubModule("export const openOnlineAlbumActions = () => {};"),
      "@/motion/menuLongPress": stubModule("export const menuLongPress = (fn) => fn;"),
    },
  );

const albums = [
  { id: 1, title: "No Grey", albumArtist: "The Neighbourhood", trackCount: 12 },
  { id: 2, title: "Single", albumArtist: "Someone", trackCount: 1 },
] as unknown as Parameters<typeof AlbumShelf>[0]["albums"];

const shelf = async (compact?: boolean) => {
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(createElement(AlbumShelf, { albums, ...(compact ? { compact } : {}) }));
  });
  const row = tree.root.findByProps({ recycled: true }).props;
  const album = tree.root.findByType("album" as never).props;
  const song = tree.root.findByType("song" as never).props;
  await act(() => tree.unmount());
  return { row, album, song };
};

test("a compact album shelf draws 104 dp covers 12 dp apart, captions 8 dp under, its one-song albums too", async () => {
  const { row, album, song } = await shelf(true);
  assert.equal(row.tile, 104);
  assert.equal(row.gap, 12);
  assert.equal(album.size, 104);
  assert.equal(song.size, 104);
  assert.equal(album.captionTop, 8);
  assert.equal(song.captionTop, 8);
});

test("Home's album shelf keeps its 152 dp covers at the row's own gap", async () => {
  const { row, album, song } = await shelf();
  assert.equal(row.tile ?? 152, 152);
  assert.equal(row.gap, undefined);
  assert.equal(album.size, 152);
  assert.equal(song.size ?? 152, 152);
  assert.equal(album.captionTop, undefined);
  assert.equal(song.captionTop, undefined);
});

test("Home ranks albums vertically and keeps single releases as songs with play counts", () => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(MostPlayedAlbumRows, { albums, detail: () => "9 plays" }));
  });
  const album = tree.root.findByType("album-row" as never).props;
  const single = tree.root.findByType("song" as never).props;
  assert.equal(album.detail, "9 plays");
  assert.equal(single.row, true);
  assert.equal(single.detail, "9 plays");
  assert.equal(tree.root.findAllByProps({ recycled: true }).length, 0);
  act(() => tree.unmount());
});

test("Home artist rows retain counts and show a mix beside the artist", () => {
  const artists = [{ id: 1, name: "Ada" }] as unknown as Parameters<
    typeof MostPlayedArtistRows
  >[0]["artists"];
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      createElement(MostPlayedArtistRows, {
        artists,
        detail: () => "7 plays",
        below: () => createElement("mix-link"),
      }),
    );
  });
  const artist = tree.root.findByType("artist-row" as never);
  assert.equal(artist.props.detail, "7 plays");
  assert.equal(tree.root.findAllByType("mix-link" as never).length, 1);
  assert.equal(tree.root.findAllByProps({ recycled: true }).length, 0);
  act(() => tree.unmount());
});

test("a capped Home preview keeps the full ranking for playback", () => {
  const rows = Array.from({ length: 7 }, (_, id) => ({
    source: "library",
    track: { id },
  })) as unknown as Parameters<typeof MixedSongRows>[0]["rows"];
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(
      createElement(MixedSongRows, {
        rows,
        context: { kind: "home", id: "most-played" },
        limit: 5,
        immediate: true,
      }),
    );
  });
  const preview = tree.root.findByType("songs" as never).props;
  assert.deepEqual(preview.data, rows.slice(0, 5));
  assert.equal(preview.immediate, true);
  preview.onPlay(rows[0]);
  const scope = globalThis as typeof globalThis & { __rankedPlayback?: unknown };
  assert.equal(scope.__rankedPlayback, rows);
  delete scope.__rankedPlayback;
  act(() => tree.unmount());
});
