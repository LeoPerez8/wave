import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement, type ReactElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { DjOpenedTile, DjTileKey } from "@wave/core";

import {
  animationCounts,
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  resetAnimationCounts,
  resetTimedAnimations,
  stubModule,
  timedAnimations,
} from "../perf/renderHarness.ts";

const phone = { reduced: false };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __similarOut: phone });
const [{ DjGrid }, { SimilarName, SimilarPicture }] = await loadWithStubs<
  [typeof import("./DjGrid.tsx"), typeof import("./SimilarOut.tsx")]
>(["./DjGrid.tsx", "./SimilarOut.tsx"].map((path) => import.meta.resolve(path)) as never, {
  ...nativeStubs(),
  "react-native-reanimated": stubModule(`
    export * from "${countingReanimated}";
    export {default} from "${countingReanimated}";
    export const useReducedMotion=()=>globalThis.__similarOut.reduced;
  `),
  "@/components/StagedSections": stubModule("export const StagedSections=({children})=>children;"),
  "@/catalog/grid": stubModule("export const CELL=8;"),
});

/** Three across, 100 apart, as the grid lays them out; [scrolled] moves all of them. */
const window = { order: [] as string[], scrolled: 0, measured: true };
const nameOf = (element: ReactElement): string => {
  const { name, children } = element.props as { name?: string; children: ReactElement };
  return name ?? nameOf(children);
};
const createNodeMock = (element: ReactElement) => ({
  measureInWindow(answer: (x: number, y: number, width: number, height: number) => void) {
    const at = window.order.indexOf(nameOf(element));
    if (!window.measured || at < 0) answer(0, 0, 0, 0);
    else answer((at % 3) * 100, Math.floor(at / 3) * 150 - window.scrolled, 90, 140);
  },
});

const cell = (name: string) =>
  createElement(
    "tile",
    { key: name, name },
    createElement(SimilarPicture, null as never, createElement("picture", { of: name })),
    createElement(SimilarName, null as never, createElement("name", {})),
  );
const from = (of: string, order: number, depth = 1): DjOpenedTile => ({
  of: of as DjTileKey,
  order,
  depth,
});
const grid = (names: string[], opened: Record<string, DjOpenedTile> = {}, active = true) => {
  window.order = names;
  const props = {
    width: 360,
    estimate: 50,
    loading: false,
    accent: "#000",
    active,
    appended: undefined,
    opened: new Map(Object.entries(opened)),
    children: names.map(cell),
  };
  return createElement(DjGrid, props);
};

let tree!: ReactTestRenderer;
const open = (element: ReturnType<typeof grid>) =>
  act(() => {
    tree = create(element, { createNodeMock });
  });
const draw = (element: ReturnType<typeof grid>) => act(() => tree.update(element));
/** Where [name]'s portrait stands from its own place, or undefined in a tile that never moves. */
const offset = (name: string) => {
  const parent = tree.root.findByProps({ of: name }).parent!;
  const [x, y] = (parent.props.style?.transform ?? []) as [
    { translateX: number }?,
    { translateY: number }?,
  ];
  return x && y && [x.translateX, y.translateY];
};
const names = () => tree.root.findAllByType("tile" as never).map((tile) => tile.props.name);

beforeEach(() => {
  phone.reduced = false;
  window.scrolled = 0;
  window.measured = true;
  resetAnimationCounts();
  resetTimedAnimations();
});

test("newcomers leave from behind the tapped tile; the rest cost no animation", () => {
  open(grid(["A", "B", "C"]));
  assert.deepEqual(animationCounts(), { sharedValues: 0, animatedStyles: 0 });
  draw(grid(["A", "x", "y", "z", "B", "C"], { x: from("A", 0), y: from("A", 1), z: from("A", 2) }));
  // The stub's timing lands at once, so what is left to see is that each ran, once.
  assert.equal(timedAnimations(), 3);
  assert.deepEqual(names(), ["A", "x", "y", "z", "B", "C"]);
  assert.equal(offset("B"), undefined);
  assert.notEqual(offset("x"), undefined);
  draw(grid(["A", "x", "y", "z", "B", "C"], { x: from("A", 0), y: from("A", 1), z: from("A", 2) }));
  assert.equal(timedAnimations(), 3, "drawn again, they don't leave again");
  act(() => tree.unmount());
});

test("a tap on one still coming out opens its own, under it, and keeps those on their way", () => {
  open(grid(["A", "B"]));
  draw(grid(["A", "x", "B"], { x: from("A", 0) }));
  const x = tree.root.findByProps({ of: "x" });
  draw(grid(["A", "x", "w", "B"], { x: from("A", 0), w: from("x", 0, 2) }));
  assert.equal(tree.root.findByProps({ of: "x" }), x);
  assert.equal(timedAnimations(), 2);
  const layers = tree.root
    .findAll((node) => typeof node.type === "string" && node.props.style?.zIndex !== undefined)
    .map((node) => node.props.style.zIndex);
  assert.deepEqual(layers, [-1, -2]);
  act(() => tree.unmount());
});

test("a held place fades in and out, and the artist that takes it comes out", () => {
  open(grid(["A", "B"]));
  draw(grid(["A", "placeholder:A:0", "B"]));
  const held = () =>
    tree.root.findAll(
      (node) => typeof node.type === "string" && typeof node.props.exiting === "function",
    );
  assert.equal(held().length, 1);
  assert.equal(typeof held()[0]!.props.entering, "function");
  draw(grid(["A", "x", "B"], { x: from("A", 0) }));
  assert.equal(held().length, 0);
  assert.equal(timedAnimations(), 1);
  act(() => tree.unmount());
});

test("nothing comes out on a grid's first draw, with Remove animations or under another screen", () => {
  const opened = { x: from("A", 0) };
  open(grid(["A", "x", "B"], opened));
  assert.equal(timedAnimations(), 0);
  act(() => tree.unmount());
  for (const [reduced, active] of [
    [true, true],
    [false, false],
  ] as const) {
    phone.reduced = reduced;
    open(grid(["A", "B"], {}, active));
    draw(grid(["A", "x", "B"], opened, active));
    assert.equal(timedAnimations(), 0);
    assert.deepEqual(offset("x"), [0, 0]);
    act(() => tree.unmount());
  }
});

test("off screen it is simply there, and unmeasured it fades", () => {
  window.scrolled = 5000;
  open(grid(["A", "B"]));
  draw(grid(["A", "x", "B"], { x: from("A", 0) }));
  assert.equal(timedAnimations(), 0);
  act(() => tree.unmount());
  window.scrolled = 0;
  window.measured = false;
  open(grid(["A", "B"]));
  draw(grid(["A", "x", "B"], { x: from("A", 0) }));
  assert.equal(timedAnimations(), 1);
  assert.deepEqual(offset("x"), [0, 0]);
  act(() => tree.unmount());
});
