import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs } from "../perf/renderHarness.ts";

// A long press measures the held row in the same call that runs its menu's handler, with no
// native round trip between them (#1651), and still anchors to the row as drawn at rest.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ Press }, pressed, overlay] = await loadWithStubs<
  [
    typeof import("./Press.tsx"),
    typeof import("./pressedRect.ts"),
    typeof import("../overlay/overlay.ts"),
  ]
>(
  [
    import.meta.resolve("./Press.tsx"),
    import.meta.resolve("./pressedRect.ts"),
    import.meta.resolve("../overlay/overlay.ts"),
  ],
  nativeStubs(),
);

// The row as the shadow tree draws it, sunk to 96% (the default depth) about its centre (206, 228):
// 412 by 56 at rest.
const SUNK = { x: 8.24, y: 201.12, width: 395.52, height: 53.76 };
let measures = 0;
const createNodeMock = () => ({
  measureInWindow: (done: (x: number, y: number, w: number, h: number) => void) => {
    measures++;
    done(SUNK.x, SUNK.y, SUNK.width, SUNK.height);
  },
});

let renderer: ReactTestRenderer | undefined;
let seen: ReturnType<typeof pressed.pressedRect> | "not run" = "not run";
const row = () =>
  createElement(
    Press,
    {
      onPress: () => {},
      onLongPress: () => {
        seen = pressed.pressedRect();
      },
    } as unknown as Parameters<typeof Press>[0],
    null,
  );

beforeEach(async () => {
  seen = "not run";
  measures = 0;
  await act(() => {
    renderer = create(row(), { createNodeMock });
  });
});
afterEach(async () => {
  await act(() => renderer?.unmount());
  await act(() => overlay.dismissAllOverlays());
});

const press = (): ReactTestInstance =>
  renderer!.root.find((node) => (node.type as unknown) === "pressable");
const touch = (x: number, y: number) => ({
  nativeEvent: { pageX: x, pageY: y, timestamp: performance.now() },
  persist: () => {},
});

const near = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-6, `${actual} is not ${expected}`);

test("the long press runs its handler in the same call, anchored to the row grown back from its sink", async () => {
  await act(() => {
    press().props.onTouchStart(touch(100, 220));
    press().props.onPressIn(touch(100, 220));
  });
  // No await: the handler must have run before the long press returns.
  press().props.onLongPress(touch(100, 220));
  assert.notEqual(seen, "not run");
  assert.ok(seen !== undefined && seen !== "not run");
  near(seen.left, 0);
  near(seen.top, 200);
  near(seen.right, 412);
  near(seen.bottom, 256);
  assert.equal(measures, 1);
});
