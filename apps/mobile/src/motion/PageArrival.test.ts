import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { drawnStyle, flightStubs, phone } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// A page a flight opens comes in over its list, on the flight's own first frame (#3358).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const at = (path: string) => import.meta.resolve(path);
const [{ PageArrival }, { endFlight, flightDrawn, flights, landFlight, startFlight }] =
  await loadWithStubs<[typeof import("./PageArrival.tsx"), typeof import("./flight.ts")]>(
    [at("./PageArrival.tsx"), at("./flight.ts")],
    {
      ...flightStubs,
      "expo-router": stubModule("export const useLocalSearchParams = () => ({});"),
    },
  );

let tree: ReactTestRenderer;
let renders = 0;
const Page = () => {
  renders++;
  return null;
};
const open = (animation: string, flight?: string) =>
  act(async () => {
    tree = create(
      createElement(
        PageArrival,
        { route: { params: { flight } }, animation } as never,
        createElement(Page),
      ),
    );
  });
const page = () => tree.root.findAll(({ type }) => (type as unknown) === "view")[0];
const opacity = () => drawnStyle(page()?.props.style)["opacity"];
const pass = (ms: number) =>
  act(async () => Array.from(phone.running.values()).forEach((tick) => tick(ms)));
const start = (extra: object = {}) =>
  startFlight("page:1", {
    ms: 600,
    lead: "cover",
    landWithin: 1500,
    parts: {
      cover: {
        draw: { image: "file:///a" },
        from: { at: { left: 24, top: 200, right: 72, bottom: 248 } },
      },
    },
    ...extra,
  });
const land = () =>
  landFlight("page:1", "cover", { at: { left: 24, top: 90, right: 360, bottom: 426 } });

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout"] });
  Object.assign(phone, { scale: 1, reach: 0 });
  phone.running.clear();
  renders = 0;
});
afterEach(async () => {
  await act(async () => tree.unmount());
  endFlight("page:1");
  mock.timers.reset();
});

test("the page waits unseen for its flight, then both move from the same frame, with no render", async () => {
  start();
  await open("fade", "page:1");
  assert.equal(opacity(), 0);
  await act(async () => land());
  assert.equal(phone.running.size, 0, "its picture isn't ready");
  assert.equal(opacity(), 0);
  const before = renders;
  await act(async () => flightDrawn("page:1", "cover"));
  assert.equal(phone.running.size, 2, "the copy and the page");
  await pass(150);
  assert.equal(opacity(), 0.5);
  await pass(150);
  assert.equal(opacity(), 1);
  assert.equal(renders, before);
});

test("it fades as one picture, so what both screens draw alike never dims", async () => {
  await open("fade");
  assert.equal(page()?.props.needsOffscreenAlphaCompositing, true);
});

test("a flight that can't leave gives way, and the page fades in without it", async () => {
  start();
  await open("fade", "page:1");
  await act(async () => (mock.timers.tick(100), mock.timers.tick(1)));
  assert.equal(flights.get().size, 0);
  await pass(300);
  assert.equal(opacity(), 1);
});

test("a slower page asks for longer", async () => {
  start({ takeOffWithin: 400 });
  await open("fade", "page:1");
  await act(async () => mock.timers.tick(300));
  assert.equal(flights.get().size, 1);
  assert.equal(opacity(), 0);
});

test("a page that slides in is just there", async () => {
  await open("default");
  assert.equal(page(), undefined);
});
