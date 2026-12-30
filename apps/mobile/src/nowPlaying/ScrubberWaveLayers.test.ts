import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ ScrubberWaveLayers }] = await loadWithStubs<[typeof import("./ScrubberWaveLayers.tsx")]>(
  [import.meta.resolve("./ScrubberWaveLayers.tsx")],
  {
    "react-native-svg": stubModule(`
    export default "svg";
    export const Circle = "circle", G = "group", Path = "path";
  `),
    "react-native-reanimated": stubModule(
      `export const createAnimatedComponent = component => component;`,
    ),
  },
);

test("the quiet line, the accent wave and the dot share one centred frame", () => {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(
      createElement(ScrubberWaveLayers, {
        width: 160,
        height: 26,
        overhang: 11,
        remainingProps: { d: "M74 0L160 0", strokeWidth: 4 },
        elapsedProps: { d: "M0 0Q4 -5 8 0", strokeWidth: 4 },
        dotProps: { cx: 74, r: 8 },
        accent: "teal",
        tertiary: "pewter",
      }),
    );
  });
  assert.equal(renderer.root.findByType("svg" as never).props.width, 182);
  assert.equal(
    renderer.root.findByType("group" as never).props.transform,
    "translate(11 13)",
    "a dot at either end is drawn whole",
  );
  const lines = renderer.root.findAllByType("path" as never);
  assert.deepEqual(
    lines.map((line) => [line.props.stroke, line.props.animatedProps.d]),
    [
      ["pewter", "M74 0L160 0"],
      ["teal", "M0 0Q4 -5 8 0"],
    ],
    "a waiting packet runs in the quiet line, with nothing drawn over it",
  );
  const dot = renderer.root.findByType("circle" as never);
  assert.equal(dot.props.cy, 0);
  assert.equal(dot.props.fill, "teal");
});
