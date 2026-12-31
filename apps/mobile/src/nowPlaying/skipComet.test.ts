import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { drawnStyle, flightStubs, phone } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ SkipComet }] = await loadWithStubs<[typeof import("./SkipComet.tsx")]>(
  [import.meta.resolve("./SkipComet.tsx")],
  {
    ...flightStubs,
    "react-native": stubModule(`
      export const View = "view";
      export const StyleSheet = { absoluteFill: {}, create: styles => styles };
    `),
    "react-native-reanimated": stubModule(`
      import { createElement, useState } from ${JSON.stringify(import.meta.resolve("react"))};
      export const Easing = { out: at => at, cubic: at => at };
      export const withTiming = to => to, withSequence = (first) => first;
      export const useSharedValue = initial => useState(() => {
        let value = initial;
        return { get: () => value, set: next => { value = next; } };
      })[0];
      export const useAnimatedStyle = read => ({ live: read });
      export default { View: props => createElement("trail", props) };
    `),
  },
);

let ring: ReactTestRenderer | undefined;
const hold = (movedMs: number, direction: "forward" | "back" = "forward") =>
  act(async () => {
    const comet = createElement(SkipComet, { movedMs, direction });
    if (ring) ring.update(comet);
    else ring = create(comet);
  });
const marks = () =>
  ring!.root
    .findAll((node) => (node.type as unknown) === "view" && node.props.testID === "skip-mark")
    .map((node) => drawnStyle(node.props.style)["opacity"]);
const trails = () => ring!.root.findAll((node) => (node.type as unknown) === "trail");
const turned = () =>
  (drawnStyle(trails()[0]!.props.style)["transform"] as [{ rotate: string }])[0].rotate;

afterEach(async () => {
  phone.scale = 1;
  await act(async () => ring?.unmount());
  ring = undefined;
});

test("each jump lights the next mark and runs the trail to it, round past a minute", async () => {
  await hold(5_000);
  assert.deepEqual(marks().slice(0, 3), [1, 0.2, 0.2]);
  assert.equal(turned(), "30deg");
  await hold(15_000);
  assert.deepEqual(marks().slice(0, 4), [0.7, 0.7, 1, 0.2]);
  assert.equal(turned(), "90deg");
  await hold(65_000);
  assert.deepEqual(marks(), [1, ...Array.from({ length: 11 }, () => 0.7)]);
});

test("Previous turns the other way", async () => {
  await hold(-5_000, "back");
  const root = drawnStyle(
    ring!.root.findAll((node) => (node.type as unknown) === "view")[0]!.props.style,
  );
  assert.deepEqual(root["transform"], [{ scaleX: -1 }]);
  assert.equal(turned(), "30deg");
});

test("with Remove animations the marks light with no trail", async () => {
  phone.scale = 0;
  await hold(10_000);
  assert.equal(trails().length, 0);
  assert.deepEqual(marks().slice(0, 3), [0.7, 1, 0.2]);
});
