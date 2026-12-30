import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const phone = { scale: 1 };
Object.assign(globalThis, { __similarPath: phone });
const [{ gridTileTransition, similarName, similarPicture }] = await loadWithStubs<
  [typeof import("./similarPath.ts")]
>([import.meta.resolve("./similarPath.ts")], {
  "@/motion/motionDuration": stubModule(
    "export const layoutDuration=ms=>ms*globalThis.__similarPath.scale;export const timingConfig=duration=>({duration})",
  ),
  "react-native-reanimated": stubModule(
    "export const Easing={inOut:value=>value,cubic:1};export const withTiming=(value,config)=>({value,config})",
  ),
});

const start = { x: -122, y: 40 };
const place = (progress: number, order = 0) => {
  const { opacity, transform } = similarPicture(progress, order, start);
  return { opacity, ...Object.assign({}, ...transform) } as Record<string, number>;
};

test("a portrait starts small behind the tapped one and ends in its own place", () => {
  assert.deepEqual(place(0), { opacity: 1, translateX: -122, translateY: 40, scale: 0.72 });
  for (const order of [0, 1, 2]) {
    const end = place(1, order);
    assert.ok(Math.abs(end["translateX"]!) < 1e-9 && Math.abs(end["translateY"]!) < 1e-9);
    assert.ok(Math.abs(end["scale"]! - 1) < 1e-9);
  }
});

test("they leave one after the other, and each name waits for its portrait", () => {
  const out = [0, 1, 2].map((order) => Math.abs(place(0.4, order)["translateX"]!));
  assert.ok(out[0]! < out[1]! && out[1]! < out[2]!);
  for (const order of [0, 1, 2]) {
    assert.equal(similarName(0.7, order, start).opacity, 0);
    assert.equal(similarName(1, order, start).opacity, 1);
  }
});

test("with nowhere to come from, the tile fades in where it stands", () => {
  assert.equal(similarPicture(0, 2, null).opacity, 0);
  assert.equal(similarPicture(0.25, 2, null).opacity, 1);
  assert.equal(similarPicture(0.1, 2, null).transform[0]!.translateX, 0);
  assert.equal(similarName(0.25, 2, null).opacity, 1);
});

test("the grid moves only what is on screen, and never into another layout", () => {
  const frame = {
    windowHeight: 800,
    currentOriginX: 0,
    targetOriginX: 122,
    currentOriginY: 300,
    targetOriginY: 460,
    currentWidth: 114,
    targetWidth: 114,
    currentHeight: 150,
    targetHeight: 150,
    currentGlobalOriginY: 500,
    targetGlobalOriginY: 660,
  };
  const moves = (over: Partial<typeof frame> = {}) =>
    Object.keys(gridTileTransition({ ...frame, ...over } as never).animations);
  assert.deepEqual(moves(), ["originX", "originY"]);
  assert.equal(
    moves({ targetGlobalOriginY: 900 }).length,
    2,
    "one pushed off the bottom slides off",
  );
  assert.equal(moves({ currentGlobalOriginY: 810, targetGlobalOriginY: 970 }).length, 0);
  assert.equal(moves({ currentGlobalOriginY: -400, targetGlobalOriginY: -240 }).length, 0);
  assert.equal(moves({ currentWidth: 0 }).length, 0, "back from the search, which hid the grid");
  assert.equal(moves({ targetOriginX: 0, targetOriginY: 300 }).length, 0);
  phone.scale = 0;
  assert.equal(moves().length, 0, "Remove animations");
  phone.scale = 1;
});
