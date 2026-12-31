import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement, type ReactElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import {
  animationCounts,
  countingReanimated,
  iconStubs,
  loadWithStubs,
  nativeStubs,
  resetAnimationCounts,
  resetTimedAnimations,
  stubModule,
  timedAnimations,
} from "../perf/renderHarness.ts";

// What the shared controls move, and what they leave where the finger put it (#3307).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const phone = globalThis as unknown as {
  controlsReduced: boolean;
  scrolls: { x: number; animated: boolean }[];
  __waveTimingDone: () => void;
};
const react = JSON.stringify(import.meta.resolve("react"));

const [
  { SettingsSlider },
  { UnderlinedTabs },
  { useReorderRow, useRowReorder },
  { ArrangementEditor },
  { TextButton },
  { IconButton },
  { Mosaic },
  { Artwork },
] = await loadWithStubs<
  [
    typeof import("./SettingsSlider.tsx"),
    typeof import("./UnderlinedTabs.tsx"),
    typeof import("./RowReorder.tsx"),
    typeof import("./ArrangementEditor.tsx"),
    typeof import("./TextButton.tsx"),
    typeof import("./IconButton.tsx"),
    typeof import("../catalog/Mosaic.tsx"),
    typeof import("../catalog/Artwork.tsx"),
  ]
>(
  [
    "./SettingsSlider.tsx",
    "./UnderlinedTabs.tsx",
    "./RowReorder.tsx",
    "./ArrangementEditor.tsx",
    "./TextButton.tsx",
    "./IconButton.tsx",
    "../catalog/Mosaic.tsx",
    "../catalog/Artwork.tsx",
  ].map((path) => import.meta.resolve(path)) as never,
  {
    ...nativeStubs("android"),
    ...iconStubs({ IconMinus: "minus", IconPlus: "plus", IconMusic: "music" }),
    "react-native": stubModule(`
      export * from ${JSON.stringify(nativeStubs("android")["react-native"])};
      export const ScrollView = "scroll";
    `),
    "react-native-reanimated": stubModule(`
      export * from "${countingReanimated}";
      export { default } from "${countingReanimated}";
      export const useAnimatedReaction = () => {};
      export const useReducedMotion = () => globalThis.controlsReduced;
    `),
    "react-native-gesture-handler": stubModule(`
      export const usePanGesture = config => config;
      export const useTapGesture = config => config;
      export const useExclusiveGestures = (...all) => all;
      export const GestureDetector = "detector";
    `),
    "react-native-worklets": stubModule(
      "export const scheduleOnRN = (fn, ...args) => fn(...args), scheduleOnUI = scheduleOnRN;",
    ),
    "expo-image": stubModule('export const Image = "picture";'),
    "@/lib/interactionCounts": stubModule("export const countInteraction = () => {};"),
    "@/motion/HeldScrollLock": stubModule(`
      import { createElement, useImperativeHandle } from ${react};
      export const HeldScrollView = ({ ref, ...props }) => {
        useImperativeHandle(ref, () => ({ scrollTo: to => globalThis.scrolls.push(to) }));
        return createElement("strip", props);
      };
    `),
    "@/motion/Press": stubModule('export const Press = "press";'),
    "@/share/imageCapture": stubModule(`
      export const useInCapture = () => false;
      export const useCapturedImage = () => undefined;
    `),
    "@/settings/ytMusic": stubModule("export const useYtMusicEnabled = () => true;"),
    "@/theme/useThemeColor": stubModule("export const useThemeColor = names => names;"),
    "./songArtwork": stubModule(`
      export const useShownCover = uri => ({ uri, address: uri, stored: undefined });
      export const useSongArtwork = uri => uri;
    `),
    "./composedMosaics": stubModule(`
      export const composedMosaic = () => undefined, composeMosaic = async () => {}, keepMosaic = () => {};
    `),
  },
);

let tree: ReactTestRenderer | undefined;
const draw = (element: ReactElement) =>
  act(() => {
    if (tree === undefined) tree = create(element);
    else tree.update(element);
  });
const all = (type: string): ReactTestInstance[] =>
  tree!.root.findAll((node) => (node.type as unknown) === type);
const flat = (style: unknown): Record<string, unknown> =>
  Object.assign({}, ...[style].flat(Infinity as 1).filter(Boolean));

beforeEach(() => {
  phone.controlsReduced = false;
  phone.scrolls = [];
  if (tree !== undefined) act(() => tree!.unmount());
  tree = undefined;
  resetTimedAnimations();
  resetAnimationCounts();
});

test("a slider slides to a tapped or reset step, and stays under a dragging finger", () => {
  let value = 0;
  const slider = () =>
    createElement(SettingsSlider, {
      title: "Bounce",
      value,
      range: { min: 0, max: 100, step: 10 },
      format: String,
      onChange: (next: number) => {
        value = next;
      },
    } as unknown as Parameters<typeof SettingsSlider>[0]);
  draw(slider());
  assert.equal(timedAnimations(), 0);
  value = 50;
  draw(slider());
  const slid = timedAnimations();
  assert.ok(slid > 0);
  const track = tree!.root.find((node) => node.props.onLayout !== undefined);
  act(() => track.props.onLayout({ nativeEvent: { layout: { width: 200 } } }));
  const gestures = [all("detector")[0]!.props.gesture].flat(2) as {
    onUpdate?: (event: { x: number }) => void;
  }[];
  act(() => gestures.find((gesture) => gesture.onUpdate)!.onUpdate!({ x: 190 }));
  assert.notEqual(value, 50);
  draw(slider());
  assert.equal(timedAnimations(), slid);
  phone.controlsReduced = true;
  value = 0;
  draw(slider());
  assert.equal(timedAnimations(), slid);
});

test("a tab strip opens at its tab and glides to one chosen later", () => {
  const tabs = (selected: string) =>
    createElement(UnderlinedTabs, {
      segments: ["a", "b", "c"].map((id) => ({ id, label: id })),
      selected,
      onSelect: () => {},
    } as unknown as Parameters<typeof UnderlinedTabs>[0]);
  draw(tabs("a"));
  const strip = all("strip")[0]!;
  act(() => {
    strip.props.onLayout({ nativeEvent: { layout: { width: 100 } } });
    strip.props.onContentSizeChange(400);
    for (const [index, press] of all("press").entries()) {
      press.props.onLayout({ nativeEvent: { layout: { x: index * 130, width: 120 } } });
      press
        .findAll((node) => node !== press && node.props.onLayout !== undefined)[0]
        ?.props.onLayout({ nativeEvent: { layout: { x: 0, width: 120 } } });
    }
  });
  assert.ok(phone.scrolls.every(({ animated }) => !animated));
  phone.scrolls = [];
  draw(tabs("c"));
  assert.equal(phone.scrolls.at(-1)?.animated, true);
  phone.controlsReduced = true;
  draw(tabs("a"));
  assert.equal(phone.scrolls.at(-1)?.animated, false);
});

test("a dropped row settles before its new order renders, and none lifts meanwhile", () => {
  const moves: number[][] = [];
  const handles: Record<string, (event?: unknown) => void>[] = [];
  const rows: { held: number; from: number }[] = [];
  function List() {
    const reorder = useRowReorder({
      ids: ["a", "b", "c"],
      rowHeight: 50,
      move: (from, to) => moves.push([from, to]),
    });
    for (const index of [0, 1, 2]) {
      // oxlint-disable-next-line react-hooks/rules-of-hooks -- A fixed list of rows.
      handles[index] = useReorderRow({ id: String(index), index, reorder }).handle as never;
    }
    rows.push({ held: reorder.held.get(), from: reorder.from.get() });
    return null;
  }
  draw(createElement(List));
  act(() => handles[0]!.onActivate!());
  act(() => handles[0]!.onUpdate!({ translationY: 80 }));
  act(() => handles[0]!.onDeactivate!({ canceled: false }));
  assert.equal(timedAnimations(), 1, "it travels to its place");
  assert.deepEqual(moves, []);
  act(() => handles[2]!.onActivate!());
  act(() => phone.__waveTimingDone());
  assert.deepEqual(moves, [[0, 2]]);

  act(() => handles[1]!.onActivate!());
  act(() => handles[1]!.onUpdate!({ translationY: 80 }));
  act(() => handles[1]!.onDeactivate!({ canceled: true }));
  act(() => phone.__waveTimingDone());
  assert.deepEqual(moves, [[0, 2]], "a cancelled drag goes back");
});

test("an editor's rows make room for one added, but the drag alone places a dragged one", () => {
  const editor = (shown: string[], hidden: string[]) =>
    createElement(ArrangementEditor, {
      shown,
      hidden,
      title: (id: string) => id,
      place: { from: "from Home", to: "to Home" },
      hiddenHeading: "Not on Home",
      edit: () => {},
    } as unknown as Parameters<typeof ArrangementEditor>[0]);
  const rows = () =>
    tree!.root.findAll(
      (node) => (node.type as unknown) === "view" && node.props.entering !== undefined,
    );
  draw(editor(["a", "b"], ["c"]));
  assert.ok(rows().length >= 3);
  assert.ok(rows().every((row) => row.props.layout !== undefined));
  const handle = all("detector")[0]!.props.gesture;
  act(() => handle.onActivate());
  const dragged = rows().filter((row) => row.props.onLayout !== undefined);
  assert.equal(dragged.length, 2);
  assert.ok(dragged.every((row) => row.props.layout === undefined));
  phone.controlsReduced = true;
  draw(editor(["a", "b", "c"], []));
  assert.equal(rows().length, 0);
});

/** The views on their way in or out. */
const fading = () =>
  tree!.root.findAll(
    (node) => (node.type as unknown) === "view" && node.props.entering !== undefined,
  );

test("a button at rest holds no animation, and a new label or icon fades", () => {
  const button = (label: string) => createElement(TextButton, { label, onPress: () => {} });
  const icon = (glyph: string) =>
    createElement(IconButton, { icon: glyph, label: glyph, onPress: () => {} } as never);
  draw(button("Pause"));
  draw(button("Resume"));
  assert.equal(fading().length, 2);
  act(() => tree!.unmount());
  tree = undefined;
  resetAnimationCounts();
  draw(createElement("view", null, button("Pause"), icon("play")));
  assert.deepEqual(animationCounts(), { sharedValues: 0, animatedStyles: 0 });
  draw(createElement("view", null, button("Pause"), icon("pause")));
  assert.equal(fading().length, 2, "the glyph's two");
});

const covers = (name: string) =>
  [1, 2, 3, 4].map(
    (at) => `/data/user/0/dev.leoperez.wave/files/artwork/${`${name}${at}`.repeat(20)}.jpg`,
  );
const mosaic = (owner: string, name: string) =>
  createElement(Mosaic, { owner, paths: covers(name), size: 48 });

test("a playlist's new mosaic fades in over the last; another playlist's takes its place", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  draw(mosaic("Road", "a"));
  assert.equal(all("picture").at(-1)!.props.transition, undefined, "the first one is just there");
  const first = all("picture").at(-1)!.props.source.uri;
  act(() => all("picture").at(-1)!.props.onLoad());
  draw(mosaic("Road", "b"));
  const pictures = all("picture");
  assert.equal(pictures.length, 2);
  assert.equal(pictures[0]!.props.source.uri, first, "the last mosaic holds under it");
  assert.equal(pictures[1]!.props.transition.duration, 300);
  act(() => pictures[1]!.props.onLoad());
  assert.equal(all("picture").length, 2);
  act(() => t.mock.timers.tick(300));
  assert.equal(all("picture").length, 1);
  draw(mosaic("Gym", "c"));
  assert.equal(all("picture").at(-1)!.props.transition, undefined);
  assert.ok(!all("picture").some((picture) => picture.props.source.uri === first));
});

test("a downloaded cover fades in, a kept file is there at once", () => {
  const cover = (uri: string | undefined, title = "Song") =>
    createElement(Artwork, {
      identity: { title, artist: "Artist" },
      uri,
      size: 48,
    } as unknown as Parameters<typeof Artwork>[0]);
  draw(cover("https://covers.example/a.jpg"));
  assert.equal(all("picture")[0]!.props.transition.skipOnCacheHit, "all");
  draw(cover("file:///covers/a.jpg", "Another"));
  assert.equal(all("picture")[0]!.props.transition, undefined);
  draw(cover(undefined, "Late"));
  assert.equal(all("picture").length, 0);
  draw(cover("file:///covers/late.jpg", "Late"));
  assert.equal(all("picture")[0]!.props.transition.duration, 180, "one found later fades in");
  assert.equal(flat(all("picture")[0]!.props.style).backgroundColor, undefined);
});
