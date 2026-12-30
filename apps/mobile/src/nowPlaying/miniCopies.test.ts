import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { iconStubs, loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// The mini player's copies inside Now Playing are what an open shows from its first frame, moved
// on the UI thread before React commits anything (#3283): closed, they must already be the
// song the mini player shows, or a tap right after Next opens on the last one.

const state = {
  playback: {
    item: { id: "a", title: "Song a", artist: "Artist a", artworkUri: "file:///a.jpg" },
    playWhenReady: true,
  },
  listeners: new Set<() => void>(),
  drawn: {} as Record<string, unknown>,
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, miniCopiesTest: state });
const t = "globalThis.miniCopiesTest";
const core = JSON.stringify(import.meta.resolve("@wave/core"));
const store = (read: string) => `{
  get: () => ${read},
  subscribe: (listener) => { ${t}.listeners.add(listener); return () => ${t}.listeners.delete(listener); },
}`;

const [{ MiniCopies }] = await loadWithStubs<[typeof import("./MiniCopies.tsx")]>(
  [import.meta.resolve("./MiniCopies.tsx")],
  {
    ...nativeStubs(),
    ...iconStubs({ IconPlayerTrackNextFilled: "next" }),
    "@/catalog/Artwork": stubModule(
      `export const Artwork = ({ uri }) => { ${t}.drawn.cover = uri; return null; };`,
    ),
    "@/components/Text": stubModule(
      `export const Text = ({ children, weight }) => { ${t}.drawn[weight ? "title" : "artist"] = children; return null; };`,
    ),
    "@/localisation/localisation": stubModule(`
      import { catalogueOf } from ${core};
      const localisation = { language: "en", strings: catalogueOf("en") };
      export const useLocalisation = () => localisation;
    `),
    "@/playback/miniPlayerSong": stubModule(`
      export const HELD_UP_SATURATION = 0.25;
      export const miniCover = (item) => item?.artworkUri;
      export const miniLines = (state) => ({ subtitle: state.item?.artist });
    `),
    "@/playback/miniPlayerShape": stubModule(
      "export const MINI_ART = 40, ART_RADIUS = 20, MINI_BUTTON = 48, MINI_PLAY = 24;",
    ),
    "@/playback/networkSignal": stubModule(
      `const signal = { signal: "playing" }; export const networkSignalState = ${store("signal")};`,
    ),
    "@/playback/Player": stubModule(`export const playbackState = ${store(`${t}.playback`)};`),
    "@/playback/playingThumbnail": stubModule(
      `export const subscribeQueueAndTracks = ${store("null")}.subscribe;`,
    ),
    "@/playback/PlayPauseGlyph": stubModule(
      `export const PlayPauseGlyph = ({ playing }) => { ${t}.drawn.playing = playing; return null; };`,
    ),
    "@/settings/ytMusic": stubModule("export const useYtMusicEnabled = () => true;"),
    "@/theme/useThemeColor": stubModule("export const useThemeColor = () => 'white';"),
    "./sheet": stubModule("export const useNowPlayingShown = () => false;"),
    "./playerMorph": stubModule(`
      const at = { x: 0, y: 0, width: 40, height: 40 };
      const parts = { art: at, credits: at, transport: at };
      export const useMiniParts = () => parts;
      export const useMiniPartStyle = () => ({}), useLineCut = () => ({});
      export const useMiniCoverCorner = () => ({ borderRadius: 7 });
      export const useSongDrawn = (by, song) => { ${t}.drawn.told = by + " " + song; };
    `),
  },
);

test("closed, the copies follow the mini player at once: Next, and a pause", async () => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(MiniCopies));
  });
  const report = (next: object) =>
    act(() => {
      state.playback = { ...state.playback, ...next };
      for (const listener of state.listeners) listener();
    });
  try {
    assert.equal(state.drawn["title"], "Song a");
    const rounded = renderer!.root.findAll((node) =>
      [node.props["style"]].flat(3).some((style) => style?.borderRadius === 7),
    );
    assert.ok(rounded.length > 0, "the cover takes the motion's corner, not a fixed one (#3298)");
    await report({
      item: { id: "b", title: "Song b", artist: "Artist b", artworkUri: "file:///b.jpg" },
    });
    await report({ playWhenReady: false });
    assert.deepEqual(state.drawn, {
      cover: "file:///b.jpg",
      title: "Song b",
      artist: "Artist b",
      playing: false,
      told: "copies b",
    });
  } finally {
    await act(() => renderer?.unmount());
  }
});
