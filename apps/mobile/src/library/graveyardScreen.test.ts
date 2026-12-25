import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubImports } from "../perf/renderHarness.ts";

// A playlist's Graveyard goes back once its last song leaves (#2640).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const screen: { items: readonly object[] | undefined; focused: boolean; backs: number } = {
  items: undefined,
  focused: true,
  backs: 0,
};
Object.assign(globalThis, { graveyardTest: screen });

const url = import.meta.resolve("../app/library/playlist-graveyard/[id].tsx");
const removedRows = import.meta.resolve("../songs/removedRows.ts");
const react = JSON.stringify(import.meta.resolve("react"));
const [{ default: GraveyardScreen }] = await loadWithStubs<
  [typeof import("../app/library/playlist-graveyard/[id].tsx")]
>([url], {
  ...nativeStubs(),
  // The shared go-back-once-empty hook runs for real, on the router and focus stubbed here.
  ...stubImports([url, removedRows], /^react$|^@wave\/|^@\/songs\/removedRows$/, {
    "react-native": { View: '"view"' },
    "expo-router": {
      useLocalSearchParams: '() => ({ id: "4" })',
      // Runs while the screen is in front, and again as it comes back.
      useFocusEffect: `(effect) => {
        const { focused } = globalThis.graveyardTest;
        React.useEffect(() => (focused ? effect() : undefined), [effect, focused]);
      };
      import * as React from ${react}`,
    },
    "@/lib/timingRouter": {
      router: "{ canGoBack: () => true, back: () => { globalThis.graveyardTest.backs++; } }",
    },
    "@/library/hooks": { usePlaylistGraveyard: "() => globalThis.graveyardTest.items" },
    "@/pageGradient/PageGradient": { PageTopGradient: "() => null" },
    "@/components/ScreenHeader": { ScreenHeader: "() => null" },
    "@/components/IconButton": { IconButton: "() => null" },
    "@/songs/SongList": { SongList: "() => null" },
  }),
});

/** How many times the screen went back after each of [steps], in turn. */
const backsAfter = async (steps: readonly Partial<typeof screen>[]): Promise<number[]> => {
  Object.assign(screen, { items: undefined, focused: true, backs: 0 });
  const backs: number[] = [];
  let tree: ReactTestRenderer | undefined;
  for (const step of steps) {
    Object.assign(screen, step);
    await act(() => {
      if (tree === undefined) tree = create(createElement(GraveyardScreen));
      else tree.update(createElement(GraveyardScreen));
    });
    backs.push(screen.backs);
  }
  await act(() => tree?.unmount());
  return backs;
};

const song = { itemId: 1 };

test("it stays while loading and while it has songs, and goes back once the last one leaves", async () => {
  assert.deepEqual(
    await backsAfter([{ items: undefined }, { items: [song] }, { items: [] }]),
    [0, 0, 1],
  );
});

test("emptied under another screen, it goes back only once that one closes", async () => {
  assert.deepEqual(
    await backsAfter([{ items: [song] }, { items: [], focused: false }, { focused: true }]),
    [0, 0, 1],
  );
});
