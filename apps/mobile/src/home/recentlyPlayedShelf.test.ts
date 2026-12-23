import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

// Home's Recently played with YT Music off: a streamed song or mix can't play, so its card is
// dimmed, without its remote cover, and a tap says why (#2641).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const OFF = "YT Music is off";
const phone = { ytMusic: true, toasts: [] as string[], mixSongs: [] as unknown[] };
Object.assign(globalThis, { __recentlyPlayed: phone });
const shared = "globalThis.__recentlyPlayed";

const MODULES = [import.meta.resolve("./RecentlyPlayedShelf.tsx")];
const FAKES = {
  "react-native": { View: `"view"` },
  "@wave/client/artworkUri": { artworkUri: `() => "file://cover"` },
  "@/catalog/CoverRow": { CoverRow: `"row"`, COVER_ROW_TILE: "104" },
  "@/catalog/cards/PlaylistCard": { SLEEVE_ROOM: "8" },
  "@/catalog/cards/SongCard": { SongCard: `"song"` },
  "@/library/runtime": {
    appRuntime: `{ runPromise: () => Promise.resolve(${shared}.mixSongs) }`,
  },
  "@/localisation/localisation": {
    useLocalisation: `(() => {
      const recentlyPlayed = { mixes: { mix: "Mix" }, playAgain: (name) => name };
      const localisation = { strings: { home: { recentlyPlayed } } };
      return () => localisation;
    })()`,
  },
  "@/overlay/toast": { showToast: `(text) => { ${shared}.toasts.push(text); }` },
  "@/playback/actions": {
    // As playPlaylist answers: nothing when a song plays, else why none does.
    playPlaylist: `async (entries) =>
      ${shared}.ytMusic || entries.some((entry) => entry.source === "library") ? null : "${OFF}"`,
  },
  "@/playback/mixedItems": { trackItem: `(item) => item`, ytTrackItem: `(item) => item` },
  "@/selection/useHomeSelection": { useHomeTiles: `() => {}` },
  "@/settings/ytMusic": { useYtMusicEnabled: `() => ${shared}.ytMusic` },
  "./AlbumSongCard": {
    homeSongKey: `(song) => song.videoId ?? String(song.id)`,
    usePlayedAlbumSongCounts: `() => null`,
  },
};

const [{ RecentlyPlayedShelf }] = await loadWithStubs<[typeof import("./RecentlyPlayedShelf.tsx")]>(
  MODULES as never,
  stubImports(MODULES, /^(?:react|effect|@wave\/core)$/, FAKES),
  { compiled: true },
);

const streamedSong = {
  videoId: "v1",
  title: "Streamed",
  artists: ["Ana"],
  artworkUrl: "https://remote/cover.jpg",
};
const librarySong = { id: 1, title: "Kept", artist: "Ana" };

/** The card of [song] played on its own, or in a mix. */
const cardOf = async (kind: "song" | "mix", song: object, ytMusic: boolean) => {
  Object.assign(phone, { ytMusic, toasts: [], mixSongs: [song] });
  const entries = [{ kind, song, context: { kind: kind === "mix" ? "mix" : "song", id: "1" } }];
  let tree: ReactTestRenderer | undefined;
  await act(async () => {
    tree = create(createElement(RecentlyPlayedShelf, { entries } as never));
  });
  const { props } = tree!.root.findByType("song" as never);
  await act(async () => props.onPress());
  await act(async () => tree!.unmount());
  return { dimmed: props.unavailable === true, cover: props.artworkUri, toasts: phone.toasts };
};

for (const kind of ["song", "mix"] as const) {
  test(`with YT Music off, a streamed ${kind} is dimmed and a tap says why`, async () => {
    assert.deepEqual(await cardOf(kind, streamedSong, false), {
      dimmed: true,
      cover: undefined,
      toasts: [OFF],
    });
  });

  test(`a ${kind} that can play isn't dimmed and its tap says nothing`, async () => {
    const streams = await cardOf(kind, streamedSong, true);
    assert.equal(streams.dimmed, false);
    assert.ok(streams.cover);
    assert.deepEqual(streams.toasts, []);
    assert.deepEqual(await cardOf(kind, librarySong, false), {
      dimmed: false,
      cover: "file://cover",
      toasts: [],
    });
  });
}
