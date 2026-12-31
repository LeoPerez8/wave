import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";
import type { RecapGenre } from "@wave/core";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const [{ GenrePodium }] = await loadWithStubs<[typeof import("./GenrePodium.tsx")]>(
  [import.meta.resolve("./GenrePodium.tsx")],
  {
    ...nativeStubs(),
    "@/catalog/grid": stubModule("export const CELL = 8, grid = { margin: 13 };"),
    "@/components/Text": stubModule(`export const Text = "Text";`),
    "@/motion/Press": stubModule(`export const Press = "Press";`),
    "@/motion/MotionSwap": stubModule("export const MotionSwap = ({ children }) => children;"),
    "@/motion/MotionSlot": stubModule("export const enterContent = 1, leaveContent = 2;"),
    "@/motion/visibleCellTransition": stubModule("export const visibleCellTransition = 3;"),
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
        press.parent!.props.style.backgroundColor,
        "#ffffff",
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
