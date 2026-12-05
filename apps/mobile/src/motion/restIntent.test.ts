import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { PREFETCH_ON_REST } from "@wave/core";

import { loadWithStubs, nativeStubs } from "../perf/renderHarness.ts";

// A press's resting finger (#1603): a still finger calls `onIntent` before the lift; a finger
// that slides (a scroll) doesn't, and a scroll taking the touch afterwards undoes it.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ Press }, { heldMenuEntered, heldMenusWaiting }, { pressedElement }] = await loadWithStubs<
  [typeof import("./Press.tsx"), typeof import("./heldMenu.ts"), typeof import("./pressedRect.ts")]
>(
  [
    import.meta.resolve("./Press.tsx"),
    import.meta.resolve("./heldMenu.ts"),
    import.meta.resolve("./pressedRect.ts"),
  ],
  nativeStubs(),
);

// The rest is timed by a mocked clock that moves only when a test rests: on a busy machine a
// real one could pass the rest between a touch and its slide (#1744).
beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
afterEach(() => mock.timers.reset());

const touch = (x: number, y: number) => ({
  nativeEvent: { pageX: x, pageY: y, timestamp: 0 },
  persist: () => {},
});
const rest = () => act(() => mock.timers.tick(PREFETCH_ON_REST.restMs + 20));

const mount = async (onIntent: () => (() => void) | void) => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(
        Press,
        { onPress: () => {}, onIntent } as unknown as Parameters<typeof Press>[0],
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

test("a long press drops the screen its resting finger preloaded once its menu entered", async () => {
  let preloads = 0;
  let drops = 0;
  let menus = 0;
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(
        Press,
        {
          onPress: () => {},
          onIntent: () => {
            preloads += 1;
            return () => (drops += 1);
          },
          onLongPress: () => {
            menus += 1;
            // Opening a card reads where the press sits: this handler opens one.
            pressedElement();
          },
          preparesMenu: true,
          delayLongPress: 500,
        } as unknown as Parameters<typeof Press>[0],
        createElement("text", null, "Playlist"),
      ),
    );
  });
  const pressable = () => renderer!.root.find((node) => (node.type as unknown) === "pressable");
  try {
    await act(() => pressable().props.onTouchStart(touch(100, 100)));
    await rest();
    assert.equal(preloads, 1, "the resting finger preloads the destination");
    await act(() => mock.timers.tick(40));
    await act(() => pressable().props.onLongPress(touch(100, 100)));
    assert.equal(menus, 1, "the held row still opens its prepared menu");
    assert.equal(drops, 0, "nothing changes the screens while the menu opens");
    await act(() => pressable().props.onTouchEnd(touch(100, 100)));
    assert.equal(drops, 0, "a slow menu still drawing after the lift is left alone");
    const [held] = heldMenusWaiting();
    await act(() => heldMenuEntered(held));
    assert.equal(drops, 1, "the menu's entrance done, the preloaded destination goes");
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a row that goes away mid-hold still drops the screen it preloaded", async () => {
  let drops = 0;
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(
        Press,
        {
          onPress: () => {},
          onIntent: () => () => (drops += 1),
          onLongPress: () => void pressedElement(),
          delayLongPress: 500,
        } as unknown as Parameters<typeof Press>[0],
        createElement("text", null, "Album"),
      ),
    );
  });
  const pressable = () => renderer!.root.find((node) => (node.type as unknown) === "pressable");
  await act(() => pressable().props.onTouchStart(touch(100, 100)));
  await rest();
  await act(() => pressable().props.onLongPress(touch(100, 100)));
  assert.equal(drops, 0);
  await act(() => renderer?.unmount());
  assert.equal(drops, 1, "unmounting ends the hold");
});

test("a long press that opens no menu drops the preloaded screen at once", async () => {
  let drops = 0;
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(
        Press,
        {
          onPress: () => {},
          onIntent: () => () => (drops += 1),
          onLongPress: () => {},
          delayLongPress: 500,
        } as unknown as Parameters<typeof Press>[0],
        createElement("text", null, "Tab"),
      ),
    );
  });
  const pressable = () => renderer!.root.find((node) => (node.type as unknown) === "pressable");
  try {
    await act(() => pressable().props.onTouchStart(touch(100, 100)));
    await rest();
    await act(() => pressable().props.onLongPress(touch(100, 100)));
    assert.equal(drops, 1, "no menu to wait for");
  } finally {
    await act(() => renderer?.unmount());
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
