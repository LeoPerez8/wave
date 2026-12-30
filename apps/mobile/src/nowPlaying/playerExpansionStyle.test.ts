import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// The credits and controls must come back to their place when the player opens from anywhere but
// the mini player, after a close that shrank them into it.

type Style = Record<string, unknown>;
interface Cell<T> {
  value: T;
}
const cell = <T>(value: T) => ({ value, get: () => value });
const state = {
  active: true,
  offset: 0,
  reduced: false,
  read: (): Style => ({}),
};
const HEIGHT = 800;
const SOURCE = { x: 10, y: 700, width: 100, height: 40 };
const TARGET = { x: 40, y: 500, width: 300, height: 80 };
Object.assign(globalThis, {
  playerExpansionTest: { state, source: cell(SOURCE), target: cell(TARGET), HEIGHT },
});

const url = import.meta.resolve("./playerExpansion.ts");
const [{ usePlayerExpansionStyle: readExpansionStyle }] = await loadWithStubs<
  [typeof import("./playerExpansion.ts")]
>([url], {
  ...nativeStubs(),
  "react-native-reanimated": stubModule(
    `export const useAnimatedStyle = (read) => { globalThis.playerExpansionTest.state.read = read; return {}; };`,
  ),
  "@/motion/motionDuration": stubModule(
    `export const useReducedMotion = () => globalThis.playerExpansionTest.state.reduced;`,
  ),
  "./sheet": stubModule(`
      const t = globalThis.playerExpansionTest;
      export const miniPlayerExpansionActive = { get: () => t.state.active };
      export const miniPlayerExpansionRects = { credits: t.source };
      export const nowPlayingExpansionRects = { credits: t.target };
      export const sheetHeight = { get: () => t.HEIGHT };
      export const sheetOffset = { get: () => t.state.offset };
    `),
});

const AT_REST = [{ translateX: 0 }, { translateY: 0 }, { scaleX: 1 }, { scaleY: 1 }];

/** The view as Reanimated keeps it: each run's properties over the last ones, none ever dropped. */
const view = () => {
  readExpansionStyle("credits");
  const drawn: Cell<Style> = { value: {} };
  return {
    frame: (active: boolean, offset: number): unknown => {
      Object.assign(state, { active, offset });
      drawn.value = { ...drawn.value, ...state.read() };
      return drawn.value["transform"];
    },
  };
};

test("a player opened from a link shows its credits in place after closing into the mini player", () => {
  state.reduced = false;
  const { frame } = view();
  assert.deepEqual(frame(true, 0), AT_REST);
  assert.notDeepEqual(frame(true, HEIGHT), AT_REST, "closed into the mini player");
  // The sheet is hidden: no expansion any more. Then a song link opens it.
  frame(false, HEIGHT);
  assert.deepEqual(frame(false, 0), AT_REST);
});

test("turning motion off keeps the credits in place", () => {
  state.reduced = true;
  assert.deepEqual(view().frame(true, HEIGHT), AT_REST);
});
