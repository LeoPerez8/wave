import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// A playlist's YT Music song on a Magic Queue page shows a cover even when its
// playlist entry was stored without one: its video's thumbnail, the cover
// playback shows for it ("Brain Stew" showed a blank tile).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const SCOPE_KEY = "__waveStreamedTile";
const scope = (): { card: Record<string, unknown> | null } => {
  const global = globalThis as unknown as Record<string, { card: null } | undefined>;
  return (global[SCOPE_KEY] ??= { card: null });
};
scope();
const shared = `globalThis.${SCOPE_KEY}`;

const [{ StreamedTile }] = await loadWithStubs<[typeof import("./StreamedTile.tsx")]>(
  [import.meta.resolve("./StreamedTile.tsx")],
  {
    ...nativeStubs(),
    "@/catalog/cards/SongCard": stubModule(`
      export const SongCard = (props) => { ${shared}.card = props; return null; };
    `),
    "@/localisation/localisation": stubModule(`
      export const useLocalisation = () => ({ strings: { discover: { startMagicQueue: (t) => t } } });
    `),
    "@/playback/mixedItems": stubModule(`
      export const ytTrackItem = (song) => ({ kind: "yt", id: song.videoId });
    `),
    "@/selection/useHomeSelection": stubModule(`export const useHomeTiles = () => {};`),
    "@/ytmusic/YtSongActions": stubModule(`export const openYtSongActions = () => {};`),
    "./magicQueueSection": stubModule(`export const startStreamedMagicQueueFrom = () => {};`),
  },
);

const selection = {
  enabled: false,
  selecting: false,
  isChecked: () => false,
  toggle: () => {},
  start: () => {},
} as unknown as Parameters<typeof StreamedTile>[0]["selection"];

const coverOf = async (artworkUrl: string | null): Promise<unknown> => {
  const song = {
    videoId: "brainStew1",
    title: "Brain Stew",
    artists: ["Green Day"],
    album: "Insomniac",
    artworkUrl,
  } as unknown as Parameters<typeof StreamedTile>[0]["song"];
  let renderer: ReturnType<typeof create> | undefined;
  await act(() => {
    renderer = create(createElement(StreamedTile, { song, size: 100, selection }));
  });
  try {
    assert.equal(scope().card!.overlay, "compact");
    return scope().card!.artworkUri;
  } finally {
    await act(() => renderer!.unmount());
  }
};

test("a streamed seed stored without a cover shows its video's thumbnail", async () => {
  assert.equal(await coverOf(null), "https://i.ytimg.com/vi/brainStew1/mqdefault.jpg");
  assert.equal(await coverOf(""), "https://i.ytimg.com/vi/brainStew1/mqdefault.jpg");
});

test("a streamed seed with a cover shows that cover", async () => {
  assert.equal(
    await coverOf("https://lh3.googleusercontent.com/x=w120-h120"),
    "https://lh3.googleusercontent.com/x=w120-h120",
  );
});
