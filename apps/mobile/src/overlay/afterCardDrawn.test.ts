import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";

import { loadWithStubs, nativeStubs } from "../perf/renderHarness.ts";

// A collection menu reads its songs in the task after its first frame (#1644). A menu prepared
// during a hold (#1645) waits for the delay first: a tap that lifts before it reads nothing.

const [{ afterCardDrawn }, overlay, { runPressedAt }] = await loadWithStubs<
  [
    typeof import("./afterCardDrawn.ts"),
    typeof import("./overlay.ts"),
    typeof import("../motion/pressedRect.ts"),
  ]
>(
  [
    import.meta.resolve("./afterCardDrawn.ts"),
    import.meta.resolve("./overlay.ts"),
    import.meta.resolve("../motion/pressedRect.ts"),
  ],
  nativeStubs(),
);

let frames: (() => void)[] = [];
Object.assign(globalThis, {
  requestAnimationFrame: (run: () => void) => frames.push(run),
  cancelAnimationFrame: (id: number) => {
    frames[id - 1] = () => {};
  },
});
const frame = () => {
  const due = frames;
  frames = [];
  for (const run of due) run();
};

beforeEach(() => {
  frames = [];
  mock.timers.enable({ apis: ["setTimeout"] });
});
afterEach(() => {
  overlay.dismissAllOverlays();
  overlay.dropPreparedFrom(7);
  mock.timers.reset();
});

/** A card opened from the row known as 7, during its hold while [hidden] says so. */
const openFromRow = (hidden: () => boolean): number => {
  let id = -1;
  runPressedAt(
    { top: 200, bottom: 256, left: 0, right: 412 },
    () => {
      overlay.openOverlay({ label: "Archive", render: () => null });
      id = overlay.hostCards().prepared?.id ?? overlay.hostCards().entries.at(-1)!.id;
    },
    {
      key: 7,
      menuAllowed: () => true,
      hold: { touchAt: 0, delayMs: 500, hidden, shown: () => {} },
    },
  );
  return id;
};

test("an open card's work runs in the task after its first frame", () => {
  const id = openFromRow(() => false);
  let runs = 0;
  afterCardDrawn(id, () => void runs++);
  assert.equal(runs, 0);
  frame();
  assert.equal(runs, 0);
  mock.timers.tick(0);
  assert.equal(runs, 1);
});

test("a prepared card's work waits for the card to open, then for its frame", () => {
  const id = openFromRow(() => true);
  let runs = 0;
  afterCardDrawn(id, () => void runs++);
  frame();
  mock.timers.tick(0);
  assert.equal(runs, 0);
  assert.equal(overlay.revealPreparedFrom(7), true);
  frame();
  mock.timers.tick(0);
  assert.equal(runs, 1);
});

test("a prepared card dropped by a tap never runs its work", () => {
  const id = openFromRow(() => true);
  let runs = 0;
  afterCardDrawn(id, () => void runs++);
  overlay.dropPreparedFrom(7);
  frame();
  mock.timers.tick(0);
  assert.equal(runs, 0);
});

test("stopping before the frame runs nothing", () => {
  const id = openFromRow(() => false);
  let runs = 0;
  const stop = afterCardDrawn(id, () => void runs++);
  stop();
  frame();
  mock.timers.tick(0);
  assert.equal(runs, 0);
});
