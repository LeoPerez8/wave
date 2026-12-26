import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { reactCompilerBuilds, stubModule } from "../perf/reactCompilerBuilds.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type Chart = typeof import("./BarChart.tsx");
const builds = await reactCompilerBuilds<Chart>(new URL("./BarChart.tsx", import.meta.url).href, {
  // 30 bars over 336 dp, inside margins of 24.
  "react-native": stubModule(
    `export const View = "View"; export const useWindowDimensions = () => ({ width: 384, fontScale: 1 });`,
  ),
  "@/catalog/grid": stubModule(`export const CELL = 8, grid = { margin: 24 };`),
  "@/components/Text": stubModule(`export const Text = "Text";`),
  "@/motion/Press": stubModule(`export const Press = "Press";`),
  "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => ["#ffffff", "#000000"];`),
});

const DAYS = Array.from({ length: 30 }, (_, day) =>
  day === 20 ? { value: 0 } : { value: 10 + day, openLabel: `Open day ${day}` },
);

for (const [build, { BarChart }] of Object.entries(builds)) {
  const render = (props: object): ReactTestRenderer => {
    let renderer: ReactTestRenderer | undefined;
    act(() => {
      renderer = create(
        createElement(BarChart, {
          bars: DAYS,
          axis: ["a", "b", "c"],
          summary: "30 days",
          ...props,
        }),
      );
    });
    return renderer!;
  };

  test(`${build}: a tap opens the bar under the finger`, () => {
    const opened: number[] = [];
    const chart = render({ onOpen: (index: number) => opened.push(index) });
    const press = chart.root.findByType("Press" as never);
    for (const x of [1, 5.5 * 11.2, 335]) {
      act(() => {
        press.props.onPressIn({ nativeEvent: { locationX: x } });
        press.props.onPress();
      });
    }
    assert.deepEqual(opened, [0, 5, 29]);
    act(() => chart.unmount());
  });

  test(`${build}: a screen reader hears one summary and opens each bar by name`, () => {
    const opened: number[] = [];
    const chart = render({ onOpen: (index: number) => opened.push(index) });
    const spoken = chart.root.findAll((node) => node.props.accessible === true);
    assert.equal(spoken.length, 1);
    const { accessibilityLabel, accessibilityActions, onAccessibilityAction } = spoken[0]!.props;
    assert.equal(accessibilityLabel, "30 days");
    // A double tap opens the last bar and says so; the empty bar has no action.
    assert.deepEqual(accessibilityActions[0], { name: "activate", label: "Open day 29" });
    assert.equal(accessibilityActions.length, 30);
    const act3 = accessibilityActions.find(
      ({ label }: { label: string }) => label === "Open day 3",
    );
    onAccessibilityAction({ nativeEvent: { actionName: act3.name } });
    onAccessibilityAction({ nativeEvent: { actionName: "activate" } });
    assert.deepEqual(opened, [3, 29]);
    act(() => chart.unmount());
  });

  test(`${build}: a chart that opens nothing is one image with no controls`, () => {
    const chart = render({});
    assert.equal(chart.root.findAllByType("Press" as never).length, 0);
    assert.equal(chart.root.findByProps({ accessible: true }).props.accessibilityLabel, "30 days");
    act(() => chart.unmount());
  });
}
