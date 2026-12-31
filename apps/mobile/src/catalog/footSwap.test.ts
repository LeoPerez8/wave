import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement, Fragment } from "react";
import { act, create, type ReactTestInstance, type ReactTestRenderer } from "react-test-renderer";

import { viewAt } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// What stands under a list's rows hands over to what takes its place, where it stood (#3358).

const seen = { reduced: false };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __footSwap: seen });

const [{ useFootSwap }] = await loadWithStubs<[typeof import("./footSwap.tsx")]>(
  [import.meta.resolve("./footSwap.tsx")],
  {
    ...nativeStubs(),
    "@/motion/swapFade": stubModule(`
      export const arrivingFade = () => "comes", leavingFade = () => "goes";
    `),
    "@/motion/motionDuration": stubModule(
      "export const useReducedMotion = () => globalThis.__footSwap.reduced;",
    ),
  },
);

/** A head 200 dp tall, and [rows] of 48 dp between it and the foot. */
const List = ({ mark, rows, foot }: { mark: string | undefined; rows: number; foot: string }) => {
  const ends = useFootSwap(mark, foot, "head");
  return createElement(
    Fragment,
    null,
    createElement("top" as never, null, ends.head),
    createElement("bottom" as never, { rows } as never, ends.foot),
  );
};
let tree: ReactTestRenderer;
const show = (mark: string | undefined, rows: number, foot: string) =>
  act(async () => {
    const list = createElement(List, { mark, rows, foot });
    if (tree === undefined)
      tree = create(list, {
        createNodeMock: () => {
          // The two are measured in the order they are drawn, as last laid out.
          const mine = measured++ % 2 === 0 ? 0 : 1;
          return viewAt(() => {
            const under = tree.root.findByType("bottom" as never).props.rows * 48;
            const top = mine === 0 ? 0 : 200 + under;
            return { left: 0, top, right: 360, bottom: top + (mine === 0 ? 200 : 144) };
          });
        },
      });
    else tree.update(list);
  });
let measured = 0;
const inside = (part: "top" | "bottom", entering: string) =>
  tree.root
    .findByType(part as never)
    .findAll(({ props }: ReactTestInstance) => props["entering"] === entering);
const styleOf = (node: ReactTestInstance | undefined) =>
  node?.props["style"] as Record<string, unknown> | undefined;

beforeEach(async () => {
  if (tree !== undefined) await act(async () => tree.unmount());
  tree = undefined as never;
  measured = 0;
  seen.reduced = false;
});

test("the first foot is just there", async () => {
  await show("coming:2", 2, "skeletons");
  assert.equal(inside("top", "goes").length + inside("bottom", "comes").length, 0);
});

test("a line that takes the skeletons' place fades in as they fade out there", async () => {
  await show("coming:2", 2, "skeletons");
  await show("Not found", 2, "line");
  const [left] = inside("top", "goes");
  assert.deepEqual(left?.props["children"], "skeletons");
  assert.equal(styleOf(left)?.["marginTop"], 96, "under the two rows");
  assert.equal(styleOf(left)?.["opacity"], 0, "and gone from then on");
  assert.equal(inside("bottom", "comes")[0]?.props["children"], "line");
});

test("rows that arrive come in over the skeletons, which don't move down with the foot", async () => {
  await show("coming:2", 2, "skeletons");
  await show(undefined, 5, "");
  const [left] = inside("top", "goes");
  assert.equal(left?.props["children"], "skeletons");
  assert.equal(styleOf(left)?.["marginTop"], 96);
  assert.equal(inside("bottom", "comes").length, 0);
});

test("with Remove animations it just changes", async () => {
  seen.reduced = true;
  await show("coming:2", 2, "skeletons");
  await show("Not found", 2, "line");
  assert.equal(inside("top", "goes").length + inside("bottom", "comes").length, 0);
});
