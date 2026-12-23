import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { PREFETCH_ON_REST } from "@wave/core";

import { loadWithStubs, nativeStubs } from "../perf/renderHarness.ts";

// A press's resting finger (#1603): a still finger calls `onIntent` before the lift; a finger
// that slides (a scroll) doesn't, and a scroll taking the touch afterwards undoes it.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ Press }] = await loadWithStubs<[typeof import("./Press.tsx")]>(
  [import.meta.resolve("./Press.tsx")],
  nativeStubs(),
);

// The rest is timed by a mocked clock that moves only when a test rests: on a busy machine a
// real one could pass the rest between a touch and its slide (#1744).
beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
afterEach(() => mock.timers.reset());

const touch = (x: number, y: number) => ({ nativeEvent: { pageX: x, pageY: y, timestamp: 0 } });
const rest = () => act(() => mock.timers.tick(PREFETCH_ON_REST.restMs + 20));

const mount = async (onIntent: () => (() => void) | void, onLongPress?: () => void) => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(
        Press,
        { onPress: () => {}, onIntent, onLongPress } as unknown as Parameters<typeof Press>[0],
        createElement("text", null, "Album"),
      ),
    );
  });
  const pressable = () => renderer!.root.find((node) => (node.type as unknown) === "pressable");
  return { pressable, unmount: () => act(() => renderer!.unmount()) };
};

test("a finger resting still on a press starts its intent before the lift", async () => {
  let intents = 0;
  let undone = 0;
  const press = await mount(() => {
    intents += 1;
    return () => (undone += 1);
  });
  try {
    await act(() => press.pressable().props.onTouchStart(touch(100, 100)));
    await act(() => press.pressable().props.onTouchMove(touch(103, 102)));
    await rest();
    assert.equal(intents, 1);
    await act(() => press.pressable().props.onTouchEnd(touch(103, 102)));
    assert.equal(undone, 0, "the tap's push adopts what the rest built");
  } finally {
    await press.unmount();
  }
});

test("a finger that slides away, or lifts first, starts nothing", async () => {
  let intents = 0;
  const press = await mount(() => {
    intents += 1;
  });
  try {
    await act(() => press.pressable().props.onTouchStart(touch(100, 100)));
    await act(() =>
      press.pressable().props.onTouchMove(touch(100, 100 + PREFETCH_ON_REST.slopDp * 2)),
    );
    await rest();
    await act(() => press.pressable().props.onTouchStart(touch(100, 100)));
    await act(() => press.pressable().props.onTouchEnd(touch(100, 100)));
    await rest();
    assert.equal(intents, 0);
  } finally {
    await press.unmount();
  }
});

test("a long press drops its preloaded route before opening the menu, only once", async () => {
  const events: string[] = [];
  const press = await mount(
    () => {
      events.push("preload");
      return () => events.push("drop");
    },
    () => {
      events.push("menu");
    },
  );
  try {
    const event = { ...touch(100, 100), persist: () => {} };
    await act(() => press.pressable().props.onTouchStart(event));
    await rest();
    await act(() => press.pressable().props.onLongPress(event));
    await act(() => press.pressable().props.onTouchEnd(event));
    assert.deepEqual(events, ["preload", "drop", "menu"]);
  } finally {
    await press.unmount();
  }
});

test("a scroll taking the touch after the rest undoes its intent", async () => {
  let undone = 0;
  const press = await mount(() => () => (undone += 1));
  try {
    await act(() => press.pressable().props.onTouchStart(touch(100, 100)));
    await rest();
    await act(() =>
      press.pressable().props.onPressOut({
        nativeEvent: {},
        dispatchConfig: { registrationName: "onResponderTerminate" },
      }),
    );
    await act(() => press.pressable().props.onTouchCancel(touch(100, 140)));
    assert.equal(undone, 1);
  } finally {
    await press.unmount();
  }
});

test("a browser's touch, which says where it is on its touches alone, still moves off the press", async () => {
  let intents = 0;
  const press = await mount(() => {
    intents += 1;
  });
  const browser = (x: number, y: number) => ({
    nativeEvent: { touches: [{ pageX: x, pageY: y }], changedTouches: [], timestamp: 0 },
  });
  try {
    await act(() => press.pressable().props.onTouchStart(browser(100, 100)));
    await act(() => press.pressable().props.onTouchMove(browser(160, 100)));
    await rest();
    assert.equal(intents, 0);
  } finally {
    await press.unmount();
  }
});
