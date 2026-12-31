import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, Profiler } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { dateSpineEntries, spineEntries, spineName, sortKey, type IndexEntry } from "@wave/core";

import {
  animationCounts,
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  resetAnimationCounts,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

interface Pan {
  readonly onBegin: (event: { y: number }) => void;
  readonly onUpdate: (event: { y: number }) => void;
  readonly onFinalize: () => void;
}
/** The phone's two threads: what each has yet to run, and the timings still running. */
interface Phone {
  pan: Pan;
  readonly ui: (() => void)[];
  readonly js: (() => void)[];
  onUI: boolean;
  readonly running: Set<() => void>;
  removesAnimations: boolean;
}
const phone: Phone = {
  pan: undefined as unknown as Pan,
  ui: [],
  js: [],
  onUI: false,
  running: new Set(),
  removesAnimations: false,
};
Object.assign(globalThis, { __spinePhone: phone });

const native = nativeStubs();
const [{ AlphabetSpine }] = await loadWithStubs<[typeof import("./AlphabetSpine.tsx")]>(
  [import.meta.resolve("./AlphabetSpine.tsx")],
  {
    ...native,
    "react-native": stubModule(`
      export * from ${JSON.stringify(native["react-native"])};
      export const AccessibilityInfo = { announceForAccessibility: () => {} };
      export const PixelRatio = { roundToNearestPixel: (size) => size };
    `),
    // As Reanimated sets a value: a new one cancels the timing under way, and a timing already at
    // its target calls back at once. A set from JavaScript waits for the UI thread.
    "react-native-reanimated": stubModule(`
      import { useState } from ${JSON.stringify(import.meta.resolve("react"))};
      export * from ${JSON.stringify(countingReanimated)};
      export { default } from ${JSON.stringify(countingReanimated)};
      const phone = globalThis.__spinePhone;
      export const withTiming = (to, config, done) => ({ timing: true, to, done, ms: config.duration });
      const mutable = (value) => {
        let running;
        const write = (next) => {
          const before = running;
          running = undefined;
          if (before) {
            phone.running.delete(before.finish);
            before.done?.(false);
          }
          if (!next?.timing) return void (value = next);
          if (value === next.to || next.ms === 0 || phone.removesAnimations) {
            value = next.to;
            return void next.done?.(true);
          }
          const finish = () => {
            phone.running.delete(finish);
            running = undefined;
            value = next.to;
            next.done?.(true);
          };
          value = (value + next.to) / 2;
          running = { finish, done: next.done };
          phone.running.add(finish);
        };
        const set = (next) => (phone.onUI ? write(next) : phone.ui.push(() => write(next)));
        return { get: () => value, set };
      };
      export const useSharedValue = (initial) => useState(() => mutable(initial))[0];
    `),
    "react-native-gesture-handler": stubModule(`
      export const usePanGesture = (config) => (globalThis.__spinePhone.pan = config);
      export const GestureDetector = ({ children }) => children;
    `),
    "react-native-worklets": stubModule(
      `const { ui, js } = globalThis.__spinePhone;
      export const scheduleOnRN = (run, ...args) => js.push(() => run(...args));
      export const scheduleOnUI = (run, ...args) => ui.push(() => run(...args));`,
    ),
    "@/chrome/chrome": stubModule(`export const useChromeInset = () => 0;`),
    "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => "#000000";`),
    "@/components/Text": stubModule(`export const Text = "word";`),
  },
);

const letters = spineEntries(
  [..."ABCDEFGHIJKLMNOPQRSTUVWX"].map((letter) => sortKey(`${letter}x`)),
);
const months = dateSpineEntries(
  Array.from({ length: 30 }, (_, at) => new Date(2026, Math.floor(at / 10), 5).getTime()),
);

const open = async (entries: readonly IndexEntry[]) => {
  const jumps: string[] = [];
  let renders = 0;
  const spine = (now: readonly IndexEntry[]) =>
    createElement(
      Profiler,
      { id: "spine", onRender: () => void renders++ },
      createElement(AlphabetSpine, {
        entries: now,
        onJump: (entry) => jumps.push(entry.letter),
        topRow: () => 0,
      }),
    );
  let view!: ReactTestRenderer;
  await act(() => {
    view = create(spine(entries));
  });
  const frame = view.root.findAll((node) => typeof node.props.onLayout === "function")[0]!;
  await act(() => frame.props.onLayout({ nativeEvent: { layout: { height: 700 } } }));
  const texts = () =>
    view.root
      .findAll((node) => (node.type as unknown) === "word")
      .map((node) => ({ node, text: node.props.children as string }));
  /** The bubble's one text, every place on a line of its own. */
  const reel = () => texts().find(({ text }) => text.includes("\n"));
  /** What the views round the bubble's text are given, from the text out. */
  const around = () => {
    const styles: Record<string, unknown>[] = [];
    for (let node = reel()?.node.parent; node; node = node.parent)
      if ((node.type as unknown) === "view" && node.props.style)
        styles.push(...[node.props.style].flat(9));
    return styles;
  };
  const moved = (style: Record<string, unknown> | undefined) =>
    (style?.transform as { translateY: number }[] | undefined)?.[0]?.translateY;
  return {
    jumps,
    renders: () => renders,
    /** The words on the spine itself. */
    words: () => texts().flatMap(({ text }) => (text.includes("\n") ? [] : [text])),
    /** The word the bubble's window is on; none where the text's own box ends before it (Android). */
    shown: () => {
      const turned = around().find((style) => style.transform !== undefined);
      const at = -moved(turned)! / 80;
      const styles = [reel()?.node.props.style].flat(9) as ({ height?: number } | undefined)[];
      const box = styles.find((style) => style?.height !== undefined)?.height ?? 80;
      return (at + 1) * 80 <= box ? reel()?.text.split("\n")[at] : undefined;
    },
    /** How far down the bubble is. */
    top: () => moved(around().find((style) => typeof style.opacity === "number")),
    show: (now: readonly IndexEntry[]) => act(() => view.update(spine(now))),
    bubbled: () => reel() !== undefined,
    /** How far in the bubble is; null while it isn't mounted. */
    opened: () =>
      (around().find((style) => typeof style.opacity === "number")?.opacity as number) ?? null,
    step: () => {
      const rail = view.root.findAll((node) => node.props.onAccessibilityAction)[0]!;
      return act(() =>
        rail.props.onAccessibilityAction({ nativeEvent: { actionName: "increment" } }),
      );
    },
    leave: async () => {
      await act(() => view.unmount());
      await settle();
    },
  };
};

const onUI = (work: () => void) => {
  phone.onUI = true;
  work();
  phone.onUI = false;
};
const runUI = () => {
  for (const work of phone.ui.splice(0)) onUI(work);
};
/** JavaScript's next call, with the render it brings. */
const runJS = () => act(() => phone.js.shift()?.());
/** Both threads run what waits for them, without time passing. */
const settle = async () => {
  runUI();
  while (phone.js.length > 0) {
    await runJS();
    runUI();
  }
};
/** Every timing under way ends. */
const elapse = async () => {
  onUI(() => {
    for (const finish of phone.running) finish();
  });
  await settle();
};
const touch = (place: number) => onUI(() => phone.pan.onBegin(over(place)));
const lift = () => onUI(() => phone.pan.onFinalize());

/** The finger's height over a place: the rail starts a cell above the first. */
const over = (place: number) => ({ y: 8 + place * 16 + 8 });

for (const [kind, entries] of [
  ["letters", letters],
  ["months", months],
] as const)
  test(`${kind} show a bubble only while a finger holds the spine, and step without a render`, async () => {
    resetAnimationCounts();
    const spine = await open(entries);
    const still = spine.words();
    const atRest = animationCounts().animatedStyles;
    assert.equal(spine.bubbled(), false);

    touch(1);
    await settle();
    await elapse();
    assert.equal(spine.opened(), 1);
    assert.deepEqual(spine.words(), still);
    assert.ok(animationCounts().animatedStyles - atRest <= 2, "two moving views, however long");
    const renders = spine.renders();
    for (const place of [2, 1, 2]) {
      onUI(() => phone.pan.onUpdate(over(place)));
      assert.equal(spine.shown(), spineName(entries[place]!.letter, "en"), "before JavaScript");
      assert.equal(
        spine.top(),
        kind === "letters" ? Math.max(0, over(place).y - 40) : 0,
        "by the finger, within the spine",
      );
      await settle();
    }
    assert.equal(spine.renders(), renders, "a step renders nothing");
    assert.equal(phone.running.size, 0, "nor starts a timing");

    lift();
    await settle();
    assert.equal(spine.bubbled(), true, "still closing");
    await elapse();
    assert.equal(spine.bubbled(), false, "closed, it is gone");
    assert.deepEqual(spine.words(), still);
    assert.equal(spine.jumps.at(-1), entries[2]!.letter);
    await spine.leave();
  });

/** A touch after whatever came before opens the bubble from closed, and its lift closes it. */
const opensAndCloses = async (spine: Awaited<ReturnType<typeof open>>) => {
  touch(3);
  await settle();
  await elapse();
  assert.equal(spine.opened(), 1);
  lift();
  await settle();
  await elapse();
  assert.equal(spine.opened(), null);
};

test("a tap that ends before the bubble mounts leaves nothing open", async () => {
  const spine = await open(letters);
  touch(1);
  lift();
  await settle();
  await elapse();
  assert.equal(spine.opened(), null);
  assert.deepEqual(spine.jumps, [letters[1]!.letter]);
  await opensAndCloses(spine);
  await spine.leave();
});

test("a finger that lifts as the bubble mounts leaves nothing open", async () => {
  const spine = await open(letters);
  touch(1);
  await runJS();
  assert.equal(spine.opened(), 0, "mounted, its opening still on the way to the UI thread");
  lift();
  await settle();
  await elapse();
  assert.equal(spine.opened(), null);
  await opensAndCloses(spine);
  await spine.leave();
});

test("a bubble that mounts while the last one closes leaves nothing open", async () => {
  const spine = await open(letters);
  touch(1);
  await settle();
  await elapse();
  lift();
  await runJS();
  await spine.step();
  assert.equal(spine.opened(), null, "a screen-reader step takes the bubble away");
  touch(2);
  lift();
  await settle();
  await elapse();
  assert.equal(spine.opened(), null);
  await opensAndCloses(spine);
  await spine.leave();
});

test("with Remove animations the bubble goes at each lift and opens again at each touch", async () => {
  phone.removesAnimations = true;
  const spine = await open(letters);
  for (let time = 0; time < 3; time++) await opensAndCloses(spine);
  await spine.leave();
  phone.removesAnimations = false;
});

for (const [when, before] of [
  ["before JavaScript has heard of the first", () => Promise.resolve()],
  ["as the first one's bubble mounts", runJS],
  [
    "once the first one's bubble is there",
    async () => {
      await runJS();
      runUI();
    },
  ],
] as const)
  test(`a second touch right after a tap opens the bubble, ${when}`, async () => {
    const spine = await open(letters);
    touch(1);
    lift();
    await before();
    touch(2);
    await settle();
    await elapse();
    assert.equal(spine.opened(), 1);
    lift();
    await settle();
    await elapse();
    assert.equal(spine.opened(), null);
    await spine.leave();
  });

test("JavaScript catching up in one render still opens the second touch's bubble", async () => {
  const spine = await open(letters);
  touch(1);
  await runJS();
  runUI();
  lift();
  touch(2);
  await act(() => {
    for (const work of phone.js.splice(0)) work();
  });
  await settle();
  await elapse();
  assert.equal(spine.opened(), 1);
  lift();
  await settle();
  await elapse();
  assert.equal(spine.opened(), null);
  await spine.leave();
});

test("a touch as the bubble closes opens it again from where it is", async () => {
  const spine = await open(letters);
  touch(1);
  await settle();
  await elapse();
  lift();
  await settle();
  touch(2);
  assert.equal(spine.opened(), 0.75);
  await settle();
  await elapse();
  assert.equal(spine.opened(), 1);
  lift();
  await settle();
  await elapse();
  assert.equal(spine.opened(), null);
  await spine.leave();
});

test("another order gathers the old places into the new ones, and then only those are there", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const spine = await open(letters);
  const old = spine.words();
  await spine.show(months);
  assert.deepEqual(spine.words(), ["Jan", "Feb", "Mar", ...old]);
  await act(() => t.mock.timers.tick(1000));
  assert.deepEqual(spine.words(), ["Jan", "Feb", "Mar"]);
  await spine.leave();
});
