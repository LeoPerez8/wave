import { installMenuPreview } from "./menuPreview.ts";
import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs } from "../perf/renderHarness.ts";

// A row whose long press only opens a menu prepares it during the hold (#1611).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ Press }, overlay] = await loadWithStubs<
  [typeof import("./Press.tsx"), typeof import("../overlay/overlay.ts")]
>(
  [import.meta.resolve("./Press.tsx"), import.meta.resolve("../overlay/overlay.ts")],
  nativeStubs(),
);

const ROW = { x: 0, y: 200, width: 412, height: 56 };
const createNodeMock = () => ({
  measureInWindow: (done: (x: number, y: number, w: number, h: number) => void) =>
    done(ROW.x, ROW.y, ROW.width, ROW.height),
});

let renderer: ReactTestRenderer | undefined;
/** A song row's press: its long press opens a menu, prepared during the hold. */
const row = (onPress: () => void) =>
  createElement(
    Press,
    { onPress, onLongPress: () => openMenu(), preparesMenu: true } as unknown as Parameters<
      typeof Press
    >[0],
    null,
  );
let menus = 0;
const openMenu = () => {
  menus++;
  overlay.openOverlay({ label: "Song", render: () => null });
};

// Press counts the hold from the touch's timestamp against performance.now(), so the test's clock
// moves with the mocked timers: a loaded runner's real time can't shorten the hold.
let clock = 0;
beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  clock = 1_000;
  mock.method(performance, "now", () => clock);
  menus = 0;
  await act(() => {
    renderer = create(
      row(() => {}),
      { createNodeMock },
    );
  });
});
afterEach(async () => {
  await act(() => renderer?.unmount());
  await act(() => overlay.dismissAllOverlays());
  mock.timers.reset();
  mock.restoreAll();
});

const press = (): ReactTestInstance =>
  renderer!.root.find((node) => (node.type as unknown) === "pressable");
const touch = (x: number, y: number, timestamp = performance.now()) => ({
  nativeEvent: { pageX: x, pageY: y, timestamp },
  persist: () => {},
});
/** Time passes on JS's timers; the anchor's measurement answers. */
const wait = async (ms: number) => {
  await act(async () => {
    clock += ms;
    mock.timers.tick(ms);
    await Promise.resolve();
    await Promise.resolve();
  });
};

test("a finger resting 40 ms runs the menu's handler hidden; the delay opens that card, run once", async () => {
  press().props.onTouchStart(touch(100, 220));
  await wait(30);
  assert.equal(menus, 0);
  await wait(15);
  assert.equal(menus, 1);
  assert.notEqual(overlay.hostCards().prepared, null);
  assert.equal(overlay.isOverlayOpen(), false);
  // Pressability's long-press timer, at the delay.
  await act(() => press().props.onLongPress(touch(100, 220)));
  assert.equal(menus, 1);
  assert.equal(overlay.hostCards().prepared, null);
  assert.equal(overlay.isOverlayOpen(), true);
});

test("a finger that slides as a scroll starts prepares nothing", async () => {
  press().props.onTouchStart(touch(100, 220));
  await wait(20);
  press().props.onTouchMove(touch(100, 240));
  await wait(40);
  assert.equal(menus, 0);
  assert.equal(overlay.hostCards().prepared, null);
});

test("a scroll taking a prepared touch drops its card", async () => {
  press().props.onTouchStart(touch(100, 220));
  await wait(45);
  assert.notEqual(overlay.hostCards().prepared, null);
  await act(() =>
    press().props.onPressOut({
      ...touch(100, 220),
      dispatchConfig: { registrationName: "onResponderTerminate" },
    }),
  );
  assert.equal(overlay.hostCards().prepared, null);
  await act(() => press().props.onLongPress(touch(100, 220)));
  assert.equal(overlay.isOverlayOpen(), false);
});

test("a lift before the delay drops the prepared card, and the tap runs", async () => {
  let taps = 0;
  await act(() => {
    renderer!.update(row(() => void taps++));
  });
  const down = performance.now();
  press().props.onTouchStart(touch(100, 220, down));
  await wait(45);
  await act(() => press().props.onTouchEnd(touch(100, 220, down + 60)));
  assert.equal(overlay.hostCards().prepared, null);
  press().props.onPress(touch(100, 220, down + 60));
  assert.equal(taps, 1);
  assert.equal(overlay.isOverlayOpen(), false);
});

test("the UI thread showing the veil opens the menu before Pressability's timer, and the lift is no tap", async () => {
  let taps = 0;
  await act(() => {
    renderer!.update(row(() => void taps++));
  });
  const down = performance.now();
  press().props.onTouchStart(touch(100, 220, down));
  await wait(45);
  const hold = overlay.hostCards().prepared?.hold;
  assert.notEqual(hold, undefined);
  await act(() => hold!.shown(down + 500, true));
  assert.equal(overlay.isOverlayOpen(), true);
  // Pressability heard the lift before its own timer fired: it calls the tap.
  press().props.onPress(touch(100, 220, down + 600));
  assert.equal(taps, 0);
  await act(() => press().props.onLongPress(touch(100, 220)));
  assert.equal(menus, 1);
});

test("finger down arms only the shell, a cancelled touch disarms it", async () => {
  const events: number[] = [];
  const uninstall = installMenuPreview(({ touchAt }) => {
    events.push(touchAt);
    return () => events.push(-1);
  });
  try {
    press().props.onTouchStart(touch(100, 220, 990));
    assert.equal(menus, 0);
    assert.deepEqual(events, [990]);
    press().props.onTouchCancel(touch(100, 220));
    assert.deepEqual(events, [990, -1]);
    await wait(120);
    assert.equal(menus, 0);
  } finally {
    uninstall();
  }
});

test("a menu handler that opens nothing withdraws the preview before the deadline", async () => {
  let armed = false;
  const uninstall = installMenuPreview(() => {
    armed = true;
    return () => {
      armed = false;
    };
  });
  try {
    await act(() =>
      renderer!.update(
        createElement(Press, {
          ...row(() => {}).props,
          onLongPress: () => {},
        }),
      ),
    );
    press().props.onTouchStart(touch(100, 220));
    assert.equal(armed, true);
    await wait(45);
    assert.equal(armed, false);
    assert.equal(overlay.isOverlayOpen(), false);
  } finally {
    uninstall();
  }
});
