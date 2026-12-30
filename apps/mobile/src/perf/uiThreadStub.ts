/**
 * Desktop tests only; never imported by the app. Reanimated and Worklets as a phone runs them,
 * with JS and the UI thread apart, which a stub that writes at once hides (#3282):
 *
 * - a shared value written from JS changes when the UI thread runs, and reads as it was until then;
 * - `withSpring` gives JS a factory that the UI thread runs, and the UI thread the spring itself;
 * - work sent to the other thread waits for it.
 */
import { stubModule } from "./reactCompilerBuilds.ts";

interface Model {
  onUi: boolean;
  readonly ui: (() => void)[];
  readonly js: (() => void)[];
  /** Moves each running spring by one frame. */
  readonly frames: Set<() => void>;
}
const KEY = "__waveUiThread";
const model: Model = { onUi: false, ui: [], js: [], frames: new Set() };
Object.assign(globalThis, { [KEY]: model });

/** Runs [read] on the UI thread before what JS sent it: a touch it heard first (#3286). */
export const onUiFirst = <T>(read: () => T): T => {
  const before = model.onUi;
  model.onUi = true;
  try {
    return read();
  } finally {
    model.onUi = before;
  }
};

/** Runs [read] on the UI thread, once it has done what JS sent it. */
export const onUi = <T>(read: () => T): T =>
  onUiFirst(() => {
    while (model.ui.length > 0) model.ui.shift()?.();
    return read();
  });

/** Lets the UI thread draw [count] frames. JS hears nothing of them yet. */
export const drawFrames = (count: number): void =>
  onUi(() => {
    for (let frame = 0; frame < count; frame++) for (const move of model.frames) move();
  });

/** Lets JS run what the UI thread sent it. */
export const runJs = (): void => {
  while (model.js.length > 0) model.js.shift()?.();
};

/** Drops what is still queued or running. */
export const resetThreads = (): void => {
  model.ui.length = 0;
  model.js.length = 0;
  model.frames.clear();
};

/**
 * `react-native-reanimated` on the two threads. Its spring is Reanimated's for a mass of 1,
 * a speed that points away from the target dropped as it starts included.
 */
export const threadedReanimated = stubModule(`
  const thread = globalThis.${KEY};
  export const makeMutable = (initial) => {
    let value = initial;
    let running = null;
    const write = (next) => {
      const before = running;
      if (before !== null) {
        running = null;
        thread.frames.delete(before.move);
        before.spring.callback?.(false);
      }
      const spring = typeof next === "function" ? next() : next;
      if (typeof spring?.onStart !== "function") {
        value = spring;
        return;
      }
      spring.onStart(spring, value, 0, before?.spring ?? null);
      const move = () => {
        const done = spring.onFrame(spring, 0);
        value = spring.current;
        if (!done) return;
        running = null;
        thread.frames.delete(move);
        spring.callback?.(true);
      };
      running = { spring, move };
      thread.frames.add(move);
    };
    return {
      get: () => value,
      set: (next) => {
        const to = typeof next === "function" && !next.__isAnimationDefinition ? next(value) : next;
        if (thread.onUi) write(to);
        else thread.ui.push(() => write(to));
      },
    };
  };
  const spring = (toValue, { stiffness, damping, velocity = 0 }, callback) => ({
    toValue,
    callback,
    velocity,
    current: toValue,
    lastTimestamp: 0,
    onStart(self, from, now, before) {
      self.current = from;
      self.velocity = (before?.velocity ?? 0) + velocity;
      if ((toValue - from) * self.velocity < 0) self.velocity = 0;
    },
    onFrame(self) {
      for (let step = 0; step < 16; step++) {
        self.velocity += ((toValue - self.current) * stiffness - damping * self.velocity) / 1000;
        self.current += self.velocity / 1000;
      }
      if (Math.abs(toValue - self.current) > 0.1 || Math.abs(self.velocity) > 1) return false;
      self.current = toValue;
      return true;
    },
  });
  export const withSpring = (...given) => {
    const create = () => spring(...given);
    if (thread.onUi) return create();
    create.__isAnimationDefinition = true;
    return create;
  };
  export const withTiming = (to) => {
    (thread.eased ??= []).push(to);
    return to;
  };
  export const useAnimatedStyle = (read) => read;
  export default { View: "view" };
`);

/** Where the timed moves asked for went, in order. */
export const easedTo = (): number[] => ((model as Model & { eased?: number[] }).eased ??= []);

/** `react-native-worklets` on the same two threads. A synchronizable is shared by both at once. */
export const threadedWorklets = stubModule(`
  const thread = globalThis.${KEY};
  export const scheduleOnUI = (run, ...args) => void thread.ui.push(() => run(...args));
  export const scheduleOnRN = (run, ...args) => void thread.js.push(() => run(...args));
  export const createSynchronizable = (value) => {
    let now = value;
    return { getDirty: () => now, getBlocking: () => now, setBlocking: (next) => { now = next; } };
  };
`);
