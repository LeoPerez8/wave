import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ LiquidSwap }] = await loadWithStubs<[typeof import("./Liquid.tsx")]>(
  [import.meta.resolve("./Liquid.tsx")],
  { ...nativeStubs(), "./LiquidHost": stubModule('export const LiquidHost="liquid";') },
);

test("refresh brings the grid up and Undo returns it from above", () => {
  let tree!: ReactTestRenderer;
  const grid = (id: string, undo = false) =>
    createElement(
      LiquidSwap,
      {
        identity: id,
        vertical: true,
        undo,
      },
      createElement("text", null, id),
    );
  act(() => {
    tree = create(grid("first"));
  });
  try {
    act(() => tree.update(grid("new")));
    const host = () => tree.root.findByType("liquid" as never);
    assert.equal(host().props.durationMs, 700);
    assert.equal(host().props.direction, "up");
    const old = tree.root.findAllByType("view" as never)[0]!;
    assert.equal(old.props.pointerEvents, "none");
    assert.equal(old.props.importantForAccessibility, "no-hide-descendants");
    act(() => tree.update(grid("first", true)));
    assert.equal(host().props.direction, "down");
  } finally {
    act(() => tree.unmount());
  }
});

test("a player cover trades across a directional boundary at its requested duration", () => {
  let tree!: ReactTestRenderer;
  const cover = (identity: string, order: number) =>
    createElement(
      LiquidSwap,
      { identity, order, durationMs: 390, fill: true },
      createElement("text", null, identity),
    );
  act(() => {
    tree = create(cover("first", 1));
  });
  try {
    act(() => tree.update(cover("next", 2)));
    const host = () => tree.root.findByType("liquid" as never);
    assert.equal(host().props.durationMs, 390);
    assert.equal(host().props.direction, "left");
    const current = tree.root.findAllByType("view" as never).at(-1);
    assert.deepEqual(
      current?.props.style,
      { flex: 1 },
      "the current artwork fills the Liquid host's measured height",
    );
    act(() => tree.update(cover("first", 1)));
    assert.equal(host().props.durationMs, 390);
    assert.equal(host().props.direction, "right");
  } finally {
    act(() => tree.unmount());
  }
});

test("fill is opt-in and fills the native host, both layers, and the outgoing frame", () => {
  let tree!: ReactTestRenderer;
  const render = (identity: string) =>
    createElement(LiquidSwap, { identity, fill: true }, createElement("text", null, identity));
  act(() => {
    tree = create(render("first"));
  });
  try {
    act(() => tree.update(render("second")));
    const host = tree.root.findByType("liquid" as never);
    assert.deepEqual(host.props.style, { flex: 1 }, "the native host gets measured height");
    const views = tree.root.findAllByType("view" as never);
    assert.deepEqual(views[0]?.props.style, {
      position: "absolute",
      left: 0,
      right: 0,
      top: 0,
      bottom: 0,
    });
    assert.deepEqual(views[1]?.props.style, { flex: 1 }, "the current layer fills the host");
  } finally {
    act(() => tree.unmount());
  }
});

test("ordinary consumers keep their natural size inside the liquid host", () => {
  let tree!: ReactTestRenderer;
  const render = (identity: string) =>
    createElement(LiquidSwap, { identity }, createElement("text", null, identity));
  act(() => {
    tree = create(render("first"));
  });
  try {
    act(() => tree.update(render("second")));
    assert.equal(tree.root.findByType("liquid" as never).props.style, undefined);
    assert.equal(tree.root.findAllByType("view" as never)[0]?.props.style.bottom, undefined);
    assert.equal(tree.root.findAllByType("view" as never)[1]?.props.style, undefined);
  } finally {
    act(() => tree.unmount());
  }
});

test("skipping back mid-reveal reverses the mini cover without a page number", () => {
  let tree!: ReactTestRenderer;
  const cover = (identity: string) =>
    createElement(LiquidSwap, { identity, subtle: true }, createElement("text", null, identity));
  act(() => {
    tree = create(cover("A"));
  });
  try {
    act(() => tree.update(cover("B")));
    act(() => tree.update(cover("A")));
    assert.equal(tree.root.findByType("liquid" as never).props.direction, "right");
  } finally {
    act(() => tree.unmount());
  }
});

test("a rapid second change retargets the moving edge, and ignores the first completion", () => {
  let tree!: ReactTestRenderer;
  const render = (id: string, order: number, caption: string) =>
    createElement(
      LiquidSwap,
      {
        identity: id,
        order,
      },
      createElement("text", null, caption),
    );
  const host = () => tree.root.findByType("liquid" as never);
  const labels = () => tree.root.findAllByType("text" as never).map((node) => node.children[0]);
  act(() => {
    tree = create(render("a", 1, "A"));
  });
  try {
    assert.deepEqual(labels(), ["A"]);
    act(() => tree.update(render("a", 1, "Updated")));
    assert.deepEqual(labels(), ["Updated"]);
    act(() => tree.update(render("b", 2, "B")));
    assert.deepEqual(labels(), ["Updated", "B"]);
    assert.equal(host().props.durationMs, 630);
    assert.equal(host().props.direction, "left");
    const first = host().props.sequence;
    act(() => tree.update(render("c", 0, "C")));
    assert.deepEqual(labels(), ["Updated", "C"]);
    assert.equal(host().props.direction, "left");
    const finish = (sequence: number) =>
      act(() => host().props.onSettled({ nativeEvent: { sequence } }));
    finish(first);
    assert.deepEqual(labels(), ["Updated", "C"]);
    finish(host().props.sequence);
    assert.deepEqual(labels(), ["C"]);
  } finally {
    act(() => tree.unmount());
  }
});
