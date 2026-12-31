/**
 * Desktop tests only; never imported by the app. A phone for the shared flight (`motion/flight.ts`):
 * a clock the test moves, Android's animation scale, and the native modules a flight draws with.
 */
import { nativeStubs, stillFlights, stubModule } from "./renderHarness.ts";

/** The phone the stubs stand for: a clock the test moves, and Android's animation scale. */
export interface Phone {
  scale: number;
  reach: number;
  /** How much the phone enlarges text; 1 when left out. */
  fontScale?: number | undefined;
  running: Map<object, (ms: number) => void>;
}
export const phone: Phone = { scale: 1, reach: 0, running: new Map() };
Object.assign(globalThis, { __flightPhone: phone });

const react = JSON.stringify(import.meta.resolve("react"));

const motionStub = stubModule(`
    export const motionDuration = ms => ms * globalThis.__flightPhone.scale;
    export const timingConfig = duration => ({ duration });
    export const layoutDuration = motionDuration, useReducedMotion = () => globalThis.__flightPhone.scale === 0;
  `);

// The test's clock never stalls, and moves as far at once as the test says.
const clockStub = stubModule(`
    import { withTiming } from "react-native-reanimated";
    export const onFlightClock = (to, duration, _, done) => withTiming(to, { duration }, done);
    export const onceMounted = run => run();
  `);

export const flightStubs = {
  // The real rows and pages: what flies is under test.
  ...Object.fromEntries(Object.entries(nativeStubs()).filter(([name]) => !(name in stillFlights))),
  "react-native": stubModule(`
    export const View = "view", Text = "text";
    export const StyleSheet = { absoluteFill: {}, hairlineWidth: 0.5, create: styles => styles };
    export const Dimensions = {
      get: () => ({ width: 384, height: 832, fontScale: globalThis.__flightPhone.fontScale ?? 1 }),
    };
    export const useWindowDimensions = () => ({ width: 384, height: 832, fontScale: 1 });
  `),
  "react-native-worklets": stubModule(`
    export const scheduleOnRN = (run, ...args) => run(...args);
    export const scheduleOnUI = (run, ...args) => run(...args);
  `),
  // A timing runs on the test's clock, from wherever the value is when it's set.
  "react-native-reanimated": stubModule(`
    import { createElement, useState } from ${react};
    const { running } = globalThis.__flightPhone;
    export const Easing = { linear: at => at, cubic: at => at, out: ease => ease, inOut: ease => ease };
    export const useSharedValue = initial => useState(() => makeMutable(initial))[0];
    export const interpolate = (at, [from, to], [low, high]) =>
      low + (high - low) * Math.min(1, Math.max(0, (at - from) / (to - from)));
    export const ReduceMotion = {};
    export class Keyframe {}
    export const interpolateColor = (at, _, [from, to]) => at < 0.5 ? from : to;
    const mix = (from, to, at) => typeof to === "number" ? from + (to - from) * at
      : Object.fromEntries(Object.keys(to).map(key => [key, mix(from[key], to[key], at)]));
    export const withTiming = (to, { duration }, done) => ({ timing: true, to, duration, done });
    export const withDelay = (wait, timing) => ({ ...timing, wait });
    export const makeMutable = value => {
      const put = next => { value = next; };
      const self = {
        get: () => value,
        set: next => {
          running.delete(self);
          if (next?.timing !== true) return put(next);
          const from = value;
          let spent = 0;
          running.set(self, ms => {
            spent += ms;
            const ran = Math.max(0, spent - (next.wait ?? 0));
            const at = next.duration > 0 ? Math.min(1, ran / next.duration) : 1;
            if (at === 1) running.delete(self);
            put(mix(from, next.to, at));
            if (at === 1) next.done?.(true);
          });
        },
      };
      return self;
    };
    export const useAnimatedStyle = read => ({ live: read });
    export const LayoutAnimationConfig = ({ children }) => children;
    export const createAnimatedComponent = component => component;
    export default { View: props => createElement("view", props), createAnimatedComponent };
  `),
  "./flightClock": clockStub,
  "@/motion/flightClock": clockStub,
  "./motionDuration": motionStub,
  "@/motion/motionDuration": motionStub,
  "@/chrome/chromeReach": stubModule(
    `export const chromeReach = { get: () => globalThis.__flightPhone.reach };`,
  ),
  "expo-image": stubModule(`export const Image = "image";`),
  "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => "#eee";`),
};

/** A host view that measures at [place] in the window, or not at all. */
export const viewAt = (
  place: () => { left: number; top: number; right: number; bottom: number } | undefined,
) => ({
  measureInWindow: (tell: (x: number, y: number, width: number, height: number) => void) => {
    const { left, top, right, bottom } = place() ?? { left: 0, top: 0, right: 0, bottom: 0 };
    tell(left, top, right - left, bottom - top);
  },
});

/** A style as drawn now, its animated parts read. */
export const drawnStyle = (style: unknown): Record<string, unknown> =>
  Array.isArray(style)
    ? Object.assign({}, ...style.map(drawnStyle))
    : (((style as { live?: () => object } | undefined)?.live?.() ?? style ?? {}) as Record<
        string,
        unknown
      >);
