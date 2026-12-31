import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useEffect } from "react";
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

test("a mix's change goes on from the last song to the first, and holds while playback does", () => {
  const mix = { startedAt: 9, beatInMs: null, periodMs: null };
  let tree!: ReactTestRenderer;
  const cover = (identity: string, order: number, props: object) =>
    createElement(
      LiquidSwap,
      { identity, order, durationMs: 390, held: true, ...props },
      createElement("text", null, identity),
    );
  act(() => {
    tree = create(cover("last", 9, {}));
  });
  try {
    const host = () => tree.root.findByType("liquid" as never);
    assert.equal(host().props.held, false, "a change without a mix never holds");
    act(() => tree.update(cover("first", 0, { mix })));
    assert.equal(host().props.direction, "left");
    assert.equal(host().props.mix, mix);
    assert.equal(host().props.held, true);
    // A skip takes the mix away and carries the same edge on to its song.
    act(() => tree.update(cover("second", 1, {})));
    assert.equal(host().props.mix, undefined);
    assert.equal(host().props.direction, "left");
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

test("a cover stays mounted as its page loses and gains the screen, and changes at once meanwhile", () => {
  // The mini player's went blank for as long as the next page took to open (#3358).
  let tree!: ReactTestRenderer;
  const mounts: string[] = [];
  const Cover = ({ name }: { name: string }) => {
    useEffect(() => void mounts.push("cover"), []);
    return createElement("text", null, name);
  };
  const mini = (identity: string, disabled: boolean) =>
    createElement(LiquidSwap, { identity, disabled }, createElement(Cover, { name: identity }));
  act(() => void (tree = create(mini("a", false))));
  try {
    act(() => tree.update(mini("a", true)));
    act(() => tree.update(mini("b", true)));
    const texts = () => tree.root.findAllByType("text" as never).map((text) => text.props.children);
    assert.deepEqual(texts(), ["b"], "nothing leaves over it");
    act(() => tree.update(mini("b", false)));
    assert.deepEqual(mounts, ["cover"]);
    act(() => tree.update(mini("c", false)));
    assert.deepEqual(texts(), ["b", "c"]);
  } finally {
    act(() => tree.unmount());
  }
});
