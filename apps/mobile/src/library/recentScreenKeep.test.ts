import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const state: { focuses: (() => void)[]; reads: string[] } = { focuses: [], reads: [] };
Object.assign(globalThis, { __recentScreenKeepTest: state });

const [{ useRecentScreenKeep }] = await loadWithStubs<[typeof import("./recentScreenKeep.ts")]>(
  [import.meta.resolve("./recentScreenKeep.ts")],
  {
    "expo-router": stubModule(`
    export const useFocusEffect = focus => globalThis.__recentScreenKeepTest.focuses.push(focus);
  `),
    "./sharedQueries": stubModule(`
    export const keepRecentlyOpened = query => globalThis.__recentScreenKeepTest.reads.push(query.key);
  `),
  },
);

test("a preloaded playlist starts no retained read until its route gets focus", async () => {
  state.focuses = [];
  state.reads = [];
  const query = { key: "playlist:42" };
  const Screen = () => {
    useRecentScreenKeep(query as never);
    return null;
  };
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(Screen));
  });
  try {
    assert.deepEqual(state.reads, [], "building the hidden route doesn't start its retained read");
    await act(() => state.focuses[0]!());
    assert.deepEqual(
      state.reads,
      ["playlist:42"],
      "a tap that opens the route keeps its data ready",
    );
  } finally {
    await act(() => renderer?.unmount());
  }
});
