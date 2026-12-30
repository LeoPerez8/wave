import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// The mini player's and the player's parts as Reanimated keeps them: a property a style stops
// returning would stay as it was (#3265), so each style is read frame by frame over the last one.

type Style = Record<string, unknown>;
const HEIGHT = 800;
const state = { offset: HEIGHT, reduced: false, shown: false, eased: [] as number[] };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, playerMorphTest: { state, HEIGHT } });
const t = "globalThis.playerMorphTest";

const [morph] = await loadWithStubs<[typeof import("./playerMorph.tsx")]>(
  [import.meta.resolve("./playerMorph.tsx")],
  {
    ...nativeStubs(),
    "react-native": stubModule(`
      export const View = "view", StyleSheet = { absoluteFill: {} };
      export const Dimensions = { get: () => ({ fontScale: 1 }) };
      export const useWindowDimensions = () => ({ width: 400, height: ${t}.HEIGHT });
    `),
    "@/native/drawnTextSizes": stubModule("export const drawnTextSizes = (scale) => [0, scale];"),
    "react-native-reanimated": stubModule(`
      export const makeMutable = (v) => ({ get: () => v, set: (n) => { v = n; } });
      export const useAnimatedStyle = (read) => read;
      export const withTiming = (to) => { ${t}.state.eased.push(to); return to; };
      export default { View: "view" };
    `),
    "@/motion/motionDuration": stubModule(`
      export const useReducedMotion = () => ${t}.state.reduced;
      export const motionDuration = (ms) => ms, timingConfig = (duration) => ({ duration });
    `),
    "@/theme/useThemeColor": stubModule("export const useThemeColor = () => 'white';"),
    "@/playback/miniPlayerShape": stubModule(
      `export const ART_RADIUS = 20, MINI_BUTTON = 48, MINI_PLAY = 24;`,
    ),
    "./sheet": stubModule(`
      export const sheetHeight = { get: () => ${t}.HEIGHT };
      export const sheetOffset = { get: () => ${t}.state.offset };
      export const isNowPlayingShown = () => ${t}.state.shown;
    `),
  },
);

const TABS = { x: 24, y: 650, width: 352, height: 56 };
const LIBRARY = { ...TABS, y: 720 };
const tabs = {};
const library = {};
const ref = (x: number, y: number, width: number, height: number) => ({
  current: {
    measureLayout: (_: unknown, then: (...rect: number[]) => void) => then(x, y, width, height),
  } as never,
});
const part = (name: Parameters<typeof morph.useMiniPartStyle>[0]) => {
  const read = morph.useMiniPartStyle(name) as unknown as () => Style;
  let drawn: Style = {};
  return (offset: number): Style => {
    state.offset = offset;
    drawn = { ...drawn, ...read() };
    return drawn;
  };
};
const container = (offset: number) => {
  state.offset = offset;
  let drawn: Record<"top" | "bottom" | "content", Style> | undefined;
  function Container() {
    const { top, bottom, content } = morph.useMorphContainer() as unknown as Record<
      "top" | "bottom" | "content",
      () => Style
    >;
    drawn = { top: top(), bottom: bottom(), content: content() };
    return null;
  }
  act(() => void create(createElement(Container)));
  assert.ok(drawn);
  return drawn;
};

beforeEach(() => {
  Object.assign(state, { offset: HEIGHT, reduced: false, shown: false });
  state.eased.length = 0;
  morph.placeMiniPlayer(tabs, TABS);
  morph.measureMiniPart("credits", ref(64, 6, 180, 44), ref(0, 0, 0, 0));
});

test("a finger's travel carries the container's top edge with it, on either mini player", () => {
  assert.equal(morph.sheetTravel(-TABS.y, false), -HEIGHT);
  morph.placeMiniPlayer(library, LIBRARY);
  assert.equal(morph.sheetTravel(-LIBRARY.y, false), -HEIGHT);
  assert.equal(morph.sheetTravel(-100, true), -100, "a plain sheet moves with the finger");
});

test("the mini player of the screen in sight counts, however the two hear of the change", () => {
  morph.placeMiniPlayer(library, LIBRARY);
  // The tabs' leaves after the Library's came: it isn't the one that counts any more.
  morph.placeMiniPlayer(tabs, null);
  assert.equal(morph.sheetTravel(-LIBRARY.y, false), -HEIGHT);
  // Coming back lays nothing out again: its place is told again.
  morph.placeMiniPlayer(library, null);
  morph.placeMiniPlayer(tabs, TABS);
  assert.equal(morph.sheetTravel(-TABS.y, false), -HEIGHT);
  // With none in sight the player comes from below the window.
  morph.placeMiniPlayer(tabs, null);
  assert.equal(morph.sheetTravel(-HEIGHT, false), -HEIGHT);
});

test("a link that closes onto another screen moves the pill there instead of jumping", () => {
  assert.deepEqual(state.eased, []);
  state.shown = true;
  morph.placeMiniPlayer(library, LIBRARY);
  assert.deepEqual(state.eased, [LIBRARY.y]);
});

test("the mini player's copies show only while the container moves, and leave nothing behind", () => {
  const title = part("title");
  assert.equal(title(HEIGHT)["opacity"], 0, "closed, the mini player draws its own");
  assert.equal(title(HEIGHT - 8)["opacity"], 1);
  assert.equal(title(0)["opacity"], 0, "open, the player draws its own");
  assert.deepEqual(title(0)["transform"], [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }]);
  assert.equal(morph.miniContentsOpacity(HEIGHT - 8, HEIGHT, false), 0);
  assert.equal(morph.miniContentsOpacity(HEIGHT, HEIGHT, false), 1);
});

test("with animations removed the player is a plain sheet and the mini player keeps its contents", () => {
  state.reduced = true;
  const { top, bottom, content } = container(300);
  assert.deepEqual(top["transform"], [{ translateX: 0 }, { translateY: 300 }, { scale: 1 }]);
  assert.equal(top["borderRadius"], 0);
  assert.deepEqual(bottom["transform"], [{ translateY: 0 }]);
  assert.deepEqual(content["transform"], [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }]);
  assert.equal(part("title")(300)["opacity"], 0);
  assert.equal(morph.miniContentsOpacity(300, HEIGHT, true), 1);
});

test("closed, the whole player waits just below the window; open, nothing moves it", () => {
  const shut = container(HEIGHT);
  assert.deepEqual(shut.top["transform"], [
    { translateX: 0 },
    { translateY: HEIGHT },
    { scale: 1 },
  ]);
  const open = container(0);
  assert.deepEqual(open.top["transform"], [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }]);
  assert.equal(open.top["borderRadius"], 0);
});

test("before any mini player is laid out the player is a plain sheet, drawn whole all the way", () => {
  morph.placeMiniPlayer(tabs, { x: 0, y: 0, width: 0, height: 0 });
  assert.equal(container(300).top["borderRadius"], 0);
  assert.equal(part("title")(300)["opacity"], 0, "no copy of a mini player that isn't there");
  let tree: ReturnType<typeof create> | undefined;
  act(() => {
    tree = create(createElement(morph.ArrivingPart, { when: "foot" }));
  });
  const [, fade] = tree!.root.findByType("view" as never).props["style"] as [unknown, () => Style];
  const arriving = fade();
  assert.equal(arriving["opacity"], 1);
});
