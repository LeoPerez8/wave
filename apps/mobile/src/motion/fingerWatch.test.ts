import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import {
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ FingerWatch }, { fingerStays }] = await loadWithStubs<
  [typeof import("./FingerWatch.tsx"), typeof import("./fingerLeft.ts")]
>([import.meta.resolve("./FingerWatch.tsx"), import.meta.resolve("./fingerLeft.ts")], {
  ...nativeStubs(),
  "react-native-reanimated": countingReanimated,
  "react-native-gesture-handler": stubModule(`
    export const GestureDetector = ({ children }) => children;
    export const useManualGesture = (config) => (globalThis.fingerWatch = config);
    export const GestureStateManager = { fail: () => globalThis.fingerFails++ };
  `),
});
const phone = globalThis as unknown as {
  fingerWatch: Record<string, (event: object) => void>;
  fingerFails: number;
};

test("a finger counts as gone once it lifts, moves off its place or loses its touch", (t) => {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  phone.fingerFails = 0;
  act(() => void create(createElement(FingerWatch, null, null)));
  const touch = (type: string, x: number, numberOfTouches = 1) =>
    phone.fingerWatch[type]!({
      handlerTag: 1,
      numberOfTouches,
      changedTouches: [{ absoluteX: x, absoluteY: 0 }],
    });
  const lands = (at: number) => {
    now = at;
    touch("onTouchesDown", 100);
    assert.equal(fingerStays(at), true);
    now += 30;
  };
  lands(1000);
  touch("onTouchesMove", 108);
  assert.equal(fingerStays(1000), true, "a finger resting trembles");
  touch("onTouchesUp", 108, 0);
  assert.equal(fingerStays(1000), false);
  lands(2000);
  touch("onTouchesMove", 120);
  assert.equal(fingerStays(2000), false, "a scroll");
  lands(3000);
  touch("onTouchesCancel", 100, 0);
  assert.equal(fingerStays(3000), false);
  assert.equal(phone.fingerFails, 2, "the gesture is let go for the next touch");
});
