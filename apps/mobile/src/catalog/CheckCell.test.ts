import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import { iconStubs, loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ CheckCell, CheckSpace, TileCheck, useCheck }] = await loadWithStubs<
  [typeof import("./CheckCell.tsx")]
>([import.meta.resolve("./CheckCell.tsx")], {
  ...nativeStubs(),
  "@/motion/MotionSwap": stubModule(`
      import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
      export const MotionSwap = props => createElement("swap", props, props.children);
    `),
  ...iconStubs({ IconCircle: "ring", IconCircleCheckFilled: "checked" }),
});

/** The UI thread has drawn the checks' move to its end. */
const checksLand = () =>
  (globalThis as { __waveTimingDone?: (finished: boolean) => void }).__waveTimingDone?.(true);

type Props = { checked: boolean | undefined; owner: string };
const Row = ({ checked, owner }: Props) => {
  const check = useCheck(checked, owner);
  return check === undefined ? null : createElement(CheckSpace, { check });
};
const Tile = ({ checked, owner }: Props) => {
  const check = useCheck(checked, owner);
  return check === undefined ? null : createElement(TileCheck, { check });
};

test("row and tile checks fade in the same cell when one is checked", async () => {
  let tree!: ReturnType<typeof create>;
  const swap = () => tree.root.findByType("swap" as never);
  await act(() => {
    tree = create(createElement(CheckCell, { checked: false, owner: "a" }));
  });
  try {
    assert.equal(swap().props.swapKey, "unchecked");
    await act(() => tree.update(createElement(CheckCell, { checked: true, owner: "a" })));
    assert.equal(swap().props.swapKey, "checked");
    assert.equal(swap().props.owner, "a");
    assert.equal(swap().findAllByType("checked" as never).length, 1);
    await act(() => tree.update(createElement(Tile, { checked: false, owner: "a" })));
    assert.equal(swap().props.swapKey, "unchecked");
  } finally {
    await act(() => tree.unmount());
  }
});

for (const Marked of [Row, Tile])
  test(`a ${Marked.name.toLowerCase()} has no check outside selection, and it leaves as it last stood`, async () => {
    let tree!: ReturnType<typeof create>;
    const show = (checked: boolean | undefined, owner = "a") =>
      act(() => tree.update(createElement(Marked, { checked, owner })));
    await act(() => {
      tree = create(createElement(Marked, { checked: undefined, owner: "a" }));
    });
    try {
      assert.equal(tree.toJSON(), null);
      await show(true);
      await show(undefined);
      assert.equal(tree.root.findAllByType("checked" as never).length, 1);
      await act(checksLand);
      assert.equal(tree.toJSON(), null);
      await show(true);
      await show(undefined, "b");
      assert.equal(tree.toJSON(), null, "another row's check doesn't linger in a recycled cell");
    } finally {
      await act(() => tree.unmount());
      // The clock is the whole app's: its move ends before the next test's begins.
      checksLand();
    }
  });
