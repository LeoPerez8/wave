import assert from "node:assert/strict";
import { test } from "node:test";
import { cloneElement, createElement } from "react";
import { act, create } from "react-test-renderer";
import { loadWithStubs, nativeStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

test("Removed plays the visible search results from a legacy song without recovering it", async () => {
  const removals = ["Other", "Blue Moon", "Blue Sky", "Blue Train"].map((title, itemId) => ({
    source: "library",
    itemId,
    syncId: String(itemId),
    track: { title, artist: "Artist" },
    removedAt: 10 - itemId,
  }));
  const records = removals.map(({ syncId, removedAt }) => ({
    id: "legacy:" + syncId,
    kind: "legacy",
    at: removedAt,
    complete: false,
    before: [],
    after: [],
  }));
  const calls: unknown[] = [];
  Object.assign(globalThis, {
    IS_REACT_ACT_ENVIRONMENT: true,
    timelineTest: { cloneElement, removals, records, calls },
  });
  const url = import.meta.resolve("../app/library/playlist-timeline/[id].tsx");
  const [{ default: Timeline }] = await loadWithStubs<
    [typeof import("../app/library/playlist-timeline/[id].tsx")]
  >([url], {
    ...nativeStubs(),
    ...stubImports([url], /^react$|^@wave\/core$|playlistTimelinePresentation$|localisation$/, {
      "react-native": {
        View: '"view"',
      },
      "@/motion/useListChange": { useListChange: "() => ({})" },
      "expo-router": { useLocalSearchParams: '() => ({id:"42",filter:"removed"})' },
      "@/library/routes": { parseId: "Number" },
      "@/library/hooks": {
        usePlaylist: "() => null",
        usePlaylistRemovals: "() => globalThis.timelineTest.removals",
      },
      "@/library/playlistTimeline": {
        usePlaylistTimeline: "() => globalThis.timelineTest.records",
        useHiddenPlaylistTimelineActions: '() => ["legacy:2"]',
        hidePlaylistTimelineAction:
          'async (...args) => globalThis.timelineTest.calls.push(["hide", ...args])',
      },
      "@/sync/waveSignedIn": { useWaveSignedIn: "() => false" },
      "@/library/collaborativePlaylists": { useShownCollaborations: "() => new Map()" },
      "@/components/Text": { Text: '"text"' },
      "@/components/TextButton": { TextButton: '"button"' },
      "@/components/TextField": { TextField: '"search"' },
      "@/pageGradient/PageGradient": { PageTopGradient: "() => null" },
      "@/components/ScreenHeader": { ScreenHeader: "() => null" },
      "@/catalog/Artwork": { Artwork: "() => null" },
      "@/library/PlaylistItems": {
        playPlaylistEntries: '(...args) => globalThis.timelineTest.calls.push(["play", ...args])',
      },
      "@/library/playlists": {
        restoreRemovedPlaylistItem:
          'async (...args) => globalThis.timelineTest.calls.push(["recover", ...args])',
      },
    }),
    "react-native-reanimated": stubModule(`
      export const LayoutAnimationConfig = ({ children }) => children;
      const { cloneElement } = globalThis.timelineTest;
      export default {
        View: "view",
        FlatList: ({ data, renderItem }) =>
          data.map((item) => cloneElement(renderItem({ item }), { key: item.key })),
      };
    `),
  });
  let host!: ReturnType<typeof create>;
  await act(() => {
    host = create(createElement(Timeline));
  });
  await act(() => host.root.findByProps({ value: "" }).props.onChangeText("Blue"));
  const songs = host.root.findAllByProps({ label: "Play" });
  assert.deepEqual(
    songs.map((song) => song.props.accessibilityLabel),
    ["Play, Blue Moon, Artist", "Play, Blue Train, Artist"],
  );
  songs[1]!.props.onPress();
  assert.deepEqual(calls, [
    ["play", [removals[1], removals[3]], 1, { kind: "playlist", id: "42" }],
  ]);
  host.root.findAllByProps({ label: "Recover" })[1]!.props.onPress();
  host.root.findAllByProps({ label: "Hide" })[1]!.props.onPress();
  assert.deepEqual(calls.slice(1), [
    ["recover", 42, 3],
    ["hide", 42, "legacy:3", "local"],
  ]);
  await act(() => host.unmount());
});
