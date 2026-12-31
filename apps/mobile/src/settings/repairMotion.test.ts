import assert from "node:assert/strict";
import { afterEach, mock, test } from "node:test";
import type { HealthRepair, RepairLabel as Label } from "@wave/core";
import { createElement, type ReactElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  iconStubs,
  loadWithStubs,
  resetTimedAnimations,
  stubImports,
  stubModule,
  timedAnimations,
} from "../perf/renderHarness.ts";
import { motionDevice, motionStubs } from "./settingsMotionHarness.ts";

/** Where every measured part says it is: a line 300 wide holding parts of [part]. */
const laid = { part: 60, top: 100 };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __DEV__: false, __laid: laid });

const modules = ["./RepairLabel.tsx", "./GenreLine.tsx"].map((path) => import.meta.resolve(path));
const [{ RepairLabel }, { GenreLine }] = await loadWithStubs<
  [typeof import("./RepairLabel.tsx"), typeof import("./GenreLine.tsx")]
>(modules as never, {
  ...stubImports(modules, /^(?:react|@wave\/core|@\/lib\/sight|@\/motion\/slotOverflow)$/, {
    "react-native": {
      View: '"view"',
      StyleSheet: "{ absoluteFill: {}, create: styles => styles }",
      useWindowDimensions: "() => ({ width: 400, height: 800, fontScale: 1 })",
    },
    "@/components/Text": { Text: '"text"', PlainText: '"plain"' },
    "@/catalog/grid": { CELL: "8" },
    "@/motion/MotionBar": { MotionBar: '"bar"' },
    "@/motion/MotionSwap": { MotionSwap: "({ children }) => children", MotionTint: '"tint"' },
    "@/motion/Press": { Press: '"press"' },
    "@/theme/useThemeColor": { useThemeColor: "names => names" },
    "@/motion/measureRect": {
      measureRectNow: `(view) => view && ({ left: 0, top: globalThis.__laid.top, right: view.line ? 300 : globalThis.__laid.part, bottom: globalThis.__laid.top + 18 })`,
      inWindow: "(rect, width, height) => rect.top < height",
    },
  }),
  ...motionStubs,
  ...iconStubs({ IconCheck: "check", IconRefresh: "refresh" }),
  "@/localisation/localisation": stubModule(`
    import { catalogueOf } from ${JSON.stringify(import.meta.resolve("@wave/core"))};
    export const useLocalisation = () => ({ language: "en", strings: catalogueOf("en") });
  `),
});

let tree: ReactTestRenderer;
const draw = (element: ReactElement): void => {
  act(() => {
    if (tree === undefined)
      tree = create(element, {
        // The line is the one row of three parts that isn't animated.
        createNodeMock: ({ props }) => ({
          line: Array.isArray((props as { children?: unknown }).children)
            ? (props as { children: unknown[] }).children.length === 3
            : false,
        }),
      });
    else tree.update(element);
  });
};
afterEach(() => {
  act(() => tree?.unmount());
  tree = undefined as never;
  mock.timers.reset();
  Object.assign(motionDevice, { reduced: false, inSight: true });
  Object.assign(laid, { part: 60, top: 100 });
});
const words = (type: string): string =>
  tree.root
    .findAll((node) => (node.type as unknown) === type)
    .map((node) =>
      [node.props["children"]]
        .flat()
        .filter((c) => typeof c === "string")
        .join(""),
    )
    .join("|");

const repairLabel = (label: Label | null, onRetry: (() => void) | null = () => {}) =>
  createElement(RepairLabel, { read: () => label, onRetry });

test("the label shakes once as it fails, never when found failed or for songs not found", () => {
  const failed: Label = { kind: "failed", text: "0 of 2 · 1 failed", fraction: 1 };
  draw(repairLabel(failed));
  assert.equal(timedAnimations(), 0);
  act(() => tree.unmount());
  tree = undefined as never;
  draw(repairLabel({ kind: "fixing", text: "Fixing", fraction: 0.5 }));
  resetTimedAnimations();
  draw(repairLabel({ kind: "left", text: "1 of 2 · 1 not found", fraction: 1 }));
  assert.equal(timedAnimations(), 0);
  draw(repairLabel(failed));
  const swings = timedAnimations();
  assert.ok(swings > 0);
  draw(repairLabel({ ...failed }));
  assert.equal(timedAnimations(), swings);
});

test("only a label with something left out is a button, and only while it can be tried again", () => {
  let tries = 0;
  const press = () => tree.root.findByType("press" as never).props;
  draw(repairLabel({ kind: "left", text: "1 of 2", fraction: 1 }, () => tries++));
  assert.equal(press()["disabled"], false);
  press()["onPress"]();
  assert.equal(tries, 1);
  draw(repairLabel({ kind: "left", text: "1 of 2", fraction: 1 }, null));
  assert.equal(press()["disabled"], true);
  draw(repairLabel({ kind: "done", text: "2 done", fraction: 1 }, () => tries++));
  assert.equal(press()["disabled"], true);
});

test("the time ticks while a repair goes on, and no timer is left after it", () => {
  mock.timers.enable({ apis: ["Date", "setInterval"], now: 1000 });
  const repair: Pick<HealthRepair, "startedAt"> = { startedAt: 1000 };
  const read = (kind: Label["kind"]) => (now: number) => ({
    kind,
    text: `${(now - repair.startedAt) / 1000}s`,
    fraction: 0.5,
  });
  const at = (kind: Label["kind"]) =>
    createElement(RepairLabel, { read: read(kind), onRetry: null });
  draw(at("fixing"));
  act(() => mock.timers.tick(3000));
  assert.equal(words("text"), "3s");
  draw(at("done"));
  act(() => mock.timers.tick(3000));
  assert.equal(words("text"), "3s");
});

const line = (undone: boolean, justWritten: boolean, onUndone = () => {}) =>
  createElement(GenreLine, {
    before: "Rock",
    after: " → Nu Metal",
    artist: " · Artist",
    undone,
    justWritten,
    onUndone,
  });

test("a genre just replaced writes itself and lands as the still line", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  draw(line(false, true));
  assert.equal(words("text"), "Rock| → Nu Metal| · Artist");
  act(() => mock.timers.tick(2000));
  assert.equal(words("plain"), "Rock");
  assert.equal(words("text"), " → Nu Metal · Artist");
});

test("one already there is still; Undo plays it back, then says so once", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  resetTimedAnimations();
  draw(line(false, false));
  assert.equal(timedAnimations(), 0);
  let gone = 0;
  draw(line(true, false, () => gone++));
  assert.equal(timedAnimations(), 1);
  assert.equal(gone, 0);
  act(() => mock.timers.tick(2000));
  assert.equal(gone, 1);
});

test("an undo that failed plays forwards again and never lets the row go", () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  let gone = 0;
  const drop = () => gone++;
  draw(line(false, false, drop));
  draw(line(true, false, drop));
  act(() => mock.timers.tick(100));
  draw(line(false, false, drop));
  act(() => mock.timers.tick(2000));
  assert.equal(gone, 0);
  assert.equal(words("plain"), "Rock");
});

for (const [why, set] of [
  ["animations off", () => (motionDevice.reduced = true)],
  ["its screen out of sight", () => (motionDevice.inSight = false)],
  ["its row out of the window", () => (laid.top = 900)],
  ["more words than one line holds", () => (laid.part = 120)],
] as const)
  test(`with ${why}, Undo lets the row go at once`, () => {
    set();
    let gone = 0;
    draw(line(false, false));
    draw(line(true, false, () => gone++));
    assert.equal(gone, 1);
  });
