import assert from "node:assert/strict";
import {
  countingReanimated,
  loadWithStubs,
  resetTimedAnimations,
  stubModule,
  timedAnimations,
} from "../perf/renderHarness.ts";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

const motion = { reduced: false };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, chartMotion: motion });
const boundary = stubModule(`
  export const View = "View", Text = "Text", Press = "Press", CELL = 8, grid = { margin: 24 };
  export const useWindowDimensions = () => ({ width: 384, fontScale: 1 });
  export const useThemeColor = () => ["#ffffff", "#000000"];
`);
const [{ BarChart }] = await loadWithStubs<[typeof import("./BarChart.tsx")]>(
  [import.meta.resolve("./BarChart.tsx")],
  {
    "react-native": boundary,
    "@/catalog/grid": boundary,
    "@/components/Text": boundary,
    "@/motion/Press": boundary,
    "@/theme/useThemeColor": boundary,
    "react-native-reanimated": stubModule(
      `export * from "${countingReanimated}"; export { default } from "${countingReanimated}"; export const useReducedMotion=()=>globalThis.chartMotion.reduced;`,
    ),
  },
);
const DAYS = Array.from({ length: 30 }, (_, day) =>
  day === 20 ? { value: 0 } : { value: 10 + day, openLabel: `Open day ${day}` },
);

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

test("a tap opens the bar under the finger", () => {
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

test("a screen reader hears one summary and opens each bar by name", () => {
  const opened: number[] = [];
  const chart = render({ onOpen: (index: number) => opened.push(index) });
  const spoken = chart.root.findAll((node) => node.props.accessible === true);
  assert.equal(spoken.length, 1);
  const { accessibilityLabel, accessibilityActions, onAccessibilityAction } = spoken[0]!.props;
  assert.equal(accessibilityLabel, "30 days");
  // A double tap opens the last bar and says so; the empty bar has no action.
  assert.deepEqual(accessibilityActions[0], { name: "activate", label: "Open day 29" });
  assert.equal(accessibilityActions.length, 30);
  const third = accessibilityActions.find(({ label }: { label: string }) => label === "Open day 3");
  onAccessibilityAction({ nativeEvent: { actionName: third.name } });
  onAccessibilityAction({ nativeEvent: { actionName: "activate" } });
  assert.deepEqual(opened, [3, 29]);
  act(() => chart.unmount());
});

test("a chart that opens nothing is one image with no controls", () => {
  const chart = render({});
  assert.equal(chart.root.findAllByType("Press" as never).length, 0);
  assert.equal(chart.root.findByProps({ accessible: true }).props.accessibilityLabel, "30 days");
  act(() => chart.unmount());
});

test("listening bars move on a period switch, stay still on rereads and follow the latest scale", () => {
  resetTimedAnimations();
  const chart = render({ period: "month" });
  try {
    const change = (period: "month" | "week") =>
      act(() =>
        chart.update(
          createElement(BarChart, {
            period,
            bars: period === "week" ? DAYS.slice(-7) : DAYS,
            axis: ["a"],
            summary: period,
          }),
        ),
      );
    assert.equal(timedAnimations(), 0);
    change("week");
    assert.ok(timedAnimations() > 0);
    const moved = timedAnimations();
    change("week");
    assert.equal(timedAnimations(), moved);
    change("month");
    assert.ok(timedAnimations() > moved);
    motion.reduced = true;
    resetTimedAnimations();
    change("week");
    assert.equal(timedAnimations(), 0);
    assert.equal(chart.root.findByProps({ accessible: true }).props.accessibilityLabel, "week");
  } finally {
    act(() => chart.unmount());
    motion.reduced = false;
  }
});
