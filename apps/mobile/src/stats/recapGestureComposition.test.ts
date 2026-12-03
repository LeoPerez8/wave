import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const [{ useRecapGestures }] = await loadWithStubs<[typeof import("./recapGestures.ts")]>(
  [import.meta.resolve("./recapGestures.ts")],
  {
    "react-native-gesture-handler": stubModule(`
      export const useSimultaneousGestures = (...gestures) => ({ kind: "simultaneous", gestures });
      export const useExclusiveGestures = (...gestures) => ({ kind: "exclusive", gestures });
    `),
  },
);

test("a held Recap slide can still become a downward drag, while taps wait for both", () => {
  type Gesture = Parameters<typeof useRecapGestures>[0];
  const hold = { kind: "hold" } as unknown as Gesture;
  const drag = { kind: "drag" } as unknown as Gesture;
  const tap = { kind: "tap" } as unknown as Gesture;

  assert.deepEqual(useRecapGestures(hold, drag, tap), {
    kind: "exclusive",
    gestures: [{ kind: "simultaneous", gestures: [hold, drag] }, tap],
  });
});
