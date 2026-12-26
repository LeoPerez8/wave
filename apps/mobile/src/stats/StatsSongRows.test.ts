import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

// Most skipped's Dislike, from the row's button to the store: the menu's plan, the dislike's
// writer and the set of disliked songs are the app's own; the database and the toast are not.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Kept {
  readonly key: string;
}
const scope = {
  kept: new Map<string, Kept>(),
  stars: new Set<number>(),
  toasts: [] as { on: boolean; count: number; undo: () => void }[],
};
Object.assign(globalThis, { __songRows: scope });

const effect = JSON.stringify(import.meta.resolve("effect/Effect"));
const url = (path: string) => import.meta.resolve(path);
const REAL_MODULES = [
  url("./StatsSongRows.tsx"),
  url("../songs/mixedSongs.ts"),
  url("../playback/rowSwipe.ts"),
  url("../playback/itemActions.ts"),
  url("../playback/actionTargets.ts"),
  url("../library/dislikes.ts"),
  url("../library/dislikeSongs.ts"),
];
const REAL =
  /^(?:react|effect|effect\/.*|@wave\/.*|@\/songs\/mixedSongs|@\/playback\/rowSwipe|@\/library\/dislikes|@\/library\/dislikeSongs|\.\/(?:dislikes|dislikeSet|libraryChanges|itemActions|actionTargets|menuOnce|goToArtistPress))$/;

const [{ StatsSongRows }] = await loadWithStubs<[typeof import("./StatsSongRows.tsx")]>(
  [REAL_MODULES[0]] as never,
  {
    ...stubImports(REAL_MODULES, REAL, {
      "@/catalog/grid": { twoLineRowHeight: "() => 60" },
      "@/components/IconButton": { IconButton: `"iconButton"` },
      "@/lib/usePositions": { usePositions: "() => new Map()" },
      "@/selection/useListSelection": { useListSelection: "() => ({ selecting: false })" },
      "@/playback/snapshotSongs": { isSnapshotSong: "() => false" },
      "@/library/routes": { currentPath: `() => "/library/stats/song-lists"` },
      "@/nowPlaying/pageInSight": { pathInSight: `() => "/library/stats/song-lists"` },
      "@/settings/swipeActions": { swipeSettingsNow: `() => ({ left: "none", right: "none" })` },
      "@/overlay/dislikeToast": {
        showDislikeToast: `(on, count, undo) => globalThis.__songRows.toasts.push({ on, count, undo })`,
      },
      "@/library/favorites": {
        favoriteIdsNow: "() => globalThis.__songRows.stars",
        withoutFileVideosNow: "() => new Set()",
      },
      "@/ytmusic/streamedArtist": { streamedArtistContextNow: "() => ({})" },
      "./favorites": {
        knownStarNow: "(id) => globalThis.__songRows.stars.has(id)",
        currentFavoriteIds: "async () => globalThis.__songRows.stars",
      },
      "./starSongs": {
        starSongs: `async ({ tracks }, on) => {
          for (const { id } of tracks) globalThis.__songRows.stars[on ? "add" : "delete"](id);
        }`,
      },
      "./runtime": { appRuntime: "{ runPromise: (effect) => Effect.runPromise(effect) }" },
      "@/playback/Queue": {
        queueState: "{ get: () => ({ entries: [], index: 0 }) }",
      },
    }),
    ...nativeStubs(),
    "./mixedItems": stubModule(
      "export const trackEntry = () => null, mixedTarget = () => null, trackItemKey = () => null;",
    ),
    "@/songs/SongList": stubModule(`
      import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
      const Row = ({ accessory = null }) => accessory;
      export const SongPreview = ({ data, decorateRow }) =>
        data.map((entry, key) => createElement("song", { key }, decorateRow(createElement(Row), entry)));`),
    "./LibraryStore": stubModule(`
      import * as Effect from ${effect};
      const { kept } = globalThis.__songRows;
      const store = {
        listDislikes: Effect.sync(() => [...kept.values()]),
        dislikedTracks: Effect.succeed([]),
        videoIds: () => Effect.succeed(new Map()),
        setDislikes: (songs) => Effect.sync(() => { for (const song of songs) kept.set(song.key, song); }),
        removeDislikes: (keys) => Effect.sync(() => keys.flatMap((key) => {
          const song = kept.get(key);
          kept.delete(key);
          return song === undefined ? [] : [song];
        })),
      };
      export const LibraryStore = { use: (run) => run(store) };`),
  },
);

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 5)));
const track = { id: 7, title: "Amber Static", artist: "Someone", durationMs: 180_000, path: "/a" };
const songs = [
  { item: { source: "library", track }, reason: { kind: "skipped", times: 9, of: 11 } },
];

test("a most skipped song's Dislike marks it, and Undo or a second tap takes it back", async () => {
  scope.stars.add(7);
  let tree: ReactTestRenderer | undefined;
  const button = () => tree!.root.findByType("iconButton" as never).props;
  const disliked = () => button().accessibilityState.checked as boolean;
  try {
    act(() => {
      tree = create(createElement(StatsSongRows, { kind: "skipped", songs } as never));
    });
    await settle();
    assert.equal(button().label, "Dislike, Amber Static");
    assert.equal(disliked(), false);

    act(() => button().onPress());
    await settle();
    assert.equal(disliked(), true, "the thumb fills and the song stays on the list");
    assert.deepEqual([...scope.kept.keys()], ["7"]);
    assert.equal(scope.stars.has(7), false);
    assert.deepEqual(
      scope.toasts.map(({ on, count }) => [on, count]),
      [[true, 1]],
    );

    act(() => scope.toasts[0]!.undo());
    await settle();
    assert.equal(disliked(), false);
    assert.equal(scope.kept.size, 0);
    assert.equal(scope.stars.has(7), true, "Undo gives the star back");

    act(() => button().onPress());
    await settle();
    act(() => button().onPress());
    await settle();
    assert.equal(disliked(), false);
    assert.equal(scope.kept.size, 0);
  } finally {
    act(() => tree?.unmount());
  }
});

test("only Most skipped's rows have Dislike", () => {
  let tree: ReactTestRenderer | undefined;
  act(() => {
    tree = create(createElement(StatsSongRows, { kind: "finished", songs } as never));
  });
  assert.equal(tree!.root.findAllByType("iconButton" as never).length, 0);
  act(() => tree!.unmount());
});
