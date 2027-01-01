import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import type { PlaylistPageModel } from "../catalog/PlaylistPage.tsx";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// The Library's reader of the Playlist page (#2589): a playlist kept on the phone draws its own
// data in its first frame, never a skeleton.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const read: { known: unknown; detail: unknown } = { known: undefined, detail: undefined };
Object.assign(globalThis, { __libraryPlaylist: read });

const nothing = (...names: readonly string[]): string =>
  stubModule(names.map((name) => `export const ${name} = () => null;`).join("\n"));

const [{ useLibraryPlaylistPage }] = await loadWithStubs<
  [typeof import("./libraryPlaylistPage.tsx")]
>([import.meta.resolve("./libraryPlaylistPage.tsx")], {
  ...nativeStubs(),
  "react-native": stubModule('export const View = "view", useWindowDimensions = () => ({});'),
  "@/library/hooks": stubModule(
    "export const usePlaylist = () => globalThis.__libraryPlaylist.detail;",
  ),
  "@/library/routes": stubModule(
    "export const useKnownRow = () => globalThis.__libraryPlaylist.known;",
  ),
  "@/library/playlistSongSetting": stubModule(
    'export const playlistSongSetting = () => {}, usePlaylistSongSort = () => ({ key: "custom" });',
  ),
  "@/library/collaborativePlaylists": stubModule(`
    const none = new Map();
    export const useShownCollaborations = () => none, useCollaborativePage = () => {};
    export const CollaborativeMembers = null, PrivateCopyNotice = null;
    export const usePrivateCopyNotice = () => false;
  `),
  "@/library/playlistSongSort": nothing("orderPlaylistEntries"),
  "@/library/usePlaylistDates": stubModule("export const usePlaylistDates = () => undefined;"),
  "@/library/releaseDates": stubModule("export const releaseStatus = {};"),
  "@/lib/screenTiming": nothing("useScreenContent", "useScreenSettled"),
  "@/localisation/localisation": nothing("useLocalisation"),
  "@/components/Text": nothing("Text"),
  "@/components/TextButton": nothing("TextButton"),
  "@/catalog/grid": stubModule("export const CELL = 8, grid = {};"),
  "@/catalog/PlaylistHead": nothing("PlaylistHead"),
  "@/perf/perf": stubModule("export const PERF_ENABLED = false, perfMark = () => {};"),
  "@/playback/ActionsMenu": nothing("openPlaylistActions"),
  "@/library/backgroundFill": nothing("playlistOpened"),
  "@/library/LibraryStore": nothing("LibraryStore"),
  "@/library/ImportCoverRing": nothing("ImportCoverRing"),
  "@/library/ImportProgressLine": nothing("ImportProgressLine"),
  "@/library/PlaylistImportLine": nothing("PlaylistImportLine", "usePlaylistImportView"),
  "@/library/importProgress": nothing("useImportProgress"),
  "@/library/PlaylistItems": nothing("playPlaylistEntries"),
  "@/library/runtime": nothing("appRuntime"),
  "@/library/TrackList": nothing("songCount"),
  "@/library/UnavailableEntry": nothing("UnavailableTryAgain"),
  "@/library/tryAgainUnavailable": nothing("useTryingAgain"),
  "@/library/YtLibraryReadLine": nothing("YtLibraryReadLine"),
  "@/library/ytLibraryImport": nothing("useYtLibraryBatch"),
  "@/ytmusic/DownloadGroupControls": nothing("DownloadProgressLine"),
  "@/ytmusic/YtSongList": nothing("useYtPlaylistDownloadButton"),
  "@/settings/ytMusic": nothing("useYtMusicEnabled"),
  "@/overlay/overlay": nothing("presentOverlay"),
  "@/collaboration/routes": nothing("openCollaboration"),
  "@/library/PlaylistCoverCard": nothing("openPlaylistCoverCard"),
});

const row = (trackCount: number) => ({ id: 4, name: "Road", trackCount, artworkPaths: [] });

/** The model of the page's first frame, from what the list [known] and memory ([detail]) hold. */
const firstFrame = async (known: unknown, detail: unknown): Promise<PlaylistPageModel> => {
  Object.assign(read, { known, detail });
  const Screen = () => createElement("page", { model: useLibraryPlaylistPage(4).model } as object);
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(createElement(Screen));
  });
  const { model } = tree.root.find((node) => (node.type as unknown) === "page").props;
  await act(() => tree.unmount());
  return model as PlaylistPageModel;
};

test("a known playlist whose songs aren't in memory draws its head and no skeletons", async () => {
  const model = await firstFrame(row(3000), undefined);
  assert.ok(model.head);
  assert.equal(model.entries, undefined);
  assert.equal(model.skeletons, null);
});

test("a playlist in memory has its songs in the first frame", async () => {
  const items = [{ itemId: 1 }, { itemId: 2 }];
  const model = await firstFrame(row(2), { playlist: row(2), items });
  assert.equal(model.entries, items);
  assert.equal(model.skeletons, null);
});

test("a playlist known to be empty says so before it's read", async () => {
  const model = await firstFrame(row(0), undefined);
  assert.deepEqual(model.entries, []);
  assert.equal(model.provisional, true);
  assert.equal(model.emptyNote, true);
});

test("only a complete detail confirms that the last occurrence disappeared", async () => {
  const detail = { playlist: row(0), items: [] };
  assert.equal((await firstFrame(row(1), { ...detail, incomplete: true })).provisional, true);
  assert.equal((await firstFrame(row(1), detail)).provisional, false);
  const gaps = await firstFrame(row(2), { ...detail, omittedKeys: ["1"] });
  assert.equal(gaps.provisional, false);
  assert.deepEqual(gaps.omittedKeys, ["1"]);
});

test("a playlist nothing is known of yet draws no skeleton either", async () => {
  const model = await firstFrame(undefined, undefined);
  assert.equal(model.head, null);
  assert.equal(model.gone, false);
  assert.equal(model.skeletons, null);
});

test("its songs arriving leave the head the row it was drawn from, until something in it changed", async () => {
  const known = { ...row(2), artworkPaths: ["a.jpg"] };
  const items = [{ itemId: 1 }, { itemId: 2 }];
  const drawn = async (playlist: object) => {
    const { head } = await firstFrame(known, { playlist, items });
    return (head as ReactElement<{ shown: { playlist: object } }>).props.shown.playlist;
  };
  assert.equal(await drawn({ ...known, artworkPaths: ["a.jpg"] }), known);
  assert.deepEqual(await drawn({ ...known, name: "Way" }), { ...known, name: "Way" });
});
