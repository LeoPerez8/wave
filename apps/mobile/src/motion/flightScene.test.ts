import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import { flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [
  { FlightStage, landedInSight, samePlace, startSceneFlight, useSceneProgress },
  { FlightLayer },
  { endFlight, flights, landFlight, leaveFlight },
] = await loadWithStubs<
  [
    typeof import("./flightScene.tsx"),
    typeof import("./FlightLayer.tsx"),
    typeof import("./flight.ts"),
  ]
>(
  ["./flightScene.tsx", "./FlightLayer.tsx", "./flight.ts"].map((path) =>
    import.meta.resolve(path),
  ) as never,
  {
    ...flightStubs,
    "expo-router": stubModule("export const useLocalSearchParams = () => ({});"),
  },
);

const row = { left: 24, top: 480, right: 72, bottom: 528 };
let stands = true;
const start = () =>
  startSceneFlight("genre:rock", {
    ms: 600,
    still: () => stands,
    draw: () => createElement(Dot),
    parts: { name: { draw: { text: "Rock" }, from: { at: row, size: 13 } } },
  });
function Dot() {
  return createElement("dot", { at: useSceneProgress().get() });
}
const stage = (key: string) => flights.get().get(key)?.stage;
const pass = (ms: number) =>
  act(async () => {
    for (const run of phone.running.values()) run(ms);
  });
const mountPage = async (key: string) => {
  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(
      createElement(
        "app",
        null,
        createElement(FlightStage, { flight: key }),
        createElement(FlightLayer),
      ),
      { createNodeMock: () => viewAt(() => ({ left: 0, top: 0, right: 384, bottom: 832 })) },
    );
  });
  return tree;
};

beforeEach(() => {
  phone.scale = 1;
  stands = true;
  for (const key of flights.get().keys()) endFlight(key);
});

test("a scene covers the window, follows the flight and goes once the page is there", async () => {
  const key = start()!;
  const tree = await mountPage(key);
  assert.equal(stage(key), "flying");
  assert.equal(tree.root.findAllByType("dot" as never).length, 1);
  await pass(600);
  assert.equal(stage(key), "resting");
  assert.equal(tree.root.findAllByType("dot" as never).length, 0);
  await act(async () => tree.unmount());
});

test("Back half way turns it round from where it is", async () => {
  const key = start()!;
  const tree = await mountPage(key);
  await pass(300);
  await act(async () => leaveFlight(key));
  const flight = flights.get().get(key)!;
  assert.equal(flight.towards, "from");
  assert.equal(flight.progress.get(), 0.5);
  await pass(300);
  assert.equal(stage(key), undefined);
  await act(async () => tree.unmount());
});

test("a source that moved while away gets nothing back: words and scene stay with the page", async () => {
  const key = start()!;
  landFlight(key, "name", { at: { left: 60, top: 40, right: 200, bottom: 72 }, size: 26 });
  const tree = await mountPage(key);
  await pass(600);
  stands = false;
  await act(async () => leaveFlight(key));
  assert.equal(stage(key), undefined);
  await act(async () => tree.unmount());
});

test("a source out of place at the tap, or Remove animations, starts nothing", () => {
  stands = false;
  assert.equal(start(), undefined);
  stands = true;
  phone.scale = 0;
  assert.equal(start(), undefined);
});

test("a destination scrolled out of the window isn't flown back from", () => {
  const key = start()!;
  assert.equal(landedInSight(key, "name"), true);
  landFlight(key, "name", { at: { left: 60, top: -90, right: 200, bottom: -58 }, size: 26 });
  assert.equal(landedInSight(key, "name"), false);
  assert.equal(samePlace({ ...row, top: 480.5 }, row), true);
  assert.equal(samePlace({ ...row, top: 460 }, row), false);
  assert.equal(samePlace(undefined, row), false);
});
