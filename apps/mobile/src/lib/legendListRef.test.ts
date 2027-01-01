import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, createRef, useImperativeHandle, type Ref } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { LegendListRef } from "@legendapp/list/react-native";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const phone = { fontScale: 1, width: 411, first: 0, length: 41, calls: [] as string[] };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __listPhone: phone });

const [{ useLegendListRef }] = await loadWithStubs<[typeof import("./legendListRef.ts")]>(
  [import.meta.resolve("./legendListRef.ts")],
  {
    "react-native": stubModule(
      `export const useWindowDimensions = () => ({ ...globalThis.__listPhone });`,
    ),
  },
);

const handle = {
  getState: () => ({ start: phone.first, data: Array(phone.length) }),
  clearCaches: () => void phone.calls.push("sizes forgotten"),
  scrollToIndex: ({ index }: { index: number }) => {
    phone.calls.push(`at row ${index}`);
    return Promise.resolve();
  },
} as unknown as LegendListRef;
function Rows({ ref }: { ref?: Ref<LegendListRef> }) {
  useImperativeHandle(ref, () => handle, []);
  return null;
}
const outer = createRef<LegendListRef>();
function Screen() {
  return createElement(Rows, { ref: useLegendListRef(outer) });
}

test("a new text or display size makes a list size its rows again, keeping its place", () => {
  let tree!: ReactTestRenderer;
  act(() => void (tree = create(createElement(Screen))));
  const redraw = () => act(() => tree.update(createElement(Screen)));
  redraw();
  assert.equal(outer.current, handle, "the screen's own ref still reaches the list");
  assert.deepEqual(phone.calls, []);

  phone.fontScale = 1.3;
  redraw();
  assert.deepEqual(phone.calls, ["sizes forgotten"], "at the top the head stays in sight");

  phone.first = 40;
  phone.width = 360;
  redraw();
  redraw();
  assert.deepEqual(phone.calls, ["sizes forgotten", "sizes forgotten", "at row 40"]);
  phone.calls.length = 0;
  for (const length of [40, 0]) {
    phone.length = length;
    phone.width += 1;
    redraw();
  }
  assert.deepEqual(
    phone.calls,
    ["sizes forgotten", "sizes forgotten"],
    "no scroll past the last row or into an empty list",
  );
  act(() => tree.unmount());
});
