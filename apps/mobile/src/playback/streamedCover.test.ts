import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import type { QueueTrack } from "./queueTracks.ts";

// The playing streamed song's menu shows the cover Now Playing shows (#2750).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const phone = globalThis as unknown as { __albumCover?: string };

const [{ StreamedCover }] = await loadWithStubs<[typeof import("./StreamedCover.tsx")]>(
  [import.meta.resolve("./StreamedCover.tsx")],
  {
    ...nativeStubs(),
    "@/catalog/Artwork": stubModule(`export const Artwork = "artwork";`),
    "@/catalog/songArtwork": stubModule(
      `export const useSongArtwork = (cover) => globalThis.__albumCover ?? cover;`,
    ),
  },
);

const OWN = "https://example.com/own.jpg";
const track = (thumbPath?: string) =>
  ({
    title: "Paper Moonrise",
    artist: "Night Ferry",
    album: null,
    thumbPath,
    ytSong: { videoId: "madeup00001", artworkUrl: OWN },
  }) as unknown as QueueTrack;

const shown = (of: QueueTrack): string => {
  let tree: ReactTestRenderer | undefined;
  act(() => {
    tree = create(createElement(StreamedCover, { track: of, size: 40 }));
  });
  const { uri } = tree!.root.find((node) => (node.type as unknown) === "artwork").props;
  act(() => tree!.unmount());
  return uri as string;
};

test("a streamed song's menu shows its album's cover once found, else its thumb, else its own", () => {
  assert.match(shown(track()), /own\.jpg$/);
  assert.match(shown(track("/covers/thumb.jpg")), /thumb\.jpg$/);
  phone.__albumCover = "/covers/album.jpg";
  assert.match(shown(track("/covers/thumb.jpg")), /album\.jpg$/);
});
