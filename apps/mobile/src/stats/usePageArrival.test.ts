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
function Page({ read }: { read: string | undefined }) {
  const shown = usePageArrival("page:1", read);
  useLayoutEffect(() => {
    drawn = shown;
  }, [shown]);
  return null;
}

test("rows mount once the flight to their page has landed, and stay as it closes", () => {
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(createElement(Page, { read: "rows" }));
  });
  const then = (now: string) => {
    heading.__heading = now;
    act(() => tree.update(createElement(Page, { read: "rows" })));
    return drawn;
  };
  assert.equal(drawn, undefined, "even in memory as it opens");
  assert.equal(then("to"), undefined);
  assert.equal(then("rest"), "rows");
  assert.equal(then("from"), "rows");
});
