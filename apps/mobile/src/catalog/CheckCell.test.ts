import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import {
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubImports,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const url = import.meta.resolve("./CheckCell.tsx");
const [{ CheckCell, TileCheck }] = await loadWithStubs<[typeof import("./CheckCell.tsx")]>([url], {
  ...nativeStubs(),
  ...stubImports([url], /^react$/, {
    "@wave/core": { ICON: "({button:{size:22,stroke:1.5}})", MOTION_MS: "({tabSwitch:180})" },
    "react-native": { View: '"view"' },
    "@/catalog/grid": { CELL: "8", grid: "({stateCell:48})" },
    "@/theme/useThemeColor": { useThemeColor: "name => name" },
  }),
  "@/motion/Crossfade": stubModule(`
      import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
      export const Crossfade = props => createElement("crossfade", props, props.children);
    `),
  ...iconStubs({ IconCircle: "ring", IconCircleCheckFilled: "checked" }),
});

test("row and tile checks crossfade in the same cell when selection changes", async () => {
  let tree!: ReturnType<typeof create>;
  await act(() => {
    tree = create(createElement(CheckCell, { checked: false }));
  });
  try {
    let transition = tree.root.findByType("crossfade" as never);
    assert.equal(transition.props.swapKey, "unchecked");
    assert.equal(transition.props.duration, 180);

    await act(() => tree.update(createElement(CheckCell, { checked: true })));
    transition = tree.root.findByType("crossfade" as never);
    assert.equal(transition.props.swapKey, "checked");
    assert.equal(transition.findAllByType("checked" as never).length, 1);

    await act(() => tree.update(createElement(TileCheck, { checked: false })));
    transition = tree.root.findByType("crossfade" as never);
    assert.equal(transition.props.swapKey, "unchecked");
  } finally {
    await act(() => tree.unmount());
  }
});
