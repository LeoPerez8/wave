import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import { grid } from "./grid.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ UnavailableRow }] = await loadWithStubs<[typeof import("./UnavailableRow.tsx")]>(
  [import.meta.resolve("./UnavailableRow.tsx")],
  {
    ...nativeStubs(),
    "react-native": stubModule(
      "export const View = 'view', useWindowDimensions = () => ({ fontScale: 1 });",
    ),
    "@/components/Text": stubModule("export const Text = 'text';"),
    "@/motion/Press": stubModule("export const Press = 'press';"),
    "./CheckCell": stubModule("export const CheckSpace = 'check', useCheck = () => undefined;"),
  },
);

test("artist and album ranks reserve the same width as ranked song covers", async () => {
  let tree!: ReactTestRenderer;
  await act(() => {
    tree = create(
      createElement(UnavailableRow, {
        title: "Artist",
        detail: "5 plays",
        rank: { number: 1, top: true },
        leading: createElement("image"),
        onPress: () => {},
      }),
    );
  });
  try {
    const number = tree.root.findByProps({ tabular: true });
    assert.equal(number.parent?.props.style.width, grid.rankCell);
  } finally {
    await act(() => tree.unmount());
  }
});
