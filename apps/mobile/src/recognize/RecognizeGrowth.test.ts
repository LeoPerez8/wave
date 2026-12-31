import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { createElement, Fragment } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { SharedValue } from "react-native-reanimated";

import { drawnStyle, flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

// The Recognize button's bars grow into the card, which listens from the tap, and go back as it closes.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const urls = [
  import.meta.resolve("./RecognizeGrowth.tsx"),
  import.meta.resolve("../motion/FlightLayer.tsx"),
  import.meta.resolve("../motion/flight.ts"),
] as const;
const [growth, { FlightLayer }, { endFlight, flights }] = await loadWithStubs<
  [
    typeof import("./RecognizeGrowth.tsx"),
    typeof import("../motion/FlightLayer.tsx"),
    typeof import("../motion/flight.ts"),
  ]
>(urls, {
  ...flightStubs,
  ...stubImports(
    [urls[0]],
    /^react$|^@wave\/core$|motion\/(flight|FlightLayer|measureRect)$|growth$/,
    {},
  ),
  ...flightStubs,
  "react-native-reanimated": stubModule(`
    export * from ${JSON.stringify(flightStubs["react-native-reanimated"])};
    export { default } from ${JSON.stringify(flightStubs["react-native-reanimated"])};
    export const cancelAnimation = value => value.set(value.get());
    export const withDelay = (ms, timing) => ({ ...timing, duration: timing.duration + ms });
  `),
  "@/theme/useThemeColor": stubModule(
    "export const useThemeColor = names => Array.isArray(names) ? names : '#eee';",
  ),
});

const button = viewAt(() => ({ left: 312, top: 88, right: 360, bottom: 136 }));
const field = viewAt(() => ({ left: 24, top: 88, right: 360, bottom: 136 }));
const wave = { left: 40, top: 400, right: 344, bottom: 414 };
let tree: ReactTestRenderer;
let forms: SharedValue<number> | undefined;
let opened: number;

const grow = (from = { button, field }) =>
  act(async () =>
    growth.growRecognize(from, () => {
      opened++;
      forms = growth.recognizeForming();
    }),
  );
const pass = (ms: number) =>
  act(async () => {
    Array.from(phone.running.values()).forEach((tick) => tick(ms));
  });
/** The bars on screen now, by where they stand. */
const bars = () =>
  tree.root
    .findAll((node) => (node.type as unknown) === "view")
    .map(({ props }) => drawnStyle(props.style))
    .filter(({ transform, height }) => height === 30 && Array.isArray(transform))
    .map(({ transform, opacity }) => ({
      y: Math.round((transform as [object, { translateY: number }])[1].translateY + 15),
      opacity,
    }));

beforeEach(async () => {
  phone.scale = 1;
  phone.running.clear();
  opened = 0;
  forms = undefined;
  Object.assign(globalThis, {
    requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
    cancelAnimationFrame: clearTimeout,
  });
  await act(async () => {
    tree = create(createElement(FlightLayer));
  });
});
afterEach(async () => {
  await act(async () => tree.unmount());
  endFlight(growth.RECOGNIZE_FLIGHT);
});

const showCard = async () => {
  await act(async () => {
    tree.update(
      createElement(
        Fragment,
        null,
        createElement(FlightLayer),
        createElement(growth.RecognizeLanding, null),
      ),
    );
  });
  // The card is measured in the frame after it is laid out.
  await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
};

test("the card opens in the tap's own call, and forms once the bars are on their way down", async () => {
  growth.growRecognize({ button, field } as never, () => {
    opened++;
    forms = growth.recognizeForming();
  });
  assert.equal(opened, 1);
  assert.equal(growth.recognizeForming(), undefined);
  assert.equal(forms!.get(), 0);
  await pass(900);
  assert.equal(forms!.get(), 1);
});

test("closing sends the bars back to the button, from the card or from halfway", async () => {
  await act(async () => tree.unmount());
  await act(async () => {
    tree = create(createElement(FlightLayer), { createNodeMock: () => viewAt(() => wave) });
  });
  await grow();
  await showCard();
  await pass(400);
  assert.deepEqual(new Set(bars().map(({ y }) => y)), new Set([112]));
  await pass(380);
  assert.deepEqual(new Set(bars().map(({ y }) => y)), new Set([407]));
  await act(async () => growth.foldRecognize());
  await pass(500);
  assert.deepEqual(new Set(bars().map(({ y }) => y)), new Set([112]));
  await pass(400);
  assert.deepEqual(bars(), []);
  assert.equal(flights.get().size, 0);
});

test("an answer before the card has formed shows it, and nothing flies back later", async () => {
  await grow();
  await pass(100);
  await act(async () => growth.finishRecognizeGrowth(forms!));
  assert.deepEqual(bars(), []);
  await pass(140);
  assert.equal(forms!.get(), 1);
  await act(async () => growth.foldRecognize());
  assert.deepEqual(bars(), []);
});

test("with Remove animations, or no button to grow from, the card just opens", async () => {
  await grow({ button: viewAt(() => undefined), field });
  phone.scale = 0;
  await grow();
  assert.equal(opened, 2);
  assert.equal(forms, undefined);
  assert.equal(flights.get().size, 0);
});
