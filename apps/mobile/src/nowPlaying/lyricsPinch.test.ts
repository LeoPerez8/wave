import assert from "node:assert/strict";
import { test } from "node:test";
import { type ComponentProps, type ComponentType, createElement, useEffect } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// The lyrics' size follows the kept size (another phone's included), except while a
// pinch is held (docs/spec.md, "Lyrics size"): the fingers own it until they leave.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));

interface Pinch {
  onUpdate: (event: { scale: number; focalY: number }) => void;
  onFinalize: () => void;
}
interface Measured {
  pageY: number;
  height: number;
}
interface Scope {
  pinch: Pinch | null;
  native: Record<string, unknown> | null;
  setKept: ((scale: number) => void) | null;
  /** What `measure` gives for each animated ref, by the ref's name. */
  measured: Record<string, Measured | null>;
  offset: number;
  scrolls: number[];
  /** What the size pill was handed to show. */
  pill: { get: () => { percent: number; holding: boolean; from: number } | null } | null;
  /** The picture over the lyrics: whether Android gives one, and what it was told. */
  pictures: boolean;
  picture: string[];
}
const SCOPE_KEY = "__waveLyricsPinch";
const scope = (): Scope => {
  const global = globalThis as unknown as Record<string, Scope | undefined>;
  return (global[SCOPE_KEY] ??= {
    pinch: null,
    native: null,
    setKept: null,
    measured: {},
    offset: 0,
    scrolls: [],
    pill: null,
    pictures: true,
    picture: [],
  });
};
scope();
const shared = `globalThis.${SCOPE_KEY}`;

const [{ PinchableLyrics, useLyricsScaleStyles, useLyricsScaleValue }] = await loadWithStubs<
  [typeof import("./LyricsPinch.tsx")]
>([import.meta.resolve("./LyricsPinch.tsx")], {
  ...nativeStubs(),
  "@/motion/motionDuration": stubModule(
    "export const layoutDuration = ms => ms, timingConfig = duration => ({ duration });",
  ),
  "@/motion/listPicture": stubModule(`
    const { picture } = ${shared};
    export const listPicture = () => ({
      cover: async () => { picture.push("cover"); return ${shared}.pictures; },
      fade: async () => { picture.push("fade"); },
      drop: () => { picture.push("drop"); },
    });
  `),
  "@/native/drawnTextSizes": stubModule("export const useDrawnTextSizes=()=>[0,2]"),
  "react-native-reanimated": stubModule(`
    import { useState, createElement } from ${react};
    export const makeMutable = initial => {
      let value = initial;
      return {
        get: () => value,
        set: next => {
          value = next?.to ?? next;
          next?.done?.(true);
        },
      };
    };
    export const useSharedValue = initial => useState(() => makeMutable(initial))[0];
    export const useAnimatedProps = read => read();
    // Read as it's drawn, so a test sees where the lines are now.
    export const useAnimatedStyle = read => Object.assign(read, read());
    export const withTiming = (to, _config, done) => ({ to, done });
    export const useScrollOffset = () => ({ get: () => ${shared}.offset, set: () => {} });
    export const scrollTo = (_ref, _x, y) => { ${shared}.scrolls.push(y); ${shared}.offset = y; };
    let refs = 0;
    export const useAnimatedRef = () => useState(() => ({ name: refs++ % 2 ? "body" : "laid" }))[0];
    export const measure = ref => ${shared}.measured[ref.name] ?? null;
    const ScrollView = props => createElement("scroll", props);
    const View = props => createElement("animated-view", props);
    export default { ScrollView, View };
  `),
  "react-native-worklets": stubModule(`
    export const scheduleOnRN = (fn, ...args) => fn(...args);
    export const scheduleOnUI = (fn, ...args) => fn(...args);
  `),
  "react-native-gesture-handler": stubModule(`
    import { createElement } from ${react};
    export const usePinchGesture = config => { ${shared}.pinch = config; return config; };
    export const useNativeGesture = config => { ${shared}.native = config; return config; };
    export const GestureDetector = ({ gesture, children }) => createElement("detector", { gesture }, children);
  `),
  "@/catalog/grid": stubModule(`export const CELL = 8;`),
  "@/chrome/chrome": stubModule(`export const BACKDROP = { lyrics: "wave-backdrop-lyrics" };`),
  "./LyricsSizePill": stubModule(`
    export const LyricsSizePill = ({ state }) => { ${shared}.pill = state; return null; };
  `),
  "@/settings/lyricsScale": stubModule(`
    import { useSyncExternalStore } from ${react};
    let kept = 1;
    const listeners = new Set();
    const set = next => { kept = next; for (const listener of listeners) listener(); };
    ${shared}.setKept = set;
    export const setLyricsScale = set;
    export const keptLyricsScale = () => kept;
    export const useLyricsScale = () =>
      useSyncExternalStore(listener => { listeners.add(listener); return () => listeners.delete(listener); }, () => kept);
  `),
});

// The UI thread's frames, run by hand.
let frames: ((timestamp: number) => void)[] = [];
Object.assign(globalThis, {
  requestAnimationFrame: (callback: (timestamp: number) => void) => frames.push(callback),
});
const runFrames = (count: number): number => {
  let ran = 0;
  for (; ran < count && frames.length > 0; ran++) {
    const due = frames;
    frames = [];
    for (const callback of due) callback(ran * 16);
  }
  return ran;
};

type PinchProps = Omit<ComponentProps<typeof PinchableLyrics>, "children">;

const render = async (extra: Partial<PinchProps> = {}) => {
  const seen: { scale: { get: () => number } | null } = { scale: null };
  const onScale = (scale: { get: () => number }) => {
    seen.scale = scale;
  };
  function Lyrics({ onScale }: { onScale: (scale: { get: () => number }) => void }) {
    const scale = useLyricsScaleValue();
    useEffect(() => onScale(scale), [onScale, scale]);
    const props: PinchProps = {
      scale,
      scroll: {} as never,
      sungTop: null,
      linesTop: { get: () => 0 } as never,
      ...extra,
    };
    // The test renders no lines, so the pinch area gets no children.
    return createElement(PinchableLyrics as ComponentType<typeof props>, props);
  }
  let renderer: ReturnType<typeof create> | undefined;
  await act(() => {
    renderer = create(createElement(Lyrics, { onScale }));
  });
  return { renderer: renderer!, scale: () => seen.scale!.get() };
};

test("another phone's size shows when no pinch is held", async () => {
  await act(() => scope().setKept!(1));
  const { renderer, scale } = await render();
  try {
    await act(() => scope().setKept!(1.5));
    assert.equal(scale(), 1.5);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("a size arriving mid-pinch doesn't move the lyrics; the pinch's size is kept when the fingers leave", async () => {
  await act(() => scope().setKept!(1));
  const { renderer, scale } = await render();
  try {
    const pinch = scope().pinch!;
    pinch.onUpdate({ scale: 1, focalY: 10 });
    pinch.onUpdate({ scale: 1.4, focalY: 10 });

    await act(() => scope().setKept!(0.8));
    assert.equal(scale(), 1, "mid-pinch, the arriving size is skipped");

    await act(() => pinch.onFinalize());
    assert.equal(scale(), 1.4, "the pinch's size is the one kept");
  } finally {
    await act(() => renderer.unmount());
  }
});

test("lyrics that go away mid-pinch leave the next ones to follow the kept size", async () => {
  await act(() => scope().setKept!(1));
  const first = await render();
  scope().pinch!.onUpdate({ scale: 1, focalY: 10 });
  await act(() => first.renderer.unmount());
  const { renderer, scale } = await render();
  try {
    await act(() => scope().setKept!(1.5));
    assert.equal(scale(), 1.5);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("lyrics that swap mid-pinch take the size that came while it was held", async () => {
  await act(() => scope().setKept!(1));
  const { renderer, scale } = await render();
  try {
    scope().pinch!.onUpdate({ scale: 1, focalY: 10 });
    await act(() => scope().setKept!(0.8));
    assert.equal(scale(), 1);
    await act(() => renderer.update(createElement("nothing")));
    assert.equal(scale(), 0.8);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("the size pill shows the pinch's percentage to the nearest 5% while the fingers are down", async () => {
  await act(() => scope().setKept!(1));
  const { renderer } = await render();
  try {
    const pinch = scope().pinch!;
    const pill = () => scope().pill!.get();
    assert.equal(pill(), null, "no pill before a pinch");

    pinch.onUpdate({ scale: 1, focalY: 10 });
    assert.deepEqual(pill(), { percent: 100, holding: true, from: 100 });
    pinch.onUpdate({ scale: 1.23, focalY: 10 });
    assert.deepEqual(pill(), { percent: 125, holding: true, from: 100 });

    await act(() => pinch.onFinalize());
    assert.deepEqual(pill(), { percent: 125, holding: false, from: 100 }, "the fingers left");
  } finally {
    await act(() => renderer.unmount());
  }
});

test("a size arriving from another phone shows no pill", async () => {
  await act(() => scope().setKept!(1));
  const { renderer } = await render();
  try {
    await act(() => scope().setKept!(1.5));
    assert.equal(scope().pill!.get(), null);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("the scroll view's native gesture yields to the pinch, whatever way the fingers move", async () => {
  const { renderer } = await render();
  try {
    // A drag of the lyrics is RNGH's native gesture, not a lock the scroll view takes
    // past the touch slop: that lock cancelled a pinch whose fingers moved up or down.
    const native = scope().native!;
    assert.ok(native, "the scroll view has a native gesture");
    assert.equal(native.disallowInterruption, true, "a tap doesn't stop a scroll");
    assert.equal(native.yieldsToContinuousGestures, true, "a pinch takes the touch from a scroll");
    const detector = renderer.root.find(
      (node) => node.type === ("detector" as never) && node.props.gesture === native,
    );
    assert.equal(
      detector.findAllByType("scroll" as never).length,
      1,
      "the scroll view sits in the native gesture's detector",
    );
  } finally {
    await act(() => renderer.unmount());
  }
});

for (const pictured of [true, false])
  test(`the lyrics scale as one while pinched, and wrap at the new size ${pictured ? "under a picture of the old one" : "out of sight without a picture"} as they're let go`, async () => {
    await act(() => scope().setKept!(1));
    frames = [];
    const state = scope();
    state.offset = 300;
    state.scrolls = [];
    state.pictures = pictured;
    state.picture.length = 0;
    // The sung line sits 600 px into the lyrics, the lines start at 100, all laid out at 1.
    state.measured = { laid: { pageY: -250, height: 1000 }, sung: { pageY: 350, height: 1 } };
    const ended: boolean[] = [];
    const { renderer, scale } = await render({
      sungTop: { get: () => 600 } as never,
      linesTop: { get: () => 100 } as never,
      sungLine: { name: "sung" } as never,
      onPinchEnd: (sung) => ended.push(sung),
    });
    const lines = () => {
      const styles = renderer.root
        .findAllByType("animated-view" as never)
        .map((view) => Object.assign({}, ...[view.props.style].flat().map(read)));
      return styles.find((style) => style.opacity !== undefined);
    };
    const read = (style: unknown) => (typeof style === "function" ? style() : style);
    try {
      const area = renderer.root.find((node) => typeof node.props.onLayout === "function");
      area.props.onLayout({ nativeEvent: { layout: { height: 1000 } } });

      state.pinch!.onUpdate({ scale: 2, focalY: 500 });
      state.pinch!.onUpdate({ scale: 3, focalY: 500 });
      assert.deepEqual(
        lines().transform,
        [{ translateY: -300 }, { scale: 1.5 }],
        "around the sung line, from where the fingers were when it began",
      );
      assert.equal(scale(), 1, "nothing is laid out");
      assert.deepEqual(state.scrolls, [], "and nothing scrolls");

      state.pinch!.onFinalize();
      assert.equal(lines().transform[1].scale, 1.5, "they stay as they are until it's there");
      await act(async () => {});
      assert.equal(lines().opacity, pictured ? 1 : 0);
      assert.deepEqual(state.picture, ["cover"]);
      assert.equal(scale(), 1.5);
      assert.deepEqual(lines().transform, [{ translateY: 0 }, { scale: 1 }]);
      state.pinch!.onUpdate({ scale: 3, focalY: 500 });
      assert.equal(lines().transform[1].scale, 1, "a pinch waits for the lines");
      runFrames(2);
      assert.deepEqual(state.scrolls, [], "they aren't laid out yet");

      // Laid out at 1.5, rewrapped lines above it pushed it 400 px down, not 250.
      state.measured.laid = { pageY: -250, height: 1500 };
      state.measured.sung = { pageY: 750, height: 1 };
      assert.ok(runFrames(100) < 100);
      assert.equal(state.scrolls.at(-1), 700, "the line is back where it was on screen");
      assert.equal(lines().opacity, 1);
      assert.deepEqual(state.picture, ["cover", "fade"], "it fades once they are in place");
      assert.deepEqual(ended, [true]);
    } finally {
      state.pictures = true;
      await act(() => renderer.unmount());
    }
  });

test("lyrics that go away while their picture is taken leave none behind", async () => {
  await act(() => scope().setKept!(1));
  const { renderer, scale } = await render();
  const state = scope();
  state.pinch!.onUpdate({ scale: 1, focalY: 10 });
  state.pinch!.onUpdate({ scale: 1.4, focalY: 10 });
  state.picture.length = 0;
  state.pinch!.onFinalize();
  await act(() => renderer.unmount());
  await act(async () => {});
  assert.deepEqual(state.picture, ["cover", "drop"]);
  assert.equal(scale(), 1);
});

test("without a sung line the words between the fingers come back under them", async () => {
  await act(() => scope().setKept!(1));
  frames = [];
  const state = scope();
  state.offset = 300;
  state.scrolls = [];
  state.measured = { laid: { pageY: 0, height: 1000 }, body: { pageY: 0, height: 2100 } };
  const { renderer } = await render({ linesTop: { get: () => 100 } as never });
  try {
    state.pinch!.onUpdate({ scale: 1, focalY: 200 });
    state.pinch!.onUpdate({ scale: 1.5, focalY: 200 });
    await act(() => state.pinch!.onFinalize());
    // Lines that wrap more made the lyrics twice as tall at 1.5: 400 px of them are 800 now.
    state.measured = { laid: { pageY: 0, height: 1500 }, body: { pageY: 0, height: 4100 } };
    runFrames(10);
    assert.equal(state.scrolls.at(-1), 700);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("lyrics that never report their new layout come back all the same", async () => {
  await act(() => scope().setKept!(1));
  frames = [];
  const state = scope();
  state.measured = { laid: { pageY: 0, height: 1000 } };
  const ended: boolean[] = [];
  const { renderer } = await render({ onPinchEnd: (sung) => ended.push(sung) });
  try {
    state.pinch!.onUpdate({ scale: 1, focalY: 10 });
    state.pinch!.onUpdate({ scale: 1.4, focalY: 10 });
    await act(() => state.pinch!.onFinalize());
    assert.ok(runFrames(100) < 60);
    assert.deepEqual(ended, [false]);
  } finally {
    await act(() => renderer.unmount());
  }
});

test("the translation placeholder reserves a full body line at large type and the pinched size", () => {
  function Placeholder() {
    const styles = useLyricsScaleStyles({ get: () => 1.5 } as ReturnType<
      typeof useLyricsScaleValue
    >);
    return createElement("placeholder", { style: styles.placeholder });
  }
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(createElement(Placeholder));
  });
  try {
    assert.equal(tree.root.findByType("placeholder" as never).props.style?.height, 66);
  } finally {
    act(() => tree.unmount());
  }
});
