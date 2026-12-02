import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// A tapped tab's slide starts once the tab's first frame is drawn, so its motion doesn't share
// its first UI frames with the tab's attach, layout and draw (#1536). Until then the tab shows
// where the slide starts: half opaque, offset towards the tapped tab's side, never transparent.
// It takes that start when its switch goes out, while it is still hidden, so the commit showing
// it draws it there: set in that commit, the start landed after the tab was drawn at rest.
// When that commit went out before a UI frame held the start, the tab shows at once instead.
// A phone drawing the simple effects shows a tapped tab at once, with no slide or fade (#1551).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type Timing = {
  to: number;
  config: { duration: number };
  done?: (finished: boolean) => void;
};

const harness = {
  reduceMotion: false,
  effects: "full" as "full" | "simple",
  active: { id: 7 } as { id: number } | null,
  /** The UI thread's frame callbacks still waiting for a frame. */
  frames: [] as ((at: number) => void)[],
  /** When set, the UI thread is busy: what's scheduled on it waits here. */
  late: null as (() => void)[] | null,
  /** The tabs that take no entry motion. */
  overlaid: [] as string[],
  /** Every timing animation started on a shared value. */
  timings: [] as Timing[],
  ended: [] as number[],
  motions: [] as [number, number][],
};
Object.assign(globalThis, { __tabEntryTest: harness });
const h = "globalThis.__tabEntryTest";
const react = JSON.stringify(import.meta.resolve("react"));

// The UI thread's requestAnimationFrame (a worklet's global).
Object.assign(globalThis, {
  requestAnimationFrame: (callback: (at: number) => void) => harness.frames.push(callback),
});
/** One UI frame at [at]: the callbacks waiting run, those they request wait for the next. */
const frame = (at: number) => {
  const due = harness.frames.splice(0);
  for (const callback of due) callback(at);
};

const [{ useTabEntry, useTabEntryStyle, TabEntryMotionContext }] = await loadWithStubs<
  [typeof import("./tabEntry.ts")]
>([import.meta.resolve("./tabEntry.ts")], {
  "react-native-reanimated": stubModule(`
      import { useState } from ${react};
      const scope = ${h};
      export const useReducedMotion = () => scope.reduceMotion;
      export const useSharedValue = initial => useState(() => {
        let value = initial;
        return {
          get: () => value,
          set: next => {
            if (next !== null && typeof next === "object" && "timing" in next) {
              scope.timings.push(next.timing);
              value = next.timing.from ?? value;
            } else value = next;
          },
        };
      })[0];
      export const useAnimatedStyle = read => ({ get current() { return read(); } });
      export const withTiming = (to, config, done) => ({ timing: { to, config, done } });
    `),
  "react-native-worklets": stubModule(`
      export const scheduleOnUI = (work, ...args) => {
        const late = ${h}.late;
        if (late === null) work(...args);
        else late.push(() => work(...args));
      };
      export const createSynchronizable = value => {
        let held = value;
        return {
          getDirty: () => held,
          getBlocking: () => held,
          setBlocking: next => {
            held = next;
          },
        };
      };
      export const scheduleOnRN = (work, ...args) => work(...args);
    `),
  "@/lib/timing": stubModule(`
      const scope = ${h};
      export const activeTiming = () => scope.active;
      export const timingTransitionEnd = id => scope.ended.push(id);
      export const timingMotionStarted = (id, at) => scope.motions.push([id, at]);
    `),
  "@/motion/entry": stubModule(`
      export const ENTRY = { ease: v => v, slide: 32, slideMs: 280, tabOpacity: 0.5, fadeMs: 150 };
    `),
  "@/glass/phoneEffects": stubModule(`
      const scope = ${h};
      export const usePhoneEffects = () => scope.effects;
    `),
  "@/settings/tabBar": stubModule(`
      const bar = ["index", "library", "playlists"];
      export const useTabBar = () => bar;
    `),
});

type Entry = ReturnType<typeof useTabEntry>;
type Look = { current: Record<string, unknown> };
type Mounted = { entry: Entry; styles: Record<string, Look> };
const TABS = ["index", "library", "playlists"] as const;
/** As `tabSlides`: a tab kept in the window under the one showing takes no motion. */
const takesMotion = (tab: string) => !harness.overlaid.includes(tab);

/** A tab's screen under the layout: reports its style. */
const TabView = ({ name, seen }: { name: string; seen: (name: string, look: Look) => void }) => {
  seen(name, useTabEntryStyle(name) as unknown as Look);
  return null;
};
const Layout = ({
  entered,
  seen,
}: {
  entered: (entry: Entry) => void;
  seen: (name: string, look: Look) => void;
}) => {
  const entry = useTabEntry(takesMotion);
  entered(entry);
  return createElement(
    TabEntryMotionContext,
    { value: entry.motion },
    ...TABS.map((name) => createElement(TabView, { key: name, name, seen })),
  );
};
const mount = (): Mounted => {
  const mounted = { styles: {} } as Mounted;
  act(() => {
    create(
      createElement(Layout, {
        entered: (entry) => {
          mounted.entry = entry;
        },
        seen: (name, look) => {
          mounted.styles[name] = look;
        },
      }),
    );
  });
  return mounted;
};
const look = (mounted: Mounted, tab: (typeof TABS)[number]) => {
  const style = mounted.styles[tab]!.current;
  const [{ translateX }] = style.transform as [{ translateX: number }];
  return { opacity: style.opacity, translateX };
};
const REST = { opacity: 1, translateX: 0 };
type Tab = (typeof TABS)[number];
/** The tapped tab's switch goes out, the UI thread draws a frame, and its commit shows it. */
const show = (mounted: Mounted, from: Tab, to: Tab) => {
  mounted.entry.pose(from, to);
  frame(900);
  mounted.entry.committing();
  mounted.entry.enter(to);
};

beforeEach(() => {
  harness.reduceMotion = false;
  harness.effects = "full";
  harness.active = { id: 7 };
  harness.frames.length = 0;
  harness.timings.length = 0;
  harness.ended.length = 0;
  harness.motions.length = 0;
  harness.late = null;
  harness.overlaid = [];
});

test("every tab rests in place until a tap brings one in", () => {
  const mounted = mount();
  for (const tab of TABS) assert.deepEqual(look(mounted, tab), REST);
});

test("a tapped tab is at the slide's start before it shows, and the tab on screen stays put", () => {
  const mounted = mount();
  // The switch goes out: the tapped tab, still hidden, takes the slide's start.
  mounted.entry.pose("index", "library");
  assert.deepEqual(look(mounted, "library"), { opacity: 0.5, translateX: 32 });
  assert.deepEqual(look(mounted, "index"), REST, "the tab on screen doesn't move");
  frame(516);
  frame(533);
  assert.deepEqual(look(mounted, "library"), { opacity: 0.5, translateX: 32 });
  assert.equal(harness.timings.length, 0, "nothing slides before the tab shows");
});

test("a tapped tab shows at the slide's start for its first frame, and slides only after it's drawn", () => {
  const mounted = mount();
  show(mounted, "index", "library");

  // The commit showing the tab: its first frame is drawn at the slide's start, still.
  assert.deepEqual(look(mounted, "library"), { opacity: 0.5, translateX: 32 });
  assert.equal(harness.timings.length, 0);
  frame(1000);
  assert.equal(harness.timings.length, 0, "the frame that attaches and draws the tab doesn't move");
  assert.deepEqual(look(mounted, "library"), { opacity: 0.5, translateX: 32 });

  // The next frame comes once the first is drawn: the slide starts there.
  frame(1050);
  assert.equal(harness.timings.length, 1);
  assert.equal(harness.timings[0]!.to, 1);
  assert.equal(harness.timings[0]!.config.duration, 280);
  assert.deepEqual(harness.motions, [[7, 1050]], "the slide's frames are counted from its start");

  // The tab-switch timing still ends at the slide's end.
  assert.deepEqual(harness.ended, []);
  harness.timings[0]!.done!(true);
  assert.deepEqual(harness.ended, [7]);
});

test("a tab whose commit went out before a frame held its start shows at once", () => {
  const mounted = mount();
  mounted.entry.pose("index", "library");
  // The commit showing the tab goes out; the frame that would hand the start on comes after.
  mounted.entry.committing();
  frame(516);
  // Taken back in that frame, before it reaches the screen: drawn at rest, it stays there.
  assert.deepEqual(look(mounted, "library"), REST);
  mounted.entry.enter("library");

  assert.deepEqual(look(mounted, "library"), REST);
  frame(1000);
  frame(1016);
  assert.equal(harness.timings.length, 0, "nothing slides");
  assert.deepEqual(harness.motions, [], "no motion is marked");
  assert.deepEqual(harness.ended, [7], "the switch's timing still ends");
});

test("a tab that enters before a frame held its start shows at once", () => {
  const mounted = mount();
  mounted.entry.pose("index", "library");
  mounted.entry.committing();
  mounted.entry.enter("library");

  assert.deepEqual(look(mounted, "library"), REST);
  frame(1000);
  frame(1016);
  frame(1033);
  assert.deepEqual(look(mounted, "library"), REST);
  assert.equal(harness.timings.length, 0);
  assert.deepEqual(harness.ended, [7]);
});

test("a tab the UI thread hears of only after its commit never takes the start", () => {
  const mounted = mount();
  // The UI thread is busy: it hears of the start and of the entry together, after the commit.
  const waiting: (() => void)[] = [];
  harness.late = waiting;
  mounted.entry.pose("index", "library");
  mounted.entry.committing();
  mounted.entry.enter("library");
  harness.late = null;
  waiting.shift()!();
  assert.deepEqual(look(mounted, "library"), REST, "the start is never set");
  for (const work of waiting) work();

  assert.deepEqual(look(mounted, "library"), REST);
  frame(1000);
  frame(1016);
  frame(1033);
  assert.equal(harness.timings.length, 0);
  assert.deepEqual(harness.ended, [7]);
});

test("a tab that enters with its start lost shows at once", () => {
  const mounted = mount();
  mounted.entry.committing();
  mounted.entry.enter("library");
  assert.deepEqual(look(mounted, "library"), REST);
  frame(1000);
  frame(1016);
  assert.equal(harness.timings.length, 0);
  assert.deepEqual(harness.ended, [7]);
});

test("the slide comes from the tapped tab's side", () => {
  const mounted = mount();
  mounted.entry.pose("playlists", "index");
  assert.deepEqual(look(mounted, "index"), { opacity: 0.5, translateX: -32 });
});

test("a tab that shows with no entry leaves nothing at a slide's start", () => {
  const mounted = mount();
  mounted.entry.pose("index", "library");
  // Back, or a link, showed a tab before the switch did.
  mounted.entry.rest();
  for (const tab of TABS) assert.deepEqual(look(mounted, tab), REST);
  frame(1000);
  frame(1016);
  for (const tab of TABS) assert.deepEqual(look(mounted, tab), REST);
  assert.equal(harness.timings.length, 0);
});

test("a switch from under a pushed screen sets no start: its tab won't enter", () => {
  const mounted = mount();
  mounted.entry.pose(null, "library");
  assert.deepEqual(look(mounted, "library"), REST);
});

test("the next tab's start takes over from the tab that just showed", () => {
  const mounted = mount();
  show(mounted, "index", "library");
  frame(1000);
  // Tapped past it: the next switch goes out as this one shows.
  harness.active = { id: 8 };
  mounted.entry.pose("library", "playlists");
  assert.deepEqual(look(mounted, "library"), REST);
  assert.deepEqual(look(mounted, "playlists"), { opacity: 0.5, translateX: 32 });
  frame(1016);
  assert.equal(harness.timings.length, 0, "the tab tapped past doesn't slide");
  mounted.entry.committing();
  mounted.entry.enter("playlists");
  frame(1116);
  frame(1133);
  assert.equal(harness.timings.length, 1, "only the last tab tapped slides");
  assert.deepEqual(harness.motions, [[8, 1133]]);
  harness.timings[0]!.done!(true);
  assert.deepEqual(harness.ended, [8]);
});

test("a slide cut short by another doesn't end the timing", () => {
  const mounted = mount();
  show(mounted, "index", "library");
  frame(1000);
  frame(1016);
  harness.timings[0]!.done!(false);
  assert.deepEqual(harness.ended, []);
});

test("with reduce motion the tab only fades, after its first frame too", () => {
  harness.reduceMotion = true;
  const mounted = mount();
  show(mounted, "index", "playlists");
  assert.deepEqual(look(mounted, "playlists"), { opacity: 0.5, translateX: 0 });
  frame(1000);
  frame(1016);
  assert.equal(harness.timings[0]!.config.duration, 150);
});

test("with no tap being timed the tab still slides, and nothing is marked", () => {
  harness.active = null;
  const mounted = mount();
  show(mounted, "index", "library");
  frame(1000);
  frame(1016);
  assert.equal(harness.timings.length, 1);
  assert.deepEqual(harness.motions, []);
  harness.timings[0]!.done!(true);
  assert.deepEqual(harness.ended, []);
});

test("with simple effects a tapped tab shows at once, its first frame the final one", () => {
  harness.effects = "simple";
  const mounted = mount();
  mounted.entry.pose("index", "library");
  assert.deepEqual(look(mounted, "library"), REST, "no start to take");
  mounted.entry.committing();
  mounted.entry.enter("library");

  assert.deepEqual(look(mounted, "library"), REST);
  frame(1000);
  frame(1016);
  frame(1033);
  assert.deepEqual(look(mounted, "library"), REST);
  assert.equal(harness.timings.length, 0, "nothing moves");
  assert.deepEqual(harness.motions, [], "no motion is marked, so the log reports none");
  // The switch's timing still ends; it settles once the tab is drawn.
  assert.deepEqual(harness.ended, [7]);
});

test("with simple effects and reduce motion the tab doesn't fade either", () => {
  harness.effects = "simple";
  harness.reduceMotion = true;
  const mounted = mount();
  mounted.entry.pose("index", "playlists");
  mounted.entry.committing();
  mounted.entry.enter("playlists");
  frame(1000);
  frame(1016);
  assert.deepEqual(look(mounted, "playlists"), REST);
  assert.equal(harness.timings.length, 0);
});

test("a tab that takes no motion shows at once, with full effects too", () => {
  harness.overlaid = ["library"];
  const mounted = mount();
  mounted.entry.pose("index", "library");
  assert.deepEqual(look(mounted, "library"), REST, "no start to take");
  frame(900);
  mounted.entry.committing();
  mounted.entry.enter("library");

  frame(1000);
  frame(1016);
  assert.deepEqual(look(mounted, "library"), REST);
  assert.equal(harness.timings.length, 0);
  assert.deepEqual(harness.motions, []);
  assert.deepEqual(harness.ended, [7]);
});
