import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, type ReactNode } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { makeExternalStore } from "@wave/client/externalStore";
import { catalogueOf, type ReleaseProgress } from "@wave/core";

import { loadWithStubs, nativeStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

// A playlist's status details card follows each status while it is open (#2640).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Now {
  readonly download: string | null;
  readonly release: ReleaseProgress | undefined;
}
const now = makeExternalStore<Now>({ download: null, release: undefined });
const seen: {
  menu?: {
    readonly extraEntries: readonly { readonly action: string; readonly onPress: () => void }[];
  };
  card?: (finish: () => void) => ReactNode;
} = {};
const row = { id: 4, name: "Road", trackCount: 1, unavailableCount: 0, durationMs: 60_000 };
Object.assign(globalThis, {
  statusDetailsTest: {
    now,
    seen,
    localisation: { language: "en", strings: catalogueOf("en") },
    detail: { playlist: { ...row, artworkPaths: [] }, items: [{ itemId: 1, source: "library" }] },
  },
});

const react = JSON.stringify(import.meta.resolve("react"));
/** A stub hook's read of the statuses, followed as the app's stores are. */
const NOW = `(({ now }) => useSyncExternalStore(now.subscribe, now.get))(globalThis.statusDetailsTest)`;
const url = import.meta.resolve("./libraryPlaylistPage.tsx");
const [{ useLibraryPlaylistPage }] = await loadWithStubs<
  [typeof import("./libraryPlaylistPage.tsx")]
>([url], {
  ...nativeStubs(),
  ...stubImports([url], /^react$|^@wave\//, {
    "react-native": { View: '"view"', useWindowDimensions: "() => ({ width: 400 })" },
    "@/catalog/grid": { CELL: "8", grid: "{ margin: 16 }" },
    "@/localisation/localisation": {
      useLocalisation: "() => globalThis.statusDetailsTest.localisation",
    },
    "@/components/Text": { Text: '"text"' },
    "@/components/TextButton": { TextButton: "() => null" },
    "@/catalog/PlaylistHead": {
      PlaylistHead: "({ model }) => { model.onMenu(); return null; }",
    },
    "@/perf/perf": { PERF_ENABLED: "false" },
    "@/playback/ActionsMenu": {
      openPlaylistActions: "(_, menu) => { globalThis.statusDetailsTest.seen.menu = menu; }",
    },
    "@/overlay/overlay": {
      presentOverlay: "async ({ render }) => { globalThis.statusDetailsTest.seen.card = render; }",
    },
    "@/library/hooks": {
      usePlaylist: `() => globalThis.statusDetailsTest.detail`,
    },
    "@/library/routes": { useKnownRow: "() => undefined" },
    "@/library/playlistSongSetting": {
      usePlaylistSongSort: '() => ({ key: "releaseDate" })',
    },
    "@/library/playlistSongSort": { orderPlaylistEntries: "(items) => items" },
    "@/library/usePlaylistDates": { usePlaylistDates: "() => undefined" },
    "@/library/collaborativePlaylists": {
      useShownCollaborations: "() => new Map()",
      CollaborativeMembers: "() => null",
      PrivateCopyNotice: "() => null",
      usePrivateCopyNotice: "() => false",
    },
    "@/library/importProgress": { useImportProgress: "() => null" },
    "@/library/PlaylistImportLine": {
      usePlaylistImportView: "() => null",
      PlaylistImportLine: "() => null",
    },
    "@/library/ImportProgressLine": { ImportProgressLine: "() => null" },
    "@/library/ImportCoverRing": { ImportCoverRing: "() => null" },
    "@/library/UnavailableEntry": { UnavailableTryAgain: "() => null" },
    "@/library/YtLibraryReadLine": { YtLibraryReadLine: "() => null" },
    "@/library/ytLibraryImport": { useYtLibraryBatch: "() => ({ reads: [] })" },
    "@/library/tryAgainUnavailable": { useTryingAgain: "() => false" },
    "@/settings/ytMusic": { useYtMusicEnabled: "() => false" },
    "@/ytmusic/DownloadGroupControls": {
      DownloadProgressLine: "({ download }) => download.progress",
    },
  }),
  "@/library/releaseDates": stubModule(
    `import { useSyncExternalStore } from ${react};
     export const releaseStatus = { useValue: () => ({ 4: ${NOW}.release }) };`,
  ),
  "@/ytmusic/YtSongList": stubModule(
    `import { useSyncExternalStore } from ${react};
     export const useYtPlaylistDownloadButton = () => ({ progress: ${NOW}.download, group: null });`,
  ),
});

const text = (tree: ReactTestRenderer): string => JSON.stringify(tree.toJSON());

test("the open card's download and release-date progress move with the page's", async () => {
  now.set({ download: "Downloading · 3 of 10", release: { done: 1, total: 8, offline: false } });
  const Screen = () => useLibraryPlaylistPage(4).model.head;
  let page!: ReactTestRenderer;
  let card!: ReactTestRenderer;
  await act(() => {
    page = create(createElement(Screen));
  });
  seen.menu!.extraEntries.find((entry) => entry.action === "playlistStatus")!.onPress();
  await act(() => {
    card = create(seen.card!(() => {}) as ReturnType<typeof createElement>);
  });
  const { releaseProgress } = catalogueOf("en").playlists;
  assert.ok(text(card).includes("3 of 10"));
  assert.ok(text(card).includes(releaseProgress(1, 8)));

  await act(() =>
    now.set({ download: "Downloading · 4 of 10", release: { done: 5, total: 8, offline: false } }),
  );
  assert.ok(text(card).includes("4 of 10"));
  assert.ok(text(card).includes(releaseProgress(5, 8)));

  await act(() => now.set({ download: null, release: undefined }));
  assert.ok(!text(card).includes("of 10"));
  assert.ok(!text(card).includes(releaseProgress(5, 8)));
  await act(() => {
    card.unmount();
    page.unmount();
  });
});
