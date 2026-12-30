import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement, Fragment, type ReactNode } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/** The phone the stubs stand for: a clock the test moves, and Android's animation scale. */
interface Phone {
  scale: number;
  reach: number;
  running: Map<object, (ms: number) => void>;
}
const phone: Phone = { scale: 1, reach: 0, running: new Map() };
Object.assign(globalThis, { __flightPhone: phone });

const react = JSON.stringify(import.meta.resolve("react"));
const [flight, layer] = await loadWithStubs<
  [typeof import("./flight.ts"), typeof import("./FlightLayer.tsx")]
>([import.meta.resolve("./flight.ts"), import.meta.resolve("./FlightLayer.tsx")], {
  ...nativeStubs(),
  "react-native": stubModule(`
    export const View = "view", Text = "text";
    export const StyleSheet = { absoluteFill: {} };
    export const Dimensions = { get: () => ({ width: 384, height: 832 }) };
    export const useWindowDimensions = () => ({ width: 384, height: 832, fontScale: 1 });
  `),
  "react-native-worklets": stubModule(`
    export const scheduleOnRN = (run, ...args) => run(...args);
    export const scheduleOnUI = (run, ...args) => run(...args);
  `),
  // A timing runs on the test's clock, from wherever the value is when it's set.
  "react-native-reanimated": stubModule(`
    import { createElement, useEffect, useState } from ${react};
    const { running } = globalThis.__flightPhone;
    export const Easing = { linear: at => at };
    export const ReduceMotion = {};
    export const interpolateColor = (at, _, [from, to]) => at < 0.5 ? from : to;
    const mix = (from, to, at) => typeof to === "number" ? from + (to - from) * at
      : Object.fromEntries(Object.keys(to).map(key => [key, mix(from[key], to[key], at)]));
    export const withTiming = (to, { duration }, done) => ({ timing: true, to, duration, done });
    export const makeMutable = value => {
      const heard = new Set();
      const put = next => { value = next; for (const hear of [...heard]) hear(); };
      const self = {
        get: () => value,
        heard,
        set: next => {
          running.delete(self);
          if (next?.timing !== true) return put(next);
          const from = value;
          let spent = 0;
          running.set(self, ms => {
            spent += ms;
            const at = next.duration > 0 ? Math.min(1, spent / next.duration) : 1;
            if (at === 1) running.delete(self);
            put(mix(from, next.to, at));
            if (at === 1) next.done?.(true);
          });
        },
      };
      return self;
    };
    export const useAnimatedStyle = read => ({ live: read });
    export const useAnimatedReaction = (prepare, react) => {
      const [value] = useState(() => globalThis.__flightDrag);
      useEffect(() => {
        let before = null;
        const hear = () => { const now = prepare(); react(now, before); before = now; };
        hear();
        value.heard.add(hear);
        return () => value.heard.delete(hear);
      }, []);
    };
    export const createAnimatedComponent = component => component;
    export default { View: props => createElement("view", props), createAnimatedComponent };
  `),
  "./motionDuration": stubModule(`
    export const motionDuration = ms => ms * globalThis.__flightPhone.scale;
    export const timingConfig = duration => ({ duration });
  `),
  "@/chrome/chromeReach": stubModule(
    `export const chromeReach = { get: () => globalThis.__flightPhone.reach };`,
  ),
  "expo-image": stubModule(`export const Image = "image";`),
  "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => "#eee";`),
});
const { endFlight, flights, returnFlight, startFlight } = flight;
const { FlightEnd, FlightLayer, useFlightProgress } = layer;

/** A gesture's position. */
const dragValue = (start: number) => {
  let value = start;
  const heard = new Set<() => void>();
  return {
    heard,
    get: () => value,
    set: (next: number) => {
      value = next;
      for (const hear of heard) hear();
    },
  };
};

type Rect = { left: number; top: number; right: number; bottom: number };
const row: Rect = { left: 24, top: 480, right: 72, bottom: 528 };
const page: Rect = { left: 0, top: 0, right: 384, bottom: 384 };

let tree: ReactTestRenderer;
/** Where each destination measures, by the part it is the end of. */
let places: Record<string, Rect | undefined>;
const view = (place: () => Rect | undefined) => ({
  measureInWindow: (tell: (x: number, y: number, width: number, height: number) => void) => {
    const { left, top, right, bottom } = place() ?? { left: 0, top: 0, right: 0, bottom: 0 };
    tell(left, top, right - left, bottom - top);
  },
});

const show = (screen: ReactNode) =>
  act(async () => {
    const content = createElement(Fragment, null, createElement(FlightLayer), screen);
    if (tree) tree.update(content);
    else
      tree = create(content, {
        createNodeMock: ({ props }) => {
          const testID = flat((props as { style?: unknown }).style)["testID"] as string | undefined;
          return view(() => (testID === undefined ? undefined : places[testID]));
        },
      });
  });
const end = (part: string, extra: object = {}) =>
  createElement(
    FlightEnd,
    // The mock reads which end a host view is from its style, the only prop a caller gives it.
    { flight: "artist", part, style: { testID: part } as object, ...extra },
    part,
  );

const flat = (style: unknown): Record<string, unknown> =>
  Array.isArray(style)
    ? Object.assign({}, ...style.map(flat))
    : (((style as { live?: () => object } | undefined)?.live?.() ?? style ?? {}) as Record<
        string,
        unknown
      >);
const hosts = (type: string): ReactTestInstance[] =>
  tree.root.findAll((node) => (node.type as unknown) === type);
/** The boxes the copies cover on screen now. */
const copies = (): Rect[] =>
  hosts("view").flatMap(({ props }) => {
    const style = flat(props.style);
    const moves = style["transform"] as Record<string, number>[] | undefined;
    if (moves === undefined || style["width"] === undefined) return [];
    const { translateX, translateY, scaleX, scaleY } = Object.assign({}, ...moves);
    const width = style["width"] as number;
    const height = style["height"] as number;
    const left = Math.round(translateX + (width * (1 - scaleX)) / 2);
    const top = Math.round(translateY + (height * (1 - scaleY)) / 2);
    return [
      {
        left,
        top,
        right: Math.round(left + width * scaleX),
        bottom: Math.round(top + height * scaleY),
      },
    ];
  });
/** How much of a destination's own content shows. */
const shown = (part: string): number => {
  const outer = hosts("view").find(({ props }) => flat(props.style)["testID"] === part)!;
  const inner = outer.findAll((node) => (node.type as unknown) === "view")[1]!;
  return (
    (flat(outer.props.style)["opacity"] as number) * (flat(inner.props.style)["opacity"] as number)
  );
};
const pass = (ms: number) =>
  act(async () => {
    // Those running now: one that ends may start another.
    Array.from(phone.running.values()).forEach((tick) => tick(ms));
  });
const imageLoads = () =>
  act(async () => {
    for (const { props } of hosts("image")) props.onLoad();
  });

const tap = (extra: object = {}, from: Rect | null = row) =>
  act(async () =>
    startFlight("artist", {
      ms: 600,
      parts: {
        portrait: {
          draw: { image: "file:///a" },
          from: { at: () => (from === null ? null : view(() => from)), radius: 24 },
        },
      },
      ...extra,
    }),
  );

beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  Object.assign(phone, { scale: 1, reach: 0 });
  phone.running.clear();
  places = { portrait: page, name: { left: 60, top: 40, right: 360, bottom: 72 } };
  await show(null);
});
afterEach(async () => {
  await show(null);
  await act(async () => {
    for (const key of flights.get().keys()) endFlight(key);
  });
  mock.timers.reset();
});

test("nothing is drawn while idle, nor by the tap itself", async () => {
  assert.deepEqual(hosts("view"), []);
  await tap();
  assert.deepEqual(hosts("view"), []);
  assert.equal(phone.running.size, 0);
});

test("a tapped portrait grows into the page's and hands over to it", async () => {
  await tap();
  await show(end("portrait"));
  // The page's own never shows ahead of the copy.
  assert.equal(shown("portrait"), 0);
  assert.deepEqual(copies(), [row]);
  await imageLoads();
  await pass(300);
  assert.deepEqual(copies(), [{ left: 12, top: 240, right: 228, bottom: 456 }]);
  await pass(300);
  assert.deepEqual(copies(), []);
  assert.equal(shown("portrait"), 1);
});

test("Back flies it home along the same path as the page unmounts", async () => {
  const ends: string[] = [];
  await tap({ onEnd: (at: string) => ends.push(at) });
  await show(end("portrait"));
  await imageLoads();
  await pass(600);
  await show(null);
  assert.deepEqual(copies(), [page]);
  await imageLoads();
  await pass(150);
  const back = copies();
  await pass(450);
  assert.deepEqual(copies(), []);
  assert.deepEqual(ends, ["to", "from"]);
  await tap();
  await show(end("portrait"));
  await imageLoads();
  await pass(450);
  assert.deepEqual(copies(), back);
});

test("Back in the middle turns it round where it is, in the time it took to get there", async () => {
  await tap();
  await show(end("portrait"));
  await imageLoads();
  await pass(200);
  const there = copies();
  assert.equal(there.length, 1);
  await show(null);
  assert.deepEqual(copies(), there);
  await pass(200);
  assert.deepEqual(copies(), []);
  assert.equal(flights.get().size, 0);
});

test("the same tap again on its way home goes back out from there", async () => {
  await tap();
  await show(end("portrait"));
  await imageLoads();
  await pass(300);
  await show(null);
  await pass(100);
  const there = copies();
  assert.equal(there.length, 1);
  await tap();
  await show(end("portrait"));
  assert.deepEqual(copies(), there);
  await pass(400);
  assert.deepEqual(copies(), []);
  assert.equal(shown("portrait"), 1);
});

test("a destination that moves is followed without a jump", async () => {
  await tap();
  await show(end("portrait"));
  await imageLoads();
  await pass(300);
  const there = copies();
  assert.equal(there.length, 1);
  places["portrait"] = { left: 0, top: 100, right: 384, bottom: 484 };
  const outer = hosts("view").find(({ props }) => flat(props.style)["testID"] === "portrait")!;
  await act(async () => outer.props.onLayout());
  assert.deepEqual(copies(), there);
  await pass(299);
  assert.ok(Math.abs(copies()[0]!.top - 100) <= 2);
});

test("a source out of sight hides nothing: the page's own fades in", async () => {
  for (const from of [null, { ...row, top: -20 }, { left: 24, top: 700, right: 72, bottom: 748 }]) {
    phone.reach = 150;
    await tap({ underChrome: true }, from);
    await show(end("portrait"));
    assert.deepEqual(copies(), []);
    await pass(150);
    assert.equal(shown("portrait"), 0.5);
    await pass(450);
    assert.equal(shown("portrait"), 1);
    await show(null);
  }
});

test("an image that isn't ready stays out, and never holds the parts that are", async () => {
  await tap({
    parts: {
      portrait: { draw: { image: "file:///a" }, from: { at: row } },
      name: { draw: { text: "Name" }, from: { at: { ...row, right: 120 }, size: 15 } },
    },
  });
  await show(createElement(Fragment, null, end("portrait"), end("name", { size: 26 })));
  assert.equal(copies().length, 2);
  assert.equal(phone.running.size, 0);
  await act(async () => mock.timers.tick(100));
  assert.equal(copies().length, 1);
  await pass(150);
  assert.equal(shown("portrait"), 0.5);
  assert.equal(shown("name"), 0);
});

test("a destination that comes too late opens as usual", async () => {
  await tap();
  await act(async () => mock.timers.tick(400));
  await show(end("portrait"));
  assert.equal(shown("portrait"), 1);
  assert.deepEqual(copies(), []);
});

test("with Remove animations nothing flies, out or back", async () => {
  phone.scale = 0;
  await tap();
  await show(end("portrait"));
  assert.equal(shown("portrait"), 1);
  assert.equal(flights.get().size, 0);
  phone.scale = 1;
  await show(null);
  await tap();
  await show(end("portrait"));
  await imageLoads();
  await pass(600);
  phone.scale = 0;
  await act(async () => assert.equal(returnFlight("artist"), false));
  assert.deepEqual(copies(), []);
  assert.equal(shown("portrait"), 1);
});

test("a drag leads the copies both ways, and they leave as it rests", async () => {
  const progress = dragValue(0);
  Object.assign(globalThis, { __flightDrag: progress });
  await tap({
    progress,
    parts: { portrait: { draw: { shape: "#fff" }, from: { at: row }, to: { at: page } } },
  });
  assert.equal(phone.running.size, 0);
  await act(async () => progress.set(0.5));
  assert.deepEqual(copies(), [{ left: 12, top: 240, right: 228, bottom: 456 }]);
  await act(async () => progress.set(0.2));
  assert.ok(copies()[0]!.top > 400);
  await act(async () => progress.set(1));
  assert.deepEqual(copies(), []);
  assert.equal(flights.get().size, 0);
});

test("what moves along follows the flight, and rests where its screen does without one", async () => {
  const seen: number[] = [];
  const Beside = () => {
    const progress = useFlightProgress("artist", 1);
    seen.push(progress.get());
    return null;
  };
  await show(createElement(Beside));
  assert.equal(seen.at(-1), 1);
  await show(null);
  await tap();
  await show(createElement(Fragment, null, createElement(Beside), end("portrait")));
  assert.equal(seen.at(-1), 0);
  await show(null);
  await tap();
  // A page without any end of the flight never waits for it.
  await show(createElement(Beside, { key: "alone" }));
  assert.equal(seen.at(-1), 1);
});

test("a card's flight goes back as it closes, with what it carries drawn afresh", async () => {
  const ends: string[] = [];
  let ink = "dark";
  await tap({
    onEnd: (at: string) => ends.push(at),
    parts: {
      verse: {
        draw: { node: () => createElement("verse", null, ink) },
        from: { at: row },
        to: { at: page },
      },
    },
  });
  const verse = () => tree.root.findByType("verse" as never).props.children as string;
  assert.equal(verse(), "dark");
  await pass(600);
  assert.deepEqual(copies(), []);
  ink = "light";
  await act(async () => assert.equal(returnFlight("artist"), true));
  assert.equal(verse(), "light");
  assert.deepEqual(copies(), [page]);
  await pass(600);
  assert.deepEqual(ends, ["to", "from"]);
  await act(async () => assert.equal(returnFlight("artist"), false));
});

test("only the last flights are kept to fly home", async () => {
  for (let at = 0; at < 12; at++) {
    await act(async () =>
      startFlight(`shape:${at}`, {
        ms: 100,
        parts: { bar: { draw: { shape: "#fff" }, from: { at: row }, to: { at: page } } },
      }),
    );
    await pass(100);
  }
  assert.deepEqual(
    [...flights.get().keys()],
    [4, 5, 6, 7, 8, 9, 10, 11].map((at) => `shape:${at}`),
  );
});
