import { loadWithStubs, nativeStubs, stubModule } from "./renderHarness.ts";

/**
 * A phone's two paths to the screen, for a drag's landing: what React commits, and what the UI
 * thread does with the work JavaScript sent it. Work waits in [ui] until a test runs it, so a test
 * can look at the frame in which only one of the two has arrived.
 */
interface DragPhone {
  ui: (() => void)[];
  js: (() => void)[];
  onUI: boolean;
  reactions: Set<() => void>;
}
const KEY = "__waveDragPhone";
const phone: DragPhone = { ui: [], js: [], onUI: false, reactions: new Set() };
Object.assign(globalThis, { [KEY]: phone });

/** Runs [work] on the UI thread, after all that waits there; what it says to JavaScript waits. */
export const runUI = (work: () => void = () => {}): void => {
  phone.onUI = true;
  try {
    for (const each of phone.ui.splice(0)) each();
    work();
    for (let pass = 0; pass < 3; pass++) for (const react of phone.reactions) react();
  } finally {
    phone.onUI = false;
  }
};

/** Runs what the UI thread said to JavaScript. */
export const runJS = async (): Promise<void> => {
  for (const each of phone.js.splice(0)) each();
  await Promise.resolve();
};

const react = JSON.stringify(import.meta.resolve("react"));
const stubs = {
  ...nativeStubs(),
  "react-native": stubModule(`
    export const View = "view", Text = "text", Pressable = "pressable";
    export const useWindowDimensions = () => ({ width: 400, height: 800, fontScale: 1 });
  `),
  "react-native-reanimated": stubModule(`
    import { createElement, useEffect, useRef, useState } from ${react};
    const phone = globalThis.${KEY};
    const shared = (initial) => {
      let value = initial;
      return {
        get: () => value,
        set: (next) => {
          if (phone.onUI) value = next;
          else phone.ui.push(() => { value = next; });
        },
      };
    };
    export const useSharedValue = (initial) => useState(() => shared(initial))[0];
    export const useAnimatedStyle = (read) => {
      const box = useRef(null);
      box.current ??= { animated: read };
      // Reanimated hands a new closure to the UI thread, from an effect.
      useEffect(() => void phone.ui.push(() => { box.current.animated = read; }));
      return box.current;
    };
    export const useAnimatedReaction = (read, react) => {
      const box = useRef({ read, react, previous: null }).current;
      useEffect(() => {
        phone.ui.push(() => Object.assign(box, { read, react }));
        const run = () => {
          const next = box.read();
          const previous = box.previous;
          box.previous = next;
          if (JSON.stringify(next) !== JSON.stringify(previous)) box.react(next, previous);
        };
        phone.reactions.add(run);
        return () => phone.reactions.delete(run);
      });
    };
    export const useFrameCallback = () => ({ setActive() {} });
    export const useAnimatedRef = () => ({ current: null });
    export const useReducedMotion = () => false;
    export const useScrollOffset = () => {}, scrollTo = () => {}, measure = () => null;
    export const withTiming = (value, _config, done) => { done?.(true); return value; };
    export const Easing = { out: () => () => 0, exp: () => 0 };
    export default { View: (props) => createElement("animated", props) };
  `),
  "react-native-worklets": stubModule(`
    const phone = globalThis.${KEY};
    export const scheduleOnUI = (work, ...args) => {
      if (phone.onUI) work(...args);
      else phone.ui.push(() => work(...args));
    };
    export const scheduleOnRN = (work, ...args) => void phone.js.push(() => work(...args));
  `),
  "react-native-gesture-handler": stubModule(
    `export const GestureDetector = ({ children }) => children, usePanGesture = (config) => config;`,
  ),
  "@/lib/useListScroll": stubModule(`
    export const useListScroll = () => ({ scrollRef: null, scroll: { get: () => 0, set() {} } });
  `),
  "@/motion/handleHold": stubModule(`export const handleHold = {};`),
  "@/motion/motionDuration": stubModule(`
    export const layoutDuration = (ms) => ms, timingConfig = (duration) => ({ duration });
  `),
  "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => "fill";`),
  "@/lib/afterPaint": stubModule(`export const afterPaint = async () => {};`),
  "@/perf/perf": stubModule(`export const perfCount = () => {};`),
};

export const loadOnPhone = <T extends unknown[]>(files: {
  readonly [K in keyof T]: string;
}): Promise<T> => loadWithStubs<T>(files, stubs);

type Style = Record<string, unknown>;

/** What React last gave a view, with the UI thread's part to be read when a frame shows it. */
export interface DrawnStyle {
  readonly committed: Style;
  readonly animated: (() => { transform?: Record<string, number>[] })[];
}

export const drawnStyle = (style: unknown): DrawnStyle => {
  const parts = [style].flat(Number.POSITIVE_INFINITY) as (Style & {
    animated?: DrawnStyle["animated"][number];
  })[];
  return {
    committed: Object.assign({}, ...parts.filter((part) => part && part.animated === undefined)),
    animated: parts.flatMap((part) => (part?.animated ? [() => part.animated!()] : [])),
  };
};

/** How far a view is drawn from where its parent puts it, [axis] "Y" or "X". */
export const drawnAt = ({ committed, animated }: DrawnStyle, axis: "X" | "Y" = "Y"): number =>
  Number(committed[axis === "Y" ? "top" : "left"] ?? 0) +
  animated
    .flatMap((read) => read().transform ?? [])
    .reduce((sum, step) => sum + (step[`translate${axis}`] ?? 0), 0);
