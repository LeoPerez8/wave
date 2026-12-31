import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { createElement, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { flightStubs, phone } from "../perf/flightPhoneStub.ts";
import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

// A page a flight opens mounts the rows in sight at once and the rest once it has landed.

Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (run: () => void) => run(),
});

const [{ useFlightRows }, { endFlight, startFlight }] = await loadWithStubs<
  [typeof import("./albumOpening.ts"), typeof import("../motion/flight.ts")]
>([import.meta.resolve("./albumOpening.ts"), import.meta.resolve("../motion/flight.ts")], {
  ...flightStubs,
  "@/components/ScreenHeader": stubModule("export const useOverlayHeaderHeight = () => 80;"),
  "@/lib/latched": stubModule("export const useLatchedFor = (_, now) => now;"),
  "@/lib/screenTiming": stubModule("export const useScreenSettled = () => false;"),
  "@/songs/stagedRows": stubModule("export const STAGED_ROWS_PER_FRAME = 4;"),
  "./grid": stubModule("export const songRowHeight = () => 72;"),
});

let now: ReturnType<typeof useFlightRows>;
let tree: ReactTestRenderer | undefined;
const open = (flight: string) =>
  act(async () => {
    const List = () => {
      const rows = useFlightRows(flight, 336);
      useLayoutEffect(() => {
        now = rows;
      });
      return null;
    };
    tree = create(createElement(List));
  });
const fly = () => {
  const at = { left: 0, top: 0, right: 48, bottom: 48 };
  startFlight("page", {
    ms: 600,
    parts: { cover: { draw: { shape: "red" }, from: { at }, to: { at } } },
  });
};

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout"] });
  phone.running.clear();
});
afterEach(async () => {
  await act(async () => {
    endFlight("page");
    tree?.unmount();
  });
  mock.timers.reset();
});

test("the rows in sight come first, and the rest once it has landed", async () => {
  fly();
  await open("page");
  const { first, most, holds } = now.rows!;
  assert.deepEqual([first, most, holds], [6, 6, true]);
  await act(async () => endFlight("page"));
  assert.equal(now.rows?.holds, false);
});

test("a finger that scrolls gets them all, and a page without a flight stages its own", async () => {
  fly();
  await open("page");
  await act(async () => now.release());
  assert.equal(now.rows?.holds, false);
  await open("");
  assert.equal(now.rows, undefined);
});
