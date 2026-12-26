import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  loadWithStubs,
  mappingReanimated,
  nativeStubs,
  stubModule,
  uiFrame,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ NearScreen }] = await loadWithStubs<[typeof import("./NearScreen.tsx")]>(
  [import.meta.resolve("./NearScreen.tsx")],
  {
    ...nativeStubs(),
    "react-native-reanimated": mappingReanimated,
    "react-native-worklets": stubModule(
      `export const scheduleOnRN = (run, ...args) => run(...args);`,
    ),
  },
  { worklets: true },
);

test("a section measured before those over it are ready isn't near until measured again", () => {
  // The window is 800 high (`nativeStubs`), and nobody scrolls.
  const scroll = { get: () => 0 } as never;
  const children = (near: boolean) => createElement("section", { near });
  const screen = (ready: boolean) => {
    const props = { scroll, ready, children };
    return createElement(NearScreen, props);
  };
  let tree: ReactTestRenderer | undefined;
  const measured = (y: number) =>
    act(() => {
      tree!.root.findByType("view" as never).props.onLayout?.({ nativeEvent: { layout: { y } } });
      uiFrame();
    });
  const near = () => tree!.root.findByType("section" as never).props.near;
  try {
    act(() => {
      tree = create(screen(false));
    });
    measured(300);
    act(() => tree!.update(screen(true)));
    act(() => uiFrame());
    assert.equal(near(), false, "the old position doesn't count");
    measured(1500);
    assert.equal(near(), false);
    measured(900);
    assert.equal(near(), true);
  } finally {
    act(() => tree?.unmount());
  }
});
