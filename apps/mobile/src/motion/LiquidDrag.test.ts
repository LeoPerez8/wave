import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import type { DragProps } from "./LiquidDrag.tsx";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ LiquidDrag }] = await loadWithStubs<[typeof import("./LiquidDrag.android.tsx")]>(
  [import.meta.resolve("./LiquidDrag.android.tsx")],
  {
    ...nativeStubs(),
    "./Liquid": stubModule("export const ORBIT_DURATION = 630;"),
    "./LiquidHost.android": stubModule('export const LiquidHost = "liquid";'),
    "react-native-reanimated": stubModule(
      "export const createAnimatedComponent = (type) => type; export const useAnimatedProps = () => ({});",
    ),
  },
);

test("the page in place is told by its own id, which it keeps from beside to in place", () => {
  let tree!: ReactTestRenderer;
  const text = (name: string) => createElement("text", null, name);
  const at = (page: number, [before, current, after]: readonly (string | undefined)[]) =>
    createElement(LiquidDrag, {
      page,
      slot: page,
      before: before && text(before),
      after: after && text(after),
      children: text(current!),
    } as unknown as DragProps);
  const pages = () =>
    tree.root
      .findByType("liquid" as never)
      .findAllByType("view" as never)
      .map((view) => ({
        id: view.props.nativeID,
        touched: view.props.pointerEvents === "auto",
        shows: view.findAllByType("text" as never)[0]?.props.children,
      }));
  act(() => void (tree = create(at(0, [undefined, "mine", "eva"]))));
  try {
    assert.deepEqual(pages(), [
      { id: "liquid-page:-1", touched: false, shows: undefined },
      { id: "liquid-page:0", touched: true, shows: "mine" },
      { id: "liquid-page:1", touched: false, shows: "eva" },
    ]);
    act(() => tree.update(at(1, ["mine", "eva", undefined])));
    assert.deepEqual(pages(), [
      { id: "liquid-page:0", touched: false, shows: "mine" },
      { id: "liquid-page:1", touched: true, shows: "eva" },
      { id: "liquid-page:2", touched: false, shows: undefined },
    ]);
    assert.equal(tree.root.findByType("liquid" as never).props.page, 1);
  } finally {
    act(() => tree.unmount());
  }
});
