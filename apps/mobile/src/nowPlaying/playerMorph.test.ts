import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement, Fragment } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import { easedTo, onUi, threadedReanimated } from "../perf/uiThreadStub.ts";
import { windowRelativePillTop } from "./playerMorphGeometry.ts";

// The mini player's and the player's parts as Reanimated keeps them: a property a style stops
// returning would stay as it was (#3265), so each style is read frame by frame over the last one.

type Style = Record<string, unknown>;
const HEIGHT = 800;
const state = { offset: HEIGHT, reduced: false, shown: false };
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
    "react-native-reanimated": threadedReanimated,
    "@/motion/motionDuration": stubModule(`
      export const useReducedMotion = () => ${t}.state.reduced;
      export const motionDuration = (ms) => ms, timingConfig = (duration) => ({ duration });
    `),
    "@/theme/useThemeColor": stubModule("export const useThemeColor = () => 'white';"),
    "@/playback/miniPlayerShape": stubModule(
      `export const ART_RADIUS = 20, MINI_BUTTON = 48, MINI_PLAY = 24;`,
    ),
    "./sheet": stubModule(`
      export const nowPlayingTravel = () => ${t}.HEIGHT;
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
const travel = (dy: number, still: boolean): number => onUi(() => morph.sheetTravel(dy, still));
const part = (name: Parameters<typeof morph.useMiniPartStyle>[0]) => {
  const read = morph.useMiniPartStyle(name) as unknown as () => Style;
  let drawn: Style = {};
  return (offset: number): Style => {
    state.offset = offset;
    drawn = { ...drawn, ...onUi(read) };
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
    drawn = { top: onUi(top), bottom: onUi(bottom), content: onUi(content) };
    return null;
  }
  act(() => void create(createElement(Container)));
  assert.ok(drawn);
  return drawn;
};

beforeEach(() => {
  Object.assign(state, { offset: HEIGHT, reduced: false, shown: false });
  easedTo().length = 0;
  morph.placeMiniPlayer(tabs, TABS);
  morph.measureMiniPart("credits", ref(64, 6, 180, 44), ref(0, 0, 0, 0));
});

test("a finger's travel carries the container's top edge with it, on either mini player", () => {
  assert.equal(travel(-TABS.y, false), -HEIGHT);
  morph.placeMiniPlayer(library, LIBRARY);
  assert.equal(travel(-LIBRARY.y, false), -HEIGHT);
  assert.equal(travel(-100, true), -100, "a plain sheet moves with the finger");
});

test("the opening starts at the mini player's window position through intermediate frames", () => {
  const windowTop = windowRelativePillTop(HEIGHT, 72, 56);
  morph.placeMiniPlayer(tabs, { ...TABS, y: windowTop });
  state.offset = HEIGHT / 2;
  const frame = container(HEIGHT / 2);
  const transform = frame.top["transform"] as {
    translateX?: number;
    translateY?: number;
    scale?: number;
  }[];
  assert.ok(Math.abs(transform[0]!.translateX!) < 0.001);
  assert.equal(transform[1]!.translateY, 312);
  assert.equal(transform[2]!.scale, 0.94);
});

test("the mini player of the screen in sight counts, however the two hear of the change", () => {
  morph.placeMiniPlayer(library, LIBRARY);
  // The tabs' leaves after the Library's came: it isn't the one that counts any more.
  morph.placeMiniPlayer(tabs, null);
  assert.equal(travel(-LIBRARY.y, false), -HEIGHT);
  // Coming back lays nothing out again: its place is told again.
  morph.placeMiniPlayer(library, null);
  morph.placeMiniPlayer(tabs, TABS);
  assert.equal(travel(-TABS.y, false), -HEIGHT);
  // With none in sight the player comes from below the window.
  morph.placeMiniPlayer(tabs, null);
  assert.equal(travel(-HEIGHT, false), -HEIGHT);
});

test("a link that closes onto another screen moves the pill there instead of jumping", () => {
  assert.deepEqual(easedTo(), []);
  state.shown = true;
  morph.placeMiniPlayer(library, LIBRARY);
  assert.deepEqual(easedTo(), [LIBRARY.y]);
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
  const arriving = onUi(fade);
  assert.equal(arriving["opacity"], 1);
});

test("a pill that moves and comes back before the UI thread hears of it is where it last was", () => {
  onUi(() => {});
  morph.placeMiniPlayer(tabs, { ...TABS, height: 80 });
  morph.placeMiniPlayer(tabs, TABS);
  assert.equal(
    container(HEIGHT - 1).top["borderRadius"],
    container(HEIGHT - 1).bottom["borderRadius"],
  );
  const radius = Number(container(HEIGHT - 1).top["borderRadius"]);
  assert.ok(Math.abs(radius * (TABS.width / 400) - TABS.height / 2) < 1, `${radius}`);
});

test("every part travels from the first open, laid out in one pass (#3282)", async () => {
  morph.measureMiniPart("art", ref(8, 6, 44, 44), ref(0, 0, 0, 0));
  morph.measureMiniPart("transport", ref(256, 4, 96, 48), ref(0, 0, 0, 0));
  const parts = ["cover", "title", "artist", "play", "next", "previous", "left", "right"] as const;
  const places = parts.map((name, at) => ref(20 + at * 30, 100 + at * 60, 48, 48));
  morph.playerContent({} as never);
  let made = 0;
  let tree: ReturnType<typeof create> | undefined;
  act(() => {
    tree = create(
      createElement(
        Fragment,
        null,
        parts.map((name) => createElement(morph.MorphingPart, { key: name, part: name })),
      ),
      { createNodeMock: () => places[made++]!.current },
    );
  });
  const views = tree!.root.findAllByType("view" as never);
  for (const view of views) (view.props["onLayout"] as (event: object) => void)({});
  await Promise.resolve();
  state.offset = HEIGHT / 2;
  const still = views.flatMap((view, at) => {
    const [, moving] = view.props["style"] as [unknown, () => Style];
    const [x, y] = onUi(moving)["transform"] as [Style, Style];
    return x["translateX"] === 0 && y["translateY"] === 0 ? [parts[at]] : [];
  });
  assert.deepEqual(still, [], "these have no target");
});
