import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// A one-song YT Music album on Home shows as its song (#1637). With YT Music off
// that song can't stream: the card shows it unavailable, without its remote
// cover, and a tap says why, as a toast.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Scope {
  card: Record<string, unknown> | null;
  ytMusic: boolean;
  notice: string | null;
  toasts: string[];
  plays: string[];
}
const SCOPE_KEY = "__waveAlbumSongCard";
const scope = (): Scope => {
  const global = globalThis as unknown as Record<string, Scope | undefined>;
  return (global[SCOPE_KEY] ??= { card: null, ytMusic: true, notice: null, toasts: [], plays: [] });
};
scope();
const shared = `globalThis.${SCOPE_KEY}`;

const [{ AlbumSongCard }] = await loadWithStubs<[typeof import("./AlbumSongCard.tsx")]>(
  [import.meta.resolve("./AlbumSongCard.tsx")],
  {
    ...nativeStubs(),
    "@wave/client/artworkUri": stubModule(`export const artworkUri = () => "file://cover";`),
    "@/catalog/CoverRow": stubModule(`export const COVER_ROW_TILE = 104;`),
    "@/search/ArtworkRow": stubModule('export const ArtworkRow = "song-row";'),
    "@/catalog/cards/SongCard": stubModule(`
      export const SongCard = (props) => { ${shared}.card = props; return null; };
    `),
    "@/library/hooks": stubModule(`export const useAlbumSongCounts = () => new Map();`),
    "@/playback/actions": stubModule(`
      export const playPlaylist = async () => { ${shared}.plays.push("stream"); return ${shared}.notice; };
      export const playSongs = async () => { ${shared}.plays.push("library"); };
    `),
    "@/playback/ActionsMenu": stubModule(`export const openTrackActions = () => {};`),
    "@/playback/mixedItems": stubModule(`
      export const trackItem = (song) => ({ kind: "track", id: song.id });
      export const ytTrackItem = (song) => ({ kind: "yt", id: song.videoId });
    `),
    "@/ytmusic/YtSongActions": stubModule(`export const openYtSongActions = () => {};`),
    "./ytAlbumSongCounts": stubModule(`export const useYtAlbumSongCounts = () => ({});`),
    "@/settings/ytMusic": stubModule(`
      export const useYtMusicEnabled = () => ${shared}.ytMusic;
    `),
    "@/overlay/toast": stubModule(`
      export const showToast = async (text) => { ${shared}.toasts.push(text); };
    `),
  },
);

const streamedSong = {
  videoId: "v1",
  title: "Only Song",
  artists: ["Artist"],
  albumId: "MPREb_1",
  artworkUrl: "https://remote/cover.jpg",
} as unknown as Parameters<typeof AlbumSongCard>[0]["song"];

const renderCard = async (): Promise<ReturnType<typeof create>> => {
  let renderer: ReturnType<typeof create> | undefined;
  await act(() => {
    renderer = create(createElement(AlbumSongCard, { song: streamedSong }));
  });
  return renderer!;
};

test("with YT Music off, a streamed one-song album shows unavailable, with no remote cover, and a tap toasts why", async () => {
  Object.assign(scope(), { ytMusic: false, notice: "YT Music is off", toasts: [], plays: [] });
  const renderer = await renderCard();
  try {
    const card = scope().card!;
    assert.equal(card.unavailable, true);
    assert.equal(card.artworkUri, undefined);
    await act(async () => (card.onPress as () => void)());
    assert.deepEqual(scope().plays, ["stream"]);
    assert.deepEqual(scope().toasts, ["YT Music is off"]);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("with YT Music on, a streamed one-song album plays with its cover and no toast", async () => {
  Object.assign(scope(), { ytMusic: true, notice: null, toasts: [], plays: [] });
  const renderer = await renderCard();
  try {
    const card = scope().card!;
    assert.ok(!card.unavailable);
    assert.equal(card.artworkUri, "https://remote/cover.jpg");
    await act(async () => (card.onPress as () => void)());
    assert.deepEqual(scope().plays, ["stream"]);
    assert.deepEqual(scope().toasts, []);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("a ranked one-song release opens its song from a row and keeps its play count", async () => {
  Object.assign(scope(), { ytMusic: true, notice: null, plays: [] });
  let tree!: ReturnType<typeof create>;
  await act(() => {
    tree = create(
      createElement(AlbumSongCard, { song: streamedSong, row: true, detail: "7 plays" }),
    );
  });
  const row = tree.root.findByType("song-row" as never).props;
  assert.equal(row.title, "Only Song");
  assert.equal(row.detail, "Artist · 7 plays");
  await act(async () => row.onPress());
  assert.deepEqual(scope().plays, ["stream"]);
  await act(() => tree.unmount());
});
