/**
 * Desktop tests only; never imported by the app. Loads app modules (`.tsx`
 * included) under node with their native imports replaced, so a test can
 * render real components with `react-test-renderer` and count what they cost:
 * React renders, and the Reanimated shared values and animated styles each
 * instance makes (#1423).
 */
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import {
  appSrc,
  compilerPlugins,
  iconStubs,
  registerStubHooks,
  stubModule,
} from "./reactCompilerBuilds.ts";

export { iconStubs, stubModule };

const expoRequire = createRequire(createRequire(import.meta.url).resolve("expo/package.json"));
const presetRequire = createRequire(expoRequire.resolve("babel-preset-expo"));
const babel = presetRequire("@babel/core") as {
  readonly transformSync: (code: string, options: Record<string, unknown>) => { code: string };
};

const react = JSON.stringify(import.meta.resolve("react"));
const workletsPlugin = createRequire(import.meta.url).resolve("react-native-worklets/plugin");

/** What the counting Reanimated stub has made since the last `resetAnimationCounts`. */
export interface AnimationCounts {
  sharedValues: number;
  animatedStyles: number;
}

const COUNTS_KEY = "__waveAnimationCounts";

/** The counts the stub keeps on `globalThis`. */
export const animationCounts = (): AnimationCounts => {
  const scope = globalThis as unknown as Record<string, AnimationCounts | undefined>;
  return (scope[COUNTS_KEY] ??= { sharedValues: 0, animatedStyles: 0 });
};

export const resetAnimationCounts = (): void => {
  const counts = animationCounts();
  counts.sharedValues = 0;
  counts.animatedStyles = 0;
};

const TIMINGS_KEY = "__waveTimedAnimations";

/** How many timed animations (`withTiming`, a `Keyframe`) the stub has been asked for since the last reset. */
export const timedAnimations = (): number =>
  (globalThis as unknown as Record<string, number | undefined>)[TIMINGS_KEY] ?? 0;

export const resetTimedAnimations = (): void => {
  (globalThis as unknown as Record<string, number>)[TIMINGS_KEY] = 0;
};

type Steps = Readonly<Record<string, { readonly opacity?: number }>>;

/** The opacity of a view with [props], [part] of the way through the `Keyframe` it mounted with. */
export const shownAt = (props: Readonly<Record<string, unknown>>, part: number): number => {
  const steps = (props.entering as { readonly steps?: Steps } | undefined)?.steps;
  if (steps === undefined) {
    const styles = [props.style].flat(9) as ({ readonly opacity?: number } | undefined)[];
    return styles.reduce((shown, style) => (style || undefined)?.opacity ?? shown, 1);
  }
  const at = Object.keys(steps)
    .map(Number)
    .sort((a, b) => a - b);
  const next = at.find((step) => step >= part * 100)!;
  const last = at.findLast((step) => step <= part * 100)!;
  const [from, to] = [steps[last]!.opacity ?? 1, steps[next]!.opacity ?? 1];
  return next === last ? to : from + ((to - from) * (part * 100 - last)) / (next - last);
};

const WRITES_KEY = "__waveSharedValueWrites";

/** How many times a shared value has been set since the last reset (each a UI-thread update). */
export const sharedValueWrites = (): number =>
  (globalThis as unknown as Record<string, number | undefined>)[WRITES_KEY] ?? 0;

export const resetSharedValueWrites = (): void => {
  (globalThis as unknown as Record<string, number>)[WRITES_KEY] = 0;
};

/**
 * Reanimated as the tests see it: a shared value is a plain box and an
 * animated style is computed once, each counted as it is made (what costs a
 * UI-thread registration on a phone).
 */
export const countingReanimated = stubModule(`
  import { useState, createElement } from ${react};
  const counts = (globalThis.${COUNTS_KEY} ??= { sharedValues: 0, animatedStyles: 0 });
  const entering = { duration: () => entering, delay: () => entering, reduceMotion: () => entering };
  export const FadeIn = entering, FadeOut = entering;
  // Its steps stay readable, so a test can tell what shows at each moment (shownAt).
  export class Keyframe {
    constructor(steps) { this.steps = steps; }
    duration(ms) {
      this.ms = ms;
      globalThis.__waveTimedAnimations = (globalThis.__waveTimedAnimations ?? 0) + 1;
      return this;
    }
    reduceMotion() { return this; }
  }
  export const FadeInDown = entering, FadeOutUp = entering;
  export const LinearTransition = entering;
  export const ReduceMotion = { System: "system", Never: "never" };
  export const LayoutAnimationConfig = ({ children }) => children;
  export const createAnimatedComponent = component => component;
  export const Easing = { out: value => value, inOut: value => value, exp: "exp", cubic: "cubic", quad: "quad", bezier: (...values) => values };
  export const interpolateColor = (_value, _input, colors) => colors[0];
  export const useReducedMotion = () => false;
  export const makeMutable = initial => {
    counts.sharedValues++;
    let value = initial;
    const write = next => { globalThis.${WRITES_KEY} = (globalThis.${WRITES_KEY} ?? 0) + 1; value = next; };
    return { get: () => value, set: write, get value() { return value; }, set value(next) { write(next); } };
  };
  export const useSharedValue = initial => useState(() => makeMutable(initial))[0];
  export const useDerivedValue = read => ({ get: read, get value() { return read(); } });
  // Read live, as a phone's UI thread would apply it: each property reads the values now.
  // One handle per hook for its whole life, as Reanimated keeps it; it reads the latest updater.
  export const useAnimatedStyle = read => {
    const [box] = useState(() => {
      counts.animatedStyles++;
      const box = { read };
      box.style = new Proxy({}, { get: (_, key) => box.read()[key], ownKeys: () => Reflect.ownKeys(box.read()), getOwnPropertyDescriptor: (_, key) => ({ value: box.read()[key], enumerable: true, configurable: true }) });
      return box;
    });
    box.read = read;
    return box.style;
  };
  export const useAnimatedProps = read => read();
  export const useAnimatedReaction = () => {};
  export const withDelay = (ms, value) => value;
  export const withTiming = (value, config, done) => {
    // Nothing moves here, so none ends by itself: a test ends the latest one with this.
    if (done !== undefined) globalThis.__waveTimingDone = done;
    globalThis.__waveTimedAnimations = (globalThis.__waveTimedAnimations ?? 0) + 1;
    // Each run's duration, in start order, so a test can tell how long an entrance ran.
    (globalThis.__waveTimedDurations ??= []).push(config?.duration);
    return value;
  };
  export const withSpring = (value, config, done) => {
    globalThis.__waveSpringDone = done;
    return value;
  };
  export const withSequence = (...values) => values.at(-1);
  const View = props => createElement("view", props);
  export default { View, createAnimatedComponent };
`);

/** What the mapping Reanimated stub has done since the last `resetMappers`. */
export interface MapperCounts {
  /** Mappers started: each a hop to the UI thread, on a mount or a re-render that changed a closure. */
  starts: number;
  /** Mapper runs on the UI thread, each an updater or a reaction. */
  runs: number;
  /** Props or styles sent to a view: what Reanimated's diff let through. */
  pushes: number;
}

const MAPPERS_KEY = "__waveMappers";

const mapperModel = (): MapperCounts & { readonly frame: () => void } => {
  const scope = globalThis as unknown as Record<string, MapperCounts & { frame: () => void }>;
  return (scope[MAPPERS_KEY] ??= { starts: 0, runs: 0, pushes: 0, frame: () => {} });
};

export const mapperCounts = (): MapperCounts => {
  const { starts, runs, pushes } = mapperModel();
  return { starts, runs, pushes };
};

export const resetMappers = (): void => {
  const model = mapperModel();
  model.starts = 0;
  model.runs = 0;
  model.pushes = 0;
};

/** One UI frame: each mapper whose inputs changed runs once, in start order, as Reanimated's do. */
export const uiFrame = (): void => mapperModel().frame();

/**
 * Reanimated's mappers as a phone runs them (#2247), for modules loaded with `worklets: true`:
 * a mapper subscribes to the shared values in its worklet's `__closure` (Reanimated's
 * `extractInputs`: arrays, plain objects, shared values; never a worklet it calls), restarts when
 * a re-render changes that closure, runs on a frame after an input changed, and sends only what
 * differs from what it sent last (`styleUpdater`'s shallow diff).
 */
export const mappingReanimated = stubModule(`
  import { useEffect, useState, createElement } from ${react};
  const model = (globalThis.${MAPPERS_KEY} ??= { starts: 0, runs: 0, pushes: 0 });
  model.live ??= new Set();
  model.frame = () => {
    for (const mapper of [...model.live]) {
      if (!mapper.dirty) continue;
      mapper.dirty = false;
      model.runs++;
      mapper.run();
    }
  };
  let ids = 0;
  export const makeMutable = initial => {
    let value = initial;
    const listeners = new Map();
    const set = next => { value = next; for (const listener of [...listeners.values()]) listener(); };
    return {
      _isReanimatedSharedValue: true,
      get: () => value, set,
      get value() { return value; }, set value(next) { set(next); },
      addListener: (id, listener) => listeners.set(id, listener),
      removeListener: id => listeners.delete(id),
    };
  };
  const extract = (inputs, found) => {
    if (Array.isArray(inputs)) for (const input of inputs) { if (input) extract(input, found); }
    else if (inputs?._isReanimatedSharedValue === true) found.push(inputs);
    else if (inputs && Object.getPrototypeOf(inputs) === Object.prototype)
      for (const input of Object.values(inputs)) { if (input) extract(input, found); }
    return found;
  };
  const start = (run, closure) => {
    const mapper = { id: ++ids, dirty: true, run };
    const inputs = extract(closure ?? [], []);
    for (const input of inputs) input.addListener(mapper.id, () => { mapper.dirty = true; });
    model.starts++;
    model.live.add(mapper);
    return () => {
      model.live.delete(mapper);
      for (const input of inputs) input.removeListener(mapper.id);
    };
  };
  const restartsOn = worklet => [...(worklet.__closure ?? []), worklet.__workletHash];
  const same = (a, b) => {
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(key => Object.is(a[key], b[key]));
  };
  export const useSharedValue = initial => useState(() => makeMutable(initial))[0];
  export const useAnimatedStyle = updater => {
    const [box] = useState(() => {
      const box = { sent: updater() };
      box.view = new Proxy({}, {
        get: (_, key) => box.sent[key],
        ownKeys: () => Reflect.ownKeys(box.sent),
        getOwnPropertyDescriptor: (_, key) => ({ value: box.sent[key], enumerable: true, configurable: true }),
      });
      return box;
    });
    useEffect(() => start(() => {
      const next = updater();
      if (!same(box.sent, next)) model.pushes++;
      box.sent = next;
    }, updater.__closure), restartsOn(updater));
    return box.view;
  };
  export const useAnimatedProps = useAnimatedStyle;
  export const useAnimatedReaction = (prepare, react) => {
    useEffect(() => {
      let previous = null;
      return start(() => {
        const input = prepare();
        react(input, previous);
        previous = input;
      }, prepare.__closure);
    }, [...restartsOn(prepare), react.__workletHash]);
  };
  export const createAnimatedComponent = component => component;
  const View = props => createElement("view", props);
  export default { View, createAnimatedComponent };
`);

const still = "{ title: null, figure: null, cover: null, fly() {} }";
const held = "({ children }) => children";
/** The rows and pages a flight joins, where nothing flies: they show what they hold. */
export const stillFlights = {
  "@/motion/rowPage": stubModule(`
    const page = ${still}, held = ${held};
    export const useRowPage = () => page, CROSSING = [0, 1];
    export const TitleEnd = held, CountEnd = held, PageBody = held;
  `),
  "@/motion/PartingRows": stubModule(`
    export const PartingRows = ${held}, PartingRow = PartingRows, usePartRows = () => () => {};
  `),
  "@/motion/pushPage": stubModule(`
    import { router } from "@/lib/timingRouter";
    export const pushPage = path => router.push(path);
  `),
  "../playlistFlight": stubModule(`
    const page = ${still};
    export const usePlaylistSource = () => page;
  `),
};

/** The native modules every primitive reaches, as plain host components and no-ops. */

export const nativeStubs = (
  platform: "android" | "ios" | "web" = "web",
): Record<string, string> => ({
  "react-native": stubModule(`
    export const Text = "text", View = "view", Pressable = "pressable";
    export const ActivityIndicator = "activityIndicator";
    export const StyleSheet = { hairlineWidth: 1, absoluteFill: {}, create: styles => styles, flatten: style => Object.assign({}, ...[style].flat(Infinity).filter(Boolean)) };
    export const AppState = { currentState: "active", addEventListener: () => ({ remove() {} }) };
    export const useWindowDimensions = () => ({ width: globalThis.waveWindowWidth ?? 400, height: 800, fontScale: globalThis.waveFontScale ?? 1 });
    export const PixelRatio = { getPixelSizeForLayoutSize: size => size * 3 };
    export const Image = "softwareImage";
    export const AccessibilityInfo = {
      addEventListener: () => ({ remove() {} }),
      isScreenReaderEnabled: async () => false,
    };
    export const Platform = { OS: ${JSON.stringify(platform)} };
  `),
  "react-native-reanimated": countingReanimated,
  "react-native-svg": stubModule(`
    export const Svg = "Svg", Path = "Path", Circle = "Circle";
    export default Svg;
  `),
  ...stillFlights,
  // Every text and press reads the language (#2739); the phone's own needs the native module.
  "@/localisation/localisation": stubModule(`
    import { catalogueOf } from ${JSON.stringify(import.meta.resolve("@wave/core"))};
    const localisation = { language: "en", strings: catalogueOf("en") };
    export const useLocalisation = () => localisation;
    export const currentLocalisation = () => localisation;
    export const subscribeLocalisation = () => () => {};
  `),
  // A phone that enlarges every size alike, or by the curve in `waveDrawnTextSizes`.
  "@/native/drawnTextSizes": stubModule(`
    export const drawnTextSizes = fontScale => globalThis.waveDrawnTextSizes ?? [0, fontScale];
    export const useDrawnTextSizes = () => drawnTextSizes(globalThis.waveFontScale ?? 1);
  `),
  "@/native/waveAppLog": stubModule(`export const WaveAppLog = {};`),
  "@/log/appLog": stubModule(`export const appLog = () => {};`),
  "expo-haptics": stubModule(`
    export const selectionAsync = async () => {};
    export const impactAsync = async () => {};
    export const ImpactFeedbackStyle = { Light: "light" };
  `),
  "expo-sqlite/kv-store": stubModule(`
    const values = new Map();
    export const Storage = {
      getItemSync: key => values.get(key) ?? null,
      setItemSync: (key, value) => values.set(key, value),
      removeItemSync: key => values.delete(key),
    };
  `),
  uniwind: stubModule(`
    export const withUniwind = component => component;
    export const useCSSVariable = names => names.map(() => "#ffffff");
  `),
  ...iconStubs({
    IconCircle: "IconCircle",
    IconCircleCheckFilled: "IconCircleCheckFilled",
    IconMusic: "IconMusic",
  }),
});

/**
 * Stubs for every import the modules [urls] make themselves, but those [real] matches: each
 * export is its source in [fakes] (by specifier and name, with `Effect` in reach), and any other
 * answers whatever is asked of it.
 */
export const stubImports = (
  urls: readonly string[],
  real: RegExp,
  fakes: Readonly<Record<string, Readonly<Record<string, string>>>>,
): Record<string, string> => {
  const names = new Map<string, Set<string>>();
  for (const url of urls)
    for (const [, clause, from] of readFileSync(new URL(url), "utf8").matchAll(
      /^import (?!type )([^;]*?) from "([^"]+)";/gms,
    )) {
      if (real.test(from!)) continue;
      const own = names.get(from!) ?? new Set();
      names.set(from!, own);
      for (const name of clause!.replace(/^[^{]*\{|\}[^}]*$/g, "").split(","))
        if (/^\s*\w+/.test(name) && !/^\s*type /.test(name)) own.add(name.trim().split(" ")[0]!);
    }
  return Object.fromEntries(
    [...names].map(([from, own]) => [
      from,
      stubModule(`
        import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
        const any = new Proxy(function () {}, {
          get: (_, key) => (key === "then" ? undefined : key === Symbol.toPrimitive ? () => "" : any),
          apply: () => any,
          construct: () => any,
        });
        export default any;
        ${[...own].map((name) => `export const ${name} = ${fakes[from]?.[name] ?? "any"};`).join("\n")}`),
    ]),
  );
};

/**
 * Imports [urls] with [stubs] replacing imports by specifier; `@/` resolves
 * to `src/` and `.tsx` modules are transformed with Babel. Hooks are removed
 * once the modules are loaded. With [options.compiled], the app's modules load as the React
 * Compiler builds them for a release, so a test sees the reads it freezes (#2638).
 */
export const loadWithStubs = async <M extends readonly unknown[]>(
  urls: { readonly [K in keyof M]: string },
  stubs: Readonly<Record<string, string>>,
  options: { readonly worklets?: boolean; readonly compiled?: boolean } = {},
): Promise<M> => {
  const hooks = registerStubHooks(stubs, "", {
    resolve: (specifier, context, nextResolve) => {
      if (specifier.startsWith(".") || specifier.startsWith("file:")) {
        const url = new URL(specifier, context.parentURL);
        if (url.href.startsWith(appSrc.href) && !/\.tsx?$/.test(url.pathname)) {
          for (const ext of [".ts", ".tsx"]) {
            if (existsSync(new URL(`${url.href}${ext}`)))
              return nextResolve(`${url.href}${ext}`, context);
          }
        }
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url.startsWith(appSrc.href) && (options.compiled ? /\.tsx?$/ : /\.tsx$/).test(url)) {
        const isTSX = url.endsWith(".tsx");
        return {
          format: "module",
          source: babel.transformSync(readFileSync(new URL(url), "utf8"), {
            filename: fileURLToPath(url),
            babelrc: false,
            configFile: false,
            plugins: [
              ...(options.compiled ? compilerPlugins(fileURLToPath(url), "none") : []),
              [presetRequire.resolve("@babel/plugin-transform-typescript"), { isTSX }],
              [
                presetRequire.resolve("@babel/plugin-transform-react-jsx"),
                { runtime: "automatic" },
              ],
              // As Metro builds it: each worklet carries its closure (`__closure`), what
              // Reanimated subscribes a mapper to (`mappingReanimated`).
              ...(options.worklets ? [[workletsPlugin, {}]] : []),
            ],
          }).code,
          shortCircuit: true,
        };
      }
      return nextLoad(url, context);
    },
  });
  try {
    return (await Promise.all(urls.map((url) => import(url)))) as unknown as M;
  } finally {
    hooks.deregister();
  }
};
