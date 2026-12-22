import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import type { PlaylistPageModel } from "../catalog/PlaylistPage.tsx";
import type { NativeYtSong } from "../native/waveYtMusic.ts";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import type { YtListLoad } from "./YtSongList.tsx";

// YouTube Music's reader of the Playlist page (#2589): what the page is given as pages arrive.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const core = JSON.stringify(import.meta.resolve("@wave/core"));
const read: { load: YtListLoad; inLibrary: ReadonlySet<string> } = {
  load: { status: "loading" },
  inLibrary: new Set(),
};
Object.assign(globalThis, { __ytPlaylist: read });

const [{ useYtPlaylistPage }] = await loadWithStubs<[typeof import("./ytPlaylistPage.tsx")]>(
  [import.meta.resolve("./ytPlaylistPage.tsx")],
  {
    ...nativeStubs(),
    "@/localisation/localisation": stubModule(`
      import { catalogueOf } from ${core};
      const localisation = { language: "en", strings: catalogueOf("en") };
      export const useLocalisation = () => localisation;
    `),
    "@/library/PlaylistItems": stubModule("export const playPlaylistEntries = () => {};"),
    "@/lib/screenTiming": stubModule(
      "export const useScreenContent = () => {}, useScreenSettled = () => true;",
    ),
    "./libraryFinder": stubModule(`
      const find = ({ videoId }) =>
        globalThis.__ytPlaylist.inLibrary.has(videoId) ? { id: 7 } : null;
      export const useLibraryFinder = () => find;
    `),
    "./routes": stubModule("export const useYtListHead = () => undefined;"),
    "./YtPlaylistHead": stubModule("export const YtPlaylistHead = () => null;"),
    "./ytPlaylistHeads": stubModule("export const keepYtPlaylistHead = () => {};"),
    "./YtSongList": stubModule(`
      const retry = () => {};
      export const useYtListPage = () => ({ load: globalThis.__ytPlaylist.load, retry });
    `),
  },
);

const song = (videoId: string): NativeYtSong => ({
  videoId,
  title: videoId,
  artists: ["Band"],
  album: null,
  albumId: null,
  durationMs: null,
  artworkUrl: null,
  explicit: false,
});

const loaded = (ids: readonly string[], rest: "reading" | "read" | "failed"): YtListLoad => ({
  status: "loaded",
  page: {
    head: { title: "Mixtape", line: "Someone", artworkUrl: null },
    kind: { type: "playlist" },
    songs: ids.map(song),
  },
  rest,
});

const Screen = () => createElement("page", { model: useYtPlaylistPage("PL1") } as object);

/** What the page is given for each of [loads], in turn, on one screen. */
const models = async (loads: readonly YtListLoad[]): Promise<PlaylistPageModel[]> => {
  const given: PlaylistPageModel[] = [];
  let tree: ReactTestRenderer | undefined;
  for (const load of loads) {
    read.load = load;
    await act(() => {
      if (tree === undefined) tree = create(createElement(Screen));
      else tree.update(createElement(Screen));
    });
    given.push(
      tree!.root.find((node) => (node.type as unknown) === "page").props.model as PlaylistPageModel,
    );
  }
  await act(() => tree?.unmount());
  return given;
};

const keys = (model: PlaylistPageModel) =>
  model.entries?.map((entry) => (entry.itemId === undefined ? entry.key : null));

test("its songs keep their keys as pages arrive, a repeated song's copies apart", async () => {
  const [loading, first, whole] = await models([
    { status: "loading" },
    loaded(["a", "b", "a"], "reading"),
    loaded(["a", "b", "a", "c", "b"], "read"),
  ]);
  assert.equal(loading!.entries, undefined);
  assert.ok(loading!.head, "the head's skeletons");
  assert.equal(loading!.skeletons, "page");
  assert.equal(first!.skeletons, "rest");
  assert.equal(first!.title, "Mixtape");
  assert.equal(new Set(keys(whole!)).size, 5);
  assert.deepEqual(keys(whole!)?.slice(0, 3), keys(first!));
  assert.equal(whole!.skeletons, null);
  assert.equal(whole!.restLine, null);
});

test("the songs read stay when the rest didn't come, and a line says so", async () => {
  const [model] = await models([loaded(["a"], "failed")]);
  assert.equal(model!.entries?.length, 1);
  assert.equal(typeof model!.restLine, "string");
  assert.equal(model!.quiet, null);
});

test("a playlist that couldn't be read is quiet, with a way to try again", async () => {
  const [model] = await models([{ status: "quiet", reason: "offline" }]);
  assert.equal(model!.entries, undefined);
  assert.equal(model!.head, null);
  assert.equal(model!.skeletons, null);
  assert.equal(model!.quiet?.reason, "offline");
  assert.equal(typeof model!.quiet?.retry, "function");
});

test("a song the Library has plays its file, and nothing of the playlist is edited", async () => {
  read.inLibrary = new Set(["b"]);
  const [model] = await models([loaded(["a", "b"], "read")]);
  read.inLibrary = new Set();
  assert.deepEqual(
    model!.entries?.map((entry) => entry.source),
    ["stream", "library"],
  );
  assert.equal(model!.playlistId, null);
  assert.equal(model!.abilities.reorder, false);
  assert.equal(model!.sortId, null);
});
