import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import type { QueueTrack } from "./queueTracks.ts";

// The playing streamed song's menu shows the cover Now Playing shows (#2750).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const phone = globalThis as unknown as { __albumCover?: string };

const [{ StreamedCover, StreamedMenuCover }] = await loadWithStubs<
  [typeof import("./StreamedCover.tsx")]
>([import.meta.resolve("./StreamedCover.tsx")], {
  ...nativeStubs(),
  "./queueTracks": stubModule(`
      const palette = {vibrant: "#a04310"};
      export const queueTracks = {
        subscribe: () => () => {},
        get: () => ({get: id => id.endsWith("madeup00001") ? {palette} : undefined}),
      };
    `),
  "@/overlay/MenuArtwork": stubModule(`export const MenuArtwork = "artwork";`),
  "@/catalog/songArtwork": stubModule(
    `export const useSongArtwork = (cover) => globalThis.__albumCover ?? cover;`,
  ),
});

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
    tree = create(createElement(StreamedCover, { track: of }));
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

test("a streamed menu uses queued colours, else the Library path, only for visible art", () => {
  let tree!: ReactTestRenderer;
  const render = (videoId: string, uri?: string) =>
    createElement(StreamedMenuCover, { title: "Song", videoId, uri, libraryPath: "/local.jpg" });
  act(() => {
    tree = create(render("madeup00001", OWN));
  });
  const cover = () => tree.root.find((node) => (node.type as unknown) === "artwork").props;
  assert.equal(cover().uri, OWN);
  assert.deepEqual(cover().palette, { vibrant: "#a04310" });
  assert.equal(cover().path, null);
  act(() => tree.update(render("madeup00002", OWN)));
  assert.equal(cover().path, "/local.jpg");
  act(() => tree.update(render("madeup00001")));
  assert.equal(cover().uri, undefined);
  assert.equal(cover().path, null);
  assert.equal(cover().palette, null);
  act(() => tree.unmount());
});
