import type { OverlayRect } from "@wave/core";
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const react = JSON.stringify(import.meta.resolve("react"));
interface Phone {
  reduced: boolean;
  /** Where the UI thread has scrolled the page to. */
  scrolled: number[];
  /** Runs what waits for the way, as a frame does. */
  frame: () => void;
}
const phone: Phone = { reduced: false, scrolled: [], frame: () => {} };
Object.assign(globalThis, { __inView: phone });

const [{ useHourCardInView }, { StatsScrollContext }] = await loadWithStubs<
  [typeof import("./useHourCardInView.ts"), typeof import("./StatsScroll.tsx")]
>([import.meta.resolve("./useHourCardInView.ts"), import.meta.resolve("./StatsScroll.tsx")], {
  ...nativeStubs(),
  "react-native": stubModule(
    "export const Dimensions = { get: () => ({ width: 384, height: 832 }) }, Platform = { OS: 'android' }, StyleSheet = { hairlineWidth: 1, create: (all) => all };",
  ),
  "react-native-reanimated": stubModule(`
    import { useState } from ${react};
    const phone = globalThis.__inView;
    const shared = (value) => ({ get: () => value, set: (next) => { value = next; } });
    export const Easing = { out: (curve) => curve, exp: (at) => at };
    export const useAnimatedRef = () => null, useAnimatedScrollHandler = () => null;
    export const useReducedMotion = () => phone.reduced;
    export const useSharedValue = (first) => useState(() => shared(first))[0];
    export const useAnimatedReaction = (read, run) => { phone.frame = () => run(read(), null); };
    export const withTiming = (goal) => goal;
    export const scrollTo = (_ref, _x, y) => phone.scrolled.push(y);
  `),
  "@/chrome/chrome": stubModule("export const useChromeInset = () => 0;"),
  "@/chrome/chromeReach": stubModule("export const chromeReach = { get: () => 132 };"),
  "@/motion/HeldScrollLock": stubModule('export const HeldAnimatedScrollView = "scroll";'),
  "@/motion/measureRect": stubModule("export const measureRectNow = (view) => view?.rect;"),
});

const rect = (top: number, bottom: number): OverlayRect => ({ left: 0, right: 384, top, bottom });
const VIEW = rect(80, 832);
const jumps: number[] = [];
let held = false;
const page = {
  scrollRef: {
    current: { rect: VIEW, scrollTo: ({ y }: { y: number }) => jumps.push(y) },
  },
  scroll: { get: () => 200 },
  held: { get: () => held, set: (next: boolean) => (held = next) },
};
let laid = () => {};

interface Card {
  open: boolean;
  cell: number;
  height: number;
  /** The top of its room and of its square. */
  room: number;
  square: number;
}
function Opened({ room, square, ...card }: Card) {
  const onRoom = useHourCardInView({
    ...card,
    slot: () => rect(room, room + 1),
    square: () => rect(square, square + 20),
  });
  useLayoutEffect(() => {
    laid = onRoom;
  });
  return null;
}
const draw = (card: Card) =>
  createElement(StatsScrollContext, { value: page as never }, createElement(Opened, card));

let tree: ReactTestRenderer;
const show = (card: Card) =>
  act(() => {
    tree = create(draw(card));
  });
beforeEach(() => {
  Object.assign(phone, { reduced: false, scrolled: [], frame: () => {} });
  jumps.length = 0;
  held = true;
});

const LOW: Card = { open: true, cell: 67, height: 300, room: 560, square: 480 };

test("the page goes with a card that would end under the chrome, and stays for one in view", () => {
  show(LOW);
  phone.frame();
  const [y] = phone.scrolled;
  // Its foot, 860, comes to rest over the chrome, which begins at 700.
  assert.ok(y! > 200 + 160 && y! < 200 + 180, String(y));
  act(() => tree.unmount());
  phone.scrolled = [];
  show({ ...LOW, room: 340, square: 260 });
  phone.frame();
  assert.deepEqual(phone.scrolled, []);
});

test("a finger on the page takes it over, and closing scrolls nothing", () => {
  show(LOW);
  held = true;
  phone.frame();
  assert.deepEqual(phone.scrolled, []);
  held = false;
  act(() => tree.update(draw({ ...LOW, open: false })));
  phone.frame();
  assert.deepEqual(phone.scrolled, []);
});

test("another hour's longer card brings its end into view", () => {
  show({ ...LOW, room: 500, height: 120 });
  phone.frame();
  assert.deepEqual(phone.scrolled, []);
  act(() => tree.update(draw({ ...LOW, room: 500, cell: 68 })));
  phone.frame();
  assert.equal(phone.scrolled.length, 1);
});

test("with Remove animations the page is there at once, and again once the room has its height", () => {
  phone.reduced = true;
  show(LOW);
  laid();
  laid();
  assert.equal(jumps.length, 2);
  assert.equal(jumps[0], jumps[1]);
  assert.deepEqual(phone.scrolled, []);
});
