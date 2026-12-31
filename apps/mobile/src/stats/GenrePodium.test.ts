import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";
import type { RecapGenre } from "@wave/core";

import { flightStubs, phone, viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ GenrePodium }, { FlightLayer }, { FlightStage }, { withFlight }, { endFlight, flights }] =
  await loadWithStubs<
    [
      typeof import("./GenrePodium.tsx"),
      typeof import("../motion/FlightLayer.tsx"),
      typeof import("../motion/flightScene.tsx"),
      typeof import("../motion/pageFlight.ts"),
      typeof import("../motion/flight.ts"),
    ]
  >(
    [
      "./GenrePodium.tsx",
      "../motion/FlightLayer.tsx",
      "../motion/flightScene.tsx",
      "../motion/pageFlight.ts",
      "../motion/flight.ts",
    ].map((path) => import.meta.resolve(path)) as never,
    {
      ...flightStubs,
      "expo-router": stubModule("export const useLocalSearchParams = () => ({});"),
      "@/components/ScreenHeader": stubModule("export const useOverlayHeaderHeight = () => 76;"),
      "@/catalog/grid": stubModule("export const CELL = 8, grid = { margin: 13 };"),
      "@/components/Text": stubModule(`export const Text = "Text";`),
      "@/motion/Press": stubModule(`export const Press = "Press";`),
      "@/motion/MotionSwap": stubModule("export const MotionSwap = ({ children }) => children;"),
      "@/motion/MotionSlot": stubModule("export const enterContent = 1, leaveContent = 2;"),
      "@/motion/visibleCellTransition": stubModule("export const visibleCellTransition = 3;"),
      "@/library/routes": stubModule(
        "export const statsGenreSubject = (family) => `stats-genre:${family}`;",
      ),
      "@/theme/useThemeColor": stubModule(`
        const colours = { foreground: "#223344", background: "#ffffff" };
        export const useThemeColor = (name) =>
          Array.isArray(name) ? name.map((one) => colours[one]) : colours[name];`),
    },
  );

const layout = { nativeEvent: { layout: { width: 358, height: 0 } } };
const family = (name: string, share: number): RecapGenre => ({
  family: { key: name.toLowerCase(), name },
  share,
});

test("the podium draws #1 in front, reads its families in rank order and opens each by name", () => {
  const opened: string[] = [];
  const genres = [family("Rock", 0.5), family("Pop", 0.3), family("Jazz", 0.2)];
  let renderer: ReturnType<typeof create> | undefined;
  try {
    act(() => {
      renderer = create(
        createElement(GenrePodium, { genres, onOpen: (family) => opened.push(family.key) }),
      );
    });
    const bars = () =>
      renderer!.root.findAll(
        (node) => (node.type as unknown) === "view" && node.props.style?.position === "absolute",
      );
    const barPresses = () => renderer!.root.findAllByProps({ accessible: false });
    assert.equal(bars().length, 3, "drawn in its first frame, before it is measured");
    act(() =>
      renderer!.root.find((node) => node.props.onLayout !== undefined).props.onLayout(layout),
    );
    const summary = renderer!.root.findByProps({ accessible: true });
    assert.equal(summary.props.accessibilityLabel, "#1, Rock, 50%; #2, Pop, 30%; #3, Jazz, 20%");
    for (const press of barPresses())
      assert.deepEqual(
        [press.parent!.props.style.backgroundColor, press.parent!.props.style.opacity],
        ["#ffffff", 1],
        "a press that dims it shows its own ground, not its neighbours",
      );
    // On screen Pop, Rock, Jazz; drawn back to front, so Rock comes last.
    assert.deepEqual(
      bars().map((bar) => bar.props.style.left),
      [216, 58, 124],
    );
    assert.equal(barPresses().at(-1)!.props.style.backgroundColor, "#223344");
    const names = renderer!.root
      .findAll((node) => (node.type as unknown) === "Text")
      .map((node) => node.props.children as unknown)
      .filter((child) => genres.some((genre) => genre.family.name === child));
    assert.deepEqual(names, ["Pop", "Rock", "Jazz"]);
    const buttons = renderer!.root.findAllByProps({ accessibilityRole: "button" });
    assert.deepEqual(
      buttons.map((button) => button.props.accessibilityLabel),
      ["#2, Pop, 30%", "#1, Rock, 50%", "#3, Jazz, 20%"],
    );
    for (const press of [...buttons, ...barPresses()]) press.props.onPress();
    assert.deepEqual(opened, ["pop", "rock", "jazz", "jazz", "pop", "rock"]);
  } finally {
    act(() => renderer?.unmount());
  }
});

const window = { left: 13, top: 300, right: 371, bottom: 518 };
const label = { left: 160, top: 526, right: 190, bottom: 544 };
let podium = window;
const open = async () => {
  let tree!: ReturnType<typeof create>;
  let key = "";
  const genres = [family("Rock", 0.5), family("Pop", 0.3), family("Jazz", 0.2)];
  const app = () =>
    createElement(
      "app",
      null,
      createElement(GenrePodium, {
        genres,
        onOpen: ({ key: tapped }) => {
          key = withFlight("", `stats-genre:${tapped}`).slice("?flight=".length);
          key = decodeURIComponent(key);
        },
      }),
      key !== "" && createElement(FlightStage, { flight: key }),
      createElement(FlightLayer),
    );
  await act(async () => {
    tree = create(app(), {
      createNodeMock: (element) => {
        const { style } = element.props as { style?: { height?: number; width?: number } };
        if (style?.width === 384)
          return viewAt(() => ({ left: 0, top: 0, right: 384, bottom: 832 }));
        return viewAt(() => (style?.height === undefined ? label : podium));
      },
    });
  });
  const tap = async () => {
    await act(async () => tree.root.findAllByProps({ accessible: false }).at(-1)!.props.onPress());
    await act(async () => tree.update(app()));
  };
  const back = async () => {
    key = "";
    await act(async () => tree.update(app()));
  };
  return { tree, tap, back, key: () => key };
};
const pass = (ms: number) =>
  act(async () => {
    for (const run of phone.running.values()) run(ms);
  });
beforeEach(() => {
  phone.scale = 1;
  podium = window;
  for (const key of flights.get().keys()) endFlight(key);
});

test("only the tapped bar leaves the podium, and Back gives it back", async () => {
  const { tree, tap, back, key } = await open();
  // Back to front: Jazz, Pop, Rock.
  const standing = () =>
    tree.root
      .findAllByProps({ accessible: false })
      .map(({ parent }) => parent!.props.style.opacity);
  await tap();
  assert.equal(flights.get().get(key())?.stage, "flying");
  assert.deepEqual(standing(), [1, 1, 0]);
  await pass(760);
  assert.equal(flights.get().get(key())?.stage, "resting");
  assert.deepEqual(standing(), [1, 1, 1], "ready for a page that closes without a flight");
  await back();
  assert.deepEqual(standing(), [1, 1, 0], "the bar is on its way home");
  await pass(760);
  assert.deepEqual(standing(), [1, 1, 1]);
  assert.equal(flights.get().size, 0);
  await act(async () => tree.unmount());
});

test("a podium under the mini player, or with animations off, opens its page plainly", async () => {
  podium = { ...window, top: 700, bottom: 900 };
  const { tree, tap, key } = await open();
  await tap();
  assert.equal(key(), "");
  podium = window;
  phone.scale = 0;
  await tap();
  assert.equal(key(), "");
  await act(async () => tree.unmount());
});
