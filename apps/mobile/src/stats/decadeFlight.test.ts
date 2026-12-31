import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestInstance } from "react-test-renderer";

import { flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, decadeOpened: [] });
const [
  { DecadesHeard },
  { DecadeRowsStart },
  { FlightLayer },
  { FlightStage },
  { withFlight },
  { endFlight, flights },
] = await loadWithStubs<
  [
    typeof import("./TasteViews.tsx"),
    typeof import("./decadeFlight.tsx"),
    typeof import("../motion/FlightLayer.tsx"),
    typeof import("../motion/flightScene.tsx"),
    typeof import("../motion/pageFlight.ts"),
    typeof import("../motion/flight.ts"),
  ]
>(
  [
    "./TasteViews.tsx",
    "./decadeFlight.tsx",
    "../motion/FlightLayer.tsx",
    "../motion/flightScene.tsx",
    "../motion/pageFlight.ts",
    "../motion/flight.ts",
  ].map((path) => import.meta.resolve(path)) as never,
  {
    ...flightStubs,
    "expo-router": stubModule("export const useLocalSearchParams = () => ({});"),
    "react-native-safe-area-context": stubModule(
      "export const useSafeAreaInsets = () => ({ top: 24, bottom: 0 });",
    ),
    "@/components/Text": stubModule(`export const Text = "Text";`),
    "@/components/SegmentedControl": stubModule("export const SegmentedControl = 'tabs';"),
    "@/catalog/EntryRow": stubModule("export const EntryRow = 'entry';"),
    "@/motion/Press": stubModule(`export const Press = "Press";`),
    "@/motion/MotionSwap": stubModule("export const MotionSwap = ({ children }) => children;"),
    "@/motion/MotionSlot": stubModule(
      "export const enterContent = 1, leaveContent = 2, MotionSlot = 'slot';",
    ),
    "@/motion/visibleCellTransition": stubModule("export const visibleCellTransition = 3;"),
    "./StatsViews": stubModule("export const RankedSongs = 'songs';"),
    "@/library/routes": stubModule(`
      export const statsDecadeSubject = (decade) => "stats-decade:" + decade;
      export const openStatsDecade = (...opened) => globalThis.decadeOpened.push(opened);
      export const openStatsNeverPlayed = () => {};`),
    "@/localisation/localisation": stubModule(`
      import { catalogueOf } from ${JSON.stringify(import.meta.resolve("@wave/core"))};
      const localisation = { language: "en", strings: catalogueOf("en") };
      export const useLocalisation = () => localisation;`),
    "@/theme/useThemeColor": stubModule(`
      const colours = { foreground: "#223344", accent: "#223344", background: "#ffffff" };
      export const useThemeColor = (name) =>
        Array.isArray(name) ? name.map((one) => colours[one]) : colours[name];`),
  },
);

const opened = (globalThis as unknown as { decadeOpened: [number, number][] }).decadeOpened;
const decades = {
  bars: [
    { decade: 1990, plays: 10, songs: 3 },
    { decade: 2000, plays: 40, songs: 90 },
  ],
  strongest: 1,
  percent: 80,
  total: 50,
};
const standing = { left: 24, top: 300, right: 360, bottom: 412 };
let chart = standing;
/** Where the page's rows start now: its end's bottom edge. */
let rowsTop = 178;

const styleOf = (node: ReactTestInstance): Record<string, unknown> =>
  Object.assign({}, ...[node.props.style].flat(3).map((one) => one?.live?.() ?? one)) as never;

let heard = decades;
const open = async (waiting = true) => {
  let tree!: ReturnType<typeof create>;
  let key = "";
  let songs = 0;
  const app = () =>
    createElement(
      "app",
      null,
      createElement(DecadesHeard, { decades: heard }),
      key !== "" &&
        createElement(
          "page",
          null,
          createElement(FlightStage, { flight: key }),
          createElement(DecadeRowsStart, { flight: key, songs, waiting }),
        ),
      createElement(FlightLayer),
    );
  await act(async () => {
    tree = create(app(), {
      createNodeMock: (element) => {
        const style = Object.assign(
          {},
          ...[(element.props as { style?: object }).style].flat(3),
        ) as { height?: number; width?: number };
        if (style.width === 384)
          return viewAt(() => ({ left: 0, top: 0, right: 384, bottom: 832 }));
        if (style.height === 1)
          return viewAt(() => ({ left: 24, top: rowsTop - 1, right: 360, bottom: rowsTop }));
        if (style.height === 112) return viewAt(() => chart);
        return viewAt(() => ({ left: 100, top: 416, right: 114, bottom: 432 }));
      },
    });
  });
  const tap = async (x: number) => {
    const press = tree.root.findByType("Press" as never);
    await act(async () => {
      press.props.onPressIn({ nativeEvent: { locationX: x } });
      press.props.onPress();
    });
    const [decade, count] = opened.at(-1)!;
    songs = count;
    key = decodeURIComponent(withFlight("", `stats-decade:${decade}`).slice("?flight=".length));
    await act(async () => tree.update(app()));
  };
  const back = async () => {
    key = "";
    await act(async () => tree.update(app()));
  };
  const bars = () =>
    tree.root
      .findByType(DecadesHeard as never)
      .findAll((node) => (node.type as unknown) === "view" && styleOf(node).maxWidth === 24)
      .map((node) => styleOf(node).opacity);
  const pieces = () =>
    tree.root
      .findByType(FlightLayer as never)
      .findAll((node) => (node.type as unknown) === "view" && styleOf(node).left === 60)
      .map(styleOf)
      .filter(({ width }) => width === 48);
  return { tree, tap, back, bars, pieces, key: () => key };
};
const pass = (ms: number) =>
  act(async () => {
    for (const run of phone.running.values()) run(ms);
  });
beforeEach(() => {
  phone.scale = 1;
  chart = standing;
  rowsTop = 178;
  heard = decades;
  for (const key of flights.get().keys()) endFlight(key);
});

test("a decade of three songs splits into three on its page's rows, and Back mends the bar", async () => {
  const { tree, tap, back, bars, pieces, key } = await open();
  await tap(80);
  assert.deepEqual(opened.at(-1), [1990, 3]);
  assert.equal(flights.get().get(key())?.stage, "flying");
  assert.deepEqual(bars(), [0, 1], "the bar tapped left the chart, the other stayed");
  await pass(451);
  const split = pieces().filter(({ opacity }) => opacity === 1);
  assert.deepEqual(
    split.map(({ top }) => Math.round(top as number)),
    [178, 234, 290],
  );
  await pass(449);
  assert.equal(flights.get().get(key())?.stage, "resting");
  assert.deepEqual(bars(), [1, 1]);
  await back();
  assert.deepEqual(bars(), [0, 1], "the bar is on its way home");
  await pass(900);
  assert.deepEqual(bars(), [1, 1]);
  assert.equal(flights.get().size, 0);
  await act(async () => tree.unmount());
});

test("Back in the middle turns round from there", async () => {
  const { tree, tap, back, key } = await open();
  await tap(80);
  await pass(300);
  const flight = flights.get().get(key())!;
  const at = flight.progress.get();
  await back();
  assert.equal(flight.progress.get(), at);
  await pass(300);
  assert.equal(flights.get().size, 0);
  await act(async () => tree.unmount());
});

test("from a scrolled page the pieces leave the rows it shows", async () => {
  const { tree, tap, back, pieces } = await open(false);
  await tap(250);
  await pass(900);
  rowsTop = 178 - 1000;
  await back();
  await pass(449);
  const tops = pieces().map(({ top }) => top as number);
  assert.ok(tops[0]! >= 76 && tops[0]! < 76 + 60, `${tops[0]}`);
  await act(async () => tree.unmount());
});

test("a bar that changed height while its page was open isn't flown home to its old one", async () => {
  const { tree, tap, back, bars } = await open();
  await tap(80);
  await pass(900);
  const [first, second] = decades.bars;
  heard = { ...decades, bars: [{ ...first!, plays: 30 }, second!] };
  await back();
  assert.equal(flights.get().size, 0);
  assert.deepEqual(bars(), [1, 1]);
  await act(async () => tree.unmount());
});

test("grey covers hold the places of the songs until they are read", async () => {
  const greys = async (waiting: boolean) => {
    const { tree, tap } = await open(waiting);
    await tap(80);
    const found = tree.root.findAll((node) => node.props.className === "bg-fill").length;
    await act(async () => tree.unmount());
    return found;
  };
  assert.equal(await greys(true), 3);
  assert.equal(await greys(false), 0);
});

test("a chart under the mini player, or with animations off, opens its page plainly", async () => {
  chart = { ...standing, top: 780, bottom: 892 };
  const { tree, tap, key } = await open();
  await tap(80);
  assert.equal(key(), "");
  chart = standing;
  phone.scale = 0;
  await tap(80);
  assert.equal(key(), "");
  await act(async () => tree.unmount());
});
