import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs } from "../perf/renderHarness.ts";

// Playlist, album, artist and genre rows prepare their menu during the hold, as song rows do
// (#1645): a long press marked as only opening a menu runs hidden once the finger rests.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ CardRow, CardTile }, { menuLongPress }, { selectableRow }, overlay] = await loadWithStubs<
  [
    typeof import("../catalog/cards/CardParts.tsx"),
    typeof import("./menuLongPress.ts"),
    typeof import("../selection/selectableRow.ts"),
    typeof import("../overlay/overlay.ts"),
  ]
>(
  [
    import.meta.resolve("../catalog/cards/CardParts.tsx"),
    import.meta.resolve("./menuLongPress.ts"),
    import.meta.resolve("../selection/selectableRow.ts"),
    import.meta.resolve("../overlay/overlay.ts"),
  ],
  nativeStubs(),
);

const createNodeMock = () => ({
  measureInWindow: (done: (x: number, y: number, w: number, h: number) => void) =>
    done(0, 200, 412, 56),
});

let renderer: ReactTestRenderer | undefined;
let menus = 0;
let opens = 0;
const openMenu = () => {
  menus++;
  overlay.openOverlay({ label: "Playlist", render: () => null });
};
const open = () => void opens++;

const mount = async (element: ReturnType<typeof createElement>) => {
  await act(() => {
    renderer = create(element, { createNodeMock });
  });
};
const row = (onLongPress: (() => void) | undefined) =>
  createElement(CardRow, {
    lead: null,
    title: "Archive",
    detail: "12 songs",
    onPress: open,
    onLongPress,
  });

// Press counts the hold from the touch's timestamp against performance.now(), so the test's clock
// moves with the mocked timers: a loaded runner's real time can't shorten the hold.
let clock = 0;
beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout"] });
  clock = 1_000;
  mock.method(performance, "now", () => clock);
  menus = 0;
  opens = 0;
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
const wait = async (ms: number) => {
  await act(async () => {
    clock += ms;
    mock.timers.tick(ms);
    await Promise.resolve();
    await Promise.resolve();
  });
};

test("a row whose long press only opens a menu builds that menu hidden while the finger rests", async () => {
  await mount(row(menuLongPress(() => openMenu())));
  press().props.onTouchStart(touch(100, 220));
  await wait(45);
  assert.equal(menus, 1);
  assert.notEqual(overlay.hostCards().prepared, null);
  assert.equal(overlay.isOverlayOpen(), false);
  await act(() => press().props.onLongPress(touch(100, 220)));
  assert.equal(menus, 1);
  assert.equal(overlay.isOverlayOpen(), true);
});

test("a long press not marked as a menu still waits for the delay", async () => {
  await mount(row(openMenu));
  press().props.onTouchStart(touch(100, 220));
  await wait(45);
  assert.equal(menus, 0);
  assert.equal(overlay.hostCards().prepared, null);
});

test("a quick tap on a prepared row opens the item and leaves no menu", async () => {
  await mount(row(menuLongPress(() => openMenu())));
  const down = performance.now();
  press().props.onTouchStart(touch(100, 220, down));
  await wait(45);
  await act(() => press().props.onTouchEnd(touch(100, 220, down + 90)));
  press().props.onPress(touch(100, 220, down + 90));
  assert.equal(opens, 1);
  assert.equal(overlay.hostCards().prepared, null);
  assert.equal(overlay.isOverlayOpen(), false);
});

test("a row in a selectable list (Library playlists, albums, artists, genres) prepares its menu", async () => {
  await mount(
    createElement(CardTile, {
      width: 120,
      label: "Archive",
      ...selectableRow("archive", undefined, open, openMenu),
    } as Parameters<typeof CardTile>[0]),
  );
  press().props.onTouchStart(touch(100, 220));
  await wait(45);
  assert.equal(menus, 1);
  assert.notEqual(overlay.hostCards().prepared, null);
});

test("while the list selects, a resting finger prepares nothing", async () => {
  const selection = {
    selecting: true,
    isChecked: () => false,
    toggle: () => {},
    start: () => {},
  } as unknown as Parameters<typeof selectableRow<string>>[1];
  await mount(row(selectableRow("archive", selection, open, openMenu).onLongPress));
  press().props.onTouchStart(touch(100, 220));
  await wait(45);
  assert.equal(menus, 0);
  assert.equal(overlay.hostCards().prepared, null);
});
