import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement, useLayoutEffect } from "react";
import { act, create } from "react-test-renderer";
import { homeListeningWeek, listeningSpans, type StatsListeningInput } from "@wave/core";

import { flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [
  { useWeekFlight, CURVE_PART },
  { FlightEnd, FlightLayer },
  { FlightStage },
  { withFlight },
  { endFlight, flights },
] = await loadWithStubs<
  [
    typeof import("./weekFlight.tsx"),
    typeof import("../motion/FlightLayer.tsx"),
    typeof import("../motion/flightScene.tsx"),
    typeof import("../motion/pageFlight.ts"),
    typeof import("../motion/flight.ts"),
  ]
>(
  [
    "./weekFlight.tsx",
    "../motion/FlightLayer.tsx",
    "../motion/flightScene.tsx",
    "../motion/pageFlight.ts",
    "../motion/flight.ts",
  ].map((path) => import.meta.resolve(path)) as never,
  {
    ...flightStubs,
    "expo-router": stubModule("export const useLocalSearchParams = () => ({});"),
    "react-native-svg": stubModule(
      `export default "svg"; export const Path = "path", Defs = "defs", LinearGradient = "gradient", Stop = "stop";`,
    ),
    "@/catalog/grid": stubModule("export const CELL = 8, grid = { margin: 24 };"),
    "@/components/Text": stubModule(`export const Text = "Text";`),
    "@/library/routes": stubModule(`export const STATS_SUBJECT = "stats";`),
    "./ChartParts": stubModule(`export const ChartAxis = "axis";`),
  },
);

const input = (heard: boolean): StatsListeningInput => ({
  period: "week",
  plays: heard ? 21 : 0,
  listenedMs: heard ? 21 * 60000 : 0,
  spans: listeningSpans("week", new Date(2026, 11, 25).getTime(), null).map((span, i) => ({
    ...span,
    listenedMs: heard ? i * 60000 : 0,
    latestPlayId: null,
  })),
});
const row = { left: 200, top: 560, right: 360, bottom: 620 };
let home = row;
let chart = { left: 24, top: 300, right: 360, bottom: 448 };

/** Home, then Stats over it once [opens]. */
const mount = async (heard = true) => {
  const week = homeListeningWeek(input(heard), "en");
  let hook!: ReturnType<typeof useWeekFlight>;
  let flight = "";
  function Home() {
    const own = useWeekFlight(input(heard));
    useLayoutEffect(() => {
      hook = own;
    });
    return createElement(
      "home",
      null,
      createElement("title", { ref: own.title as never }),
      createElement("row", { ref: own.row as never }),
      week.days.map((_, index) =>
        createElement("bar", { key: index, ref: own.bar(index) as never }),
      ),
    );
  }
  const app = () =>
    createElement(
      "app",
      null,
      createElement(Home),
      flight !== "" && [
        createElement(FlightStage, { key: "stage", flight }),
        createElement(FlightEnd, { key: "curve", flight, part: CURVE_PART, stays: true }),
      ],
      createElement(FlightLayer),
    );
  const places: Record<string, () => typeof row> = {
    title: () => ({ left: 24, top: 500, right: 120, bottom: 526 }),
    row: () => home,
    bar: () => ({ left: 220, top: 570, right: 232, bottom: 598 }),
  };
  let tree!: ReturnType<typeof create>;
  await act(async () => {
    tree = create(app(), {
      createNodeMock: ({ type, props }) => {
        const { style } = props as { style?: unknown };
        const box = Array.isArray(style) ? (style[0] as { width?: number } | undefined) : undefined;
        return viewAt(
          places[type as string] ??
            (() => (box?.width === 384 ? { left: 0, top: 0, right: 384, bottom: 832 } : chart)),
        );
      },
    });
  });
  const show = async (key: string) => {
    flight = key;
    await act(async () => tree.update(app()));
  };
  return {
    tree,
    tap: async () => {
      act(() => hook.fly(week.days));
      const query = withFlight("", "stats");
      await show(decodeURIComponent(query.slice("?flight=".length)));
      return flight;
    },
    back: () => show(""),
    away: () => hook.barsAway,
  };
};
const pass = (ms: number) =>
  act(async () => {
    for (const run of phone.running.values()) run(ms);
  });
beforeEach(() => {
  phone.scale = 1;
  home = row;
  chart = { left: 24, top: 300, right: 360, bottom: 448 };
  for (const key of flights.get().keys()) endFlight(key);
});

test("the week's bars and line are drawn between Home and Stats, forwards and back", async () => {
  const { tree, tap, back, away } = await mount();
  const key = await tap();
  assert.equal(tree.root.findAllByType("svg" as never).length, 2);
  assert.equal(away(), true);
  await pass(820);
  assert.equal(flights.get().get(key)?.stage, "resting");
  assert.equal(tree.root.findAllByType("svg" as never).length, 0);
  await back();
  assert.equal(away(), true, "Home leaves its place empty until the bars are back");
  await pass(410);
  assert.equal(away(), true);
  await pass(410);
  assert.equal(away(), false);
  await act(async () => tree.unmount());
});

test("Stats scrolled past its chart closes without calling the bars back", async () => {
  const { tree, tap, back, away } = await mount();
  await tap();
  await pass(820);
  chart = { ...chart, top: -300, bottom: -152 };
  await back();
  assert.equal(away(), false);
  assert.equal(flights.get().size, 0);
  await act(async () => tree.unmount());
});

test("a week with nothing heard, one under the mini player or no animations opens Stats plainly", async () => {
  const quiet = await mount(false);
  assert.equal(await quiet.tap(), "");
  await act(async () => quiet.tree.unmount());
  const { tree, tap } = await mount();
  home = { ...row, top: 800, bottom: 860 };
  assert.equal(await tap(), "");
  home = row;
  phone.scale = 0;
  assert.equal(await tap(), "");
  await act(async () => tree.unmount());
});
