import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  animationCounts,
  countingReanimated,
  loadWithStubs,
  nativeStubs,
  resetAnimationCounts,
  stubModule,
} from "../perf/renderHarness.ts";

const phone = {
  reduced: false,
  inSight: true,
  watch: (_visible: boolean) => {},
  /** Rows drawn. */
  draws: 0,
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __motionRows: phone });

const [{ MotionRows, MotionRow }] = await loadWithStubs<[typeof import("./MotionRows.tsx")]>(
  [import.meta.resolve("./MotionRows.tsx")],
  {
    ...nativeStubs(),
    "@/motion/motionDuration": import.meta.resolve("./motionDuration.ts"),
    "@/lib/screenSight": stubModule(`
      const phone = globalThis.__motionRows;
      const sight = {
        visible: () => phone.inSight,
        subscribe: (watch) => { phone.watch = watch; return () => {}; },
      };
      export const useScreenSight = () => sight;
    `),
    "react-native-reanimated": stubModule(`
      export * from "${countingReanimated}";
      export { default } from "${countingReanimated}";
      export const useReducedMotion = () => globalThis.__motionRows.reduced;
    `),
  },
);

const Name = ({ name }: { name: string }) => {
  phone.draws++;
  return createElement("text", null, name);
};
const list = (names: string, arrives?: boolean) =>
  createElement(
    MotionRows,
    null,
    [...names].map((name) =>
      createElement(MotionRow, { key: name, arrives }, createElement(Name, { name })),
    ),
  );
const open = (names: string, arrives?: boolean) => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(list(names, arrives));
  });
  return {
    show: (next: string) => act(() => tree.update(list(next))),
    rows: () => tree.root.findAll((node) => (node.type as unknown) === "view"),
    close: () => act(() => tree.unmount()),
  };
};

/** A row 100 dp down, on its way to the top of an 800 dp window. */
const FRAME = {
  windowHeight: 800,
  windowWidth: 400,
  currentOriginY: 100,
  targetOriginY: 0,
  currentGlobalOriginY: 200,
  targetGlobalOriginY: 100,
  currentHeight: 56,
  targetHeight: 56,
};
const moves = (animation: (frame: never) => { animations: object }, frame: object = FRAME) =>
  Object.keys(animation(frame as never).animations).length > 0;

beforeEach(() => {
  Object.assign(phone, { reduced: false, inSight: true, draws: 0 });
  resetAnimationCounts();
});

test("a list has one value for all its rows, and a row that stays is kept", () => {
  const page = open("abcd");
  assert.deepEqual(animationCounts(), { sharedValues: 1, animatedStyles: 0 });
  const last = page.rows()[3];
  page.show("abd");
  assert.equal(page.rows().length, 3);
  assert.ok(page.rows()[2] === last);
  page.close();
});

test("rows slide from where they are, so another change goes on from there", () => {
  const page = open("ab");
  const { layout } = page.rows()[0]!.props;
  assert.deepEqual(layout(FRAME).initialValues, { originY: 100 });
  assert.deepEqual(layout({ ...FRAME, currentOriginY: 40 }).initialValues, { originY: 40 });
  assert.equal(moves(layout, { ...FRAME, currentGlobalOriginY: 900 }), false, "under the fold");
  page.close();
});

test("out of sight nothing moves, and leaving draws no row again", () => {
  const page = open("ab");
  const { layout, entering, exiting } = page.rows()[0]!.props;
  for (const animation of [layout, entering, exiting]) assert.equal(moves(animation), true);
  const { draws } = phone;
  act(() => phone.watch(false));
  for (const animation of [layout, entering, exiting]) assert.equal(moves(animation), false);
  act(() => phone.watch(true));
  assert.equal(moves(layout), true);
  assert.equal(phone.draws, draws);
  page.close();
});

test("a row staged in late is simply there, and still slides and leaves", () => {
  const page = open("ab", false);
  const { layout, entering, exiting } = page.rows()[0]!.props;
  assert.equal(entering, undefined);
  assert.ok(layout && exiting);
  page.close();
});

test("Remove animations changes the rows at once", () => {
  phone.reduced = true;
  const page = open("ab");
  const { layout, entering, exiting } = page.rows()[0]!.props;
  assert.deepEqual([layout, entering, exiting], [undefined, undefined, undefined]);
  page.close();
});
