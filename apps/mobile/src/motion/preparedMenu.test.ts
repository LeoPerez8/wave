import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs } from "../perf/renderHarness.ts";

// A row whose long press only opens a menu prepares it during the hold (#1611).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ Press }, overlay, menuVeil] = await loadWithStubs<
  [
    typeof import("./Press.tsx"),
    typeof import("../overlay/overlay.ts"),
    typeof import("../overlay/menuVeil.ts"),
  ]
>(
  [
    import.meta.resolve("./Press.tsx"),
    import.meta.resolve("../overlay/overlay.ts"),
    import.meta.resolve("../overlay/menuVeil.ts"),
  ],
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

beforeEach(async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  menus = 0;
  await act(() => {
    renderer = create(
      row(() => {}),
      { createNodeMock },
    );
  });
});
afterEach(async () => {
  menuVeil.setMenuVeilHost(null);
  await act(() => renderer?.unmount());
  await act(() => overlay.dismissAllOverlays());
  mock.timers.reset();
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

// The host's veil, armed from the press as the finger goes down (#1648).

/** A host's veil that records what the press asks of it. */
const veilHost = () => {
  const seen = {
    arms: [] as import("../overlay/menuVeil.ts").MenuVeilArm[],
    hides: 0,
    shows: 0,
  };
  menuVeil.setMenuVeilHost({
    arm: (arm) => void seen.arms.push(arm),
    hide: () => void seen.hides++,
    show: () => void seen.shows++,
  });
  return seen;
};

test("a finger down on a row arms the veil with the touch's time, the delay and the row", async () => {
  const veil = veilHost();
  const down = performance.now() - 5;
  press().props.onTouchStart(touch(100, 220, down));
  await wait(0);
  assert.equal(veil.arms.length, 1);
  const [arm] = veil.arms;
  assert.equal(arm!.touchAt, down);
  assert.ok(arm!.delayMs > 0);
  assert.deepEqual(arm!.rect, { left: 0, top: 200, right: 412, bottom: 256 });
  // Nothing acts on finger down: no handler, no card.
  assert.equal(menus, 0);
  assert.equal(overlay.hostCards().prepared, null);
});

test("a lift before the delay or a slide calls the armed veil off", async () => {
  const veil = veilHost();
  const down = performance.now();
  press().props.onTouchStart(touch(100, 220, down));
  await wait(10);
  await act(() => press().props.onTouchEnd(touch(100, 220, down + 30)));
  assert.equal(veil.hides, 1);
  press().props.onTouchStart(touch(100, 220));
  await wait(10);
  press().props.onTouchMove(touch(100, 260));
  assert.equal(veil.hides, 2);
});

test("a veil shown before the handler ran opens nothing; Pressability's timer then opens the menu", async () => {
  const veil = veilHost();
  const down = performance.now();
  press().props.onTouchStart(touch(100, 220, down));
  await wait(0);
  await act(() => veil.arms[0]!.shown(down + 110));
  assert.equal(menus, 0);
  assert.equal(overlay.isOverlayOpen(), false);
  await wait(45);
  await act(() => press().props.onLongPress(touch(100, 220)));
  await wait(0);
  assert.equal(menus, 1);
  assert.equal(overlay.isOverlayOpen(), true);
});

test("a veil shown after the handler prepared the menu opens it, with the veil taken over", async () => {
  const veil = veilHost();
  const down = performance.now();
  press().props.onTouchStart(touch(100, 220, down));
  await wait(45);
  assert.notEqual(overlay.hostCards().prepared, null);
  await act(() => veil.arms[0]!.shown(down + 110));
  assert.equal(overlay.isOverlayOpen(), true);
  assert.equal(menus, 1);
});

test("a hold whose long press opens nothing takes its veil away", async () => {
  await act(() => {
    renderer!.update(
      createElement(
        Press,
        { onPress: () => {}, onLongPress: () => {}, preparesMenu: true } as unknown as Parameters<
          typeof Press
        >[0],
        null,
      ),
    );
  });
  const veil = veilHost();
  const down = performance.now();
  press().props.onTouchStart(touch(100, 220, down));
  await wait(45);
  await act(() => veil.arms[0]!.shown(down + 110));
  await wait(0);
  assert.ok(veil.hides >= 1);
});

test("a tile or playlist row whose menu isn't prepared arms the veil too, and a lift or slide calls it off", async () => {
  await act(() => {
    renderer!.update(
      createElement(
        Press,
        { onPress: () => {}, onLongPress: () => openMenu(), longPressMenu: true } as unknown as Parameters<
          typeof Press
        >[0],
        null,
      ),
    );
  });
  const veil = veilHost();
  const down = performance.now();
  press().props.onTouchStart(touch(100, 220, down));
  await wait(0);
  assert.equal(veil.arms.length, 1);
  assert.deepEqual(veil.arms[0]!.rect, { left: 0, top: 200, right: 412, bottom: 256 });
  assert.equal(menus, 0);
  await act(() => press().props.onTouchEnd(touch(100, 220, down + 30)));
  assert.equal(veil.hides, 1);
  press().props.onTouchStart(touch(100, 220));
  await wait(0);
  press().props.onTouchMove(touch(100, 260));
  assert.equal(veil.hides, 2);
});

/** A Home tile's press: its long press opens a menu that isn't prepared during the hold. */
const tile = (onPress: () => void) =>
  createElement(
    Press,
    { onPress, onLongPress: () => openMenu(), longPressMenu: true } as unknown as Parameters<
      typeof Press
    >[0],
    null,
  );

test("a tile's menu opens as the UI thread shows its veil, not a frame later on Pressability's timer", async () => {
  let taps = 0;
  await act(() => {
    renderer!.update(tile(() => void taps++));
  });
  const veil = veilHost();
  const down = performance.now();
  press().props.onTouchStart(touch(100, 220, down));
  await wait(0);
  const delay = veil.arms[0]!.delayMs;
  await act(() => veil.arms[0]!.shown(down + delay));
  await wait(0);
  assert.equal(menus, 1);
  assert.equal(overlay.isOverlayOpen(), true);
  // Pressability's own timer comes after: it opens nothing more, and the veil stays with the card.
  await act(() => press().props.onLongPress(touch(100, 220)));
  await wait(0);
  assert.equal(menus, 1);
  assert.equal(veil.hides, 0);
  // Pressability heard the lift, made after the delay, before its timer fired: no tap.
  press().props.onPress(touch(100, 220, down + delay + 100));
  assert.equal(taps, 0);
  assert.equal(overlay.isOverlayOpen(), true);
});

test("a tile lifted before its delay but heard after its veil showed runs its tap, and its menu goes", async () => {
  let taps = 0;
  await act(() => {
    renderer!.update(tile(() => void taps++));
  });
  const veil = veilHost();
  const down = performance.now();
  press().props.onTouchStart(touch(100, 220, down));
  await wait(0);
  const delay = veil.arms[0]!.delayMs;
  await act(() => veil.arms[0]!.shown(down + delay));
  await wait(0);
  assert.equal(menus, 1);
  await act(() => press().props.onPress(touch(100, 220, down + delay - 20)));
  await wait(300);
  assert.equal(taps, 1);
  assert.equal(overlay.isOverlayOpen(), false);
});
