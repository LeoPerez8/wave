import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __heading: "to" });
const heading = globalThis as unknown as { __heading: string };

const [{ usePageArrival }] = await loadWithStubs<[typeof import("./usePageArrival.ts")]>(
  [import.meta.resolve("./usePageArrival.ts")],
  {
    "@/motion/FlightLayer": stubModule(
      "export const useFlightHeading = () => globalThis.__heading;",
    ),
  },
);

let drawn: string | undefined;
function Page({ read, atOnce }: { read: string | undefined; atOnce: boolean }) {
  const shown = usePageArrival("page:1", read, atOnce);
  useLayoutEffect(() => {
    drawn = shown;
  }, [shown]);
  return null;
}
const open = (atOnce: boolean, first?: string) => {
  heading.__heading = "to";
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(Page, { read: first, atOnce }));
  });
  return (read: string | undefined, now: string) => {
    heading.__heading = now;
    act(() => tree.update(createElement(Page, { read, atOnce })));
    return drawn;
  };
};

test("rows read while the page's flight is on its way mount once it has landed, and stay", () => {
  for (const atOnce of [false, true]) {
    const then = open(atOnce);
    assert.equal(then("rows", "to"), undefined);
    assert.equal(then("rows", "rest"), "rows");
    assert.equal(then("rows", "from"), "rows");
  }
});

test("rows in memory as the page opens wait too, unless it draws them at once", () => {
  open(false, "rows");
  assert.equal(drawn, undefined);
  open(true, "rows");
  assert.equal(drawn, "rows");
});
