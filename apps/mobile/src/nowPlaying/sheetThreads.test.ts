import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";
import {
  drawFrames,
  onUi,
  onUiFirst,
  resetThreads,
  runJs,
  threadedReanimated,
  threadedWorklets,
} from "../perf/uiThreadStub.ts";

// The sheet with its two threads apart, as on a phone (#3282): what JS writes arrives later,
// and until then JS reads the old value.

Object.assign(globalThis, { requestAnimationFrame: () => 0 });

const [sheet] = await loadWithStubs<[typeof import("./sheet.ts")]>(
  [import.meta.resolve("./sheet.ts")],
  {
    "react-native": stubModule(
      `export const Dimensions = { get: () => ({ height: 800, width: 400 }) };`,
    ),
    "react-native-reanimated": threadedReanimated,
    "react-native-worklets": threadedWorklets,
    "@/lib/timing": stubModule(`
      const none = () => {};
      export const activeTiming = () => null, beginTiming = () => 1;
      export { none as dismissTiming, none as noteTimingLinkClose, none as timingResponse };
      export { none as timingTransitionEnd, none as timingSurfaceCommitted, none as setTimingSurface };
      export { none as timingLinkNavigated, none as timingDispatched, none as timingUiStarted };
    `),
    "@/motion/heldTouch": stubModule(
      `export const menuTouchOwnership = { get: () => ({ revision: 0, held: false }), allows: () => true };`,
    ),
    "@/overlay/overlay": stubModule(`export const dismissAllOverlays = () => {};`),
    "@/perf/perf": stubModule(`export const perfMark = () => {};`),
  },
);

const offset = (): number => onUi(() => sheet.sheetOffset.get());
const settle = (): void => {
  drawFrames(300);
  runJs();
};
const openWhole = (): void => {
  sheet.openNowPlaying();
  settle();
  assert.equal(offset(), 0);
};

beforeEach(() => {
  settle();
  sheet.resizeNowPlaying(800);
  if (sheet.isNowPlayingShown()) sheet.closeNowPlaying();
  settle();
  assert.equal(sheet.isNowPlayingShown(), false);
  assert.equal(offset(), 800);
  resetThreads();
});

test("a window that grows while the player closes takes it to the new bottom", () => {
  openWhole();
  sheet.closeNowPlaying();
  drawFrames(5);
  sheet.resizeNowPlaying(1000);
  settle();
  assert.equal(offset(), 1000);
  assert.equal(sheet.isNowPlayingShown(), false);
});

test("so does one that grows before JS hears of the close the UI thread started", () => {
  openWhole();
  onUi(sheet.tapCloseNowPlayingOnUi);
  sheet.resizeNowPlaying(1000);
  drawFrames(5);
  settle();
  settle();
  assert.equal(offset(), 1000);
  assert.equal(sheet.isNowPlayingShown(), false);
});

test("so does one the UI thread closes before it hears that the window grew (#3286)", () => {
  openWhole();
  sheet.resizeNowPlaying(1000);
  onUiFirst(sheet.tapCloseNowPlayingOnUi);
  settle();
  settle();
  assert.equal(offset(), 1000);
  assert.equal(sheet.isNowPlayingShown(), false);
});

test("and one JS closes right after the window grew", () => {
  openWhole();
  sheet.resizeNowPlaying(1000);
  sheet.closeNowPlaying();
  settle();
  assert.equal(offset(), 1000);
  assert.equal(sheet.isNowPlayingShown(), false);
});

test("a tap the UI thread hears before the new height still opens the player (#3286)", () => {
  sheet.resizeNowPlaying(1000);
  onUiFirst(sheet.tapOpenNowPlayingOnUi);
  settle();
  settle();
  assert.equal(offset(), 0);
  assert.equal(sheet.isNowPlayingShown(), true);
});

test("a window that grew is the one the player next opens from", () => {
  sheet.resizeNowPlaying(1000);
  sheet.openNowPlaying();
  assert.equal(offset(), 1000);
  settle();
  assert.equal(offset(), 0);
});

test("a close JS starts while the player rises slows it down first, as one from the UI thread", () => {
  const turned = (close: () => void): number[] => {
    sheet.openNowPlaying();
    drawFrames(6);
    const path = [offset()];
    close();
    for (let frame = 0; frame < 3; frame++) {
      drawFrames(1);
      path.push(offset());
    }
    settle();
    assert.equal(offset(), 800);
    return path;
  };
  const fromUi = turned(() => onUi(sheet.tapCloseNowPlayingOnUi));
  assert.ok(fromUi[1]! < fromUi[0]!, "it keeps rising for a moment");
  assert.deepEqual(
    turned(() => sheet.closeNowPlaying()),
    fromUi,
  );
});

test("a swipe up on the mini player is refused while the player opens, and leaves it opening", () => {
  sheet.openNowPlaying();
  drawFrames(3);
  runJs();
  assert.equal(onUi(sheet.beginNowPlayingDragOnUi), null);
  settle();
  assert.equal(offset(), 0);
  assert.equal(sheet.isNowPlayingShown(), true);
  assert.equal(onUi(sheet.beginNowPlayingDragOnUi), null, "nor once it is open");
});

test("one is refused before JS hears of the tap that opens it, and JS then follows the tap", () => {
  onUi(sheet.tapOpenNowPlayingOnUi);
  assert.equal(onUi(sheet.beginNowPlayingDragOnUi), null);
  runJs();
  settle();
  assert.equal(offset(), 0);
  assert.equal(sheet.isNowPlayingShown(), true);
});

test("a swipe up takes the player over while it closes, and from below the window", () => {
  assert.equal(typeof onUi(sheet.beginNowPlayingDragOnUi), "number");
  onUi(() => sheet.endNowPlayingDragOnUi(0, 0, 0));
  settle();
  openWhole();
  sheet.closeNowPlaying();
  drawFrames(5);
  const start = onUi(sheet.beginNowPlayingDragOnUi);
  assert.equal(typeof start, "number");
  sheet.beginNowPlayingDrag(0, start ?? 0);
  onUi(() => sheet.endNowPlayingDragOnUi(-700, -900, 0));
  settle();
  assert.equal(offset(), 0);
});

test("a close held for the page under it hides when told, unless it opened again (#3358)", () => {
  let hide = () => {};
  const free = sheet.holdNowPlayingHide((run) => {
    hide = run;
    return true;
  });
  openWhole();
  sheet.closeNowPlaying();
  settle();
  assert.equal(offset(), 800);
  assert.equal(sheet.isNowPlayingShown(), true, "down, and still to be rendered away");
  hide();
  assert.equal(sheet.isNowPlayingShown(), false);

  openWhole();
  sheet.closeNowPlaying();
  settle();
  openWhole();
  hide();
  assert.equal(sheet.isNowPlayingShown(), true);
  free();
});
