import assert from "node:assert/strict";
import { test } from "node:test";

import {
  compactTitleShown,
  currentLyricIndex,
  currentLyricWordIndex,
  dragCover,
  dragInGroup,
  edgeScrollSpeed,
  extrapolatePosition,
  formatDuration,
  formatRemaining,
  framingView,
  goToSuggestionsPillAfter,
  goToSuggestionsPillShown,
  headerTitleScale,
  panFraming,
  pinchFraming,
  pinchCover,
  playerTouchAllowed,
  progressBarOnPixels,
  progressBarPaths,
  progressBarRestMs,
  progressBarShape,
  reorderGridShift,
  reorderGridTarget,
  reorderScrollSpeed,
  reorderShift,
  reorderTarget,
  reorderTravel,
  rowSwipeArmed,
  scrubPosition,
  seekProgressBar,
  settleSheet,
  sheetTap,
  skipProgressBar,
  stayProgressBar,
  stepNowPlayingSheet,
  stepProgressBar,
  storageSliceAt,
  withinDragGroup,
} from "./index.ts";

// The app calls these on the UI thread, inside Reanimated worklets: the
// scrubber while a finger drags it, the crop screen while fingers frame a
// photo or move an album's large cover, the Lyrics view's karaoke while a line is sung, the mini player's
// pans while a long-press menu may own the touch, a playlist's Go to Suggestions pill
// while the list scrolls, and Up Next or the
// Playlists list while a row or tile is dragged, a song list's edge while a drag-select holds
// the finger there (#2415), and Now Playing's sheet as a tap or a drag's release starts its
// spring (#1604). The worklets Babel plugin copies a function to the
// UI thread only when its body starts with the "worklet" directive; calling
// any other function there throws. Node ignores the directive, so these tests
// are the only check short of running the app.
const onUiThread = {
  compactTitleShown,
  currentLyricIndex,
  currentLyricWordIndex,
  dragCover,
  dragInGroup,
  edgeScrollSpeed,
  extrapolatePosition,
  formatDuration,
  formatRemaining,
  framingView,
  goToSuggestionsPillAfter,
  goToSuggestionsPillShown,
  headerTitleScale,
  panFraming,
  pinchFraming,
  pinchCover,
  playerTouchAllowed,
  progressBarOnPixels,
  progressBarPaths,
  progressBarRestMs,
  progressBarShape,
  reorderGridShift,
  reorderGridTarget,
  reorderScrollSpeed,
  reorderShift,
  reorderTarget,
  reorderTravel,
  rowSwipeArmed,
  scrubPosition,
  seekProgressBar,
  settleSheet,
  sheetTap,
  skipProgressBar,
  stayProgressBar,
  stepNowPlayingSheet,
  stepProgressBar,
  storageSliceAt,
  withinDragGroup,
};

const startsWithWorkletDirective = (fn: (...args: never[]) => unknown): boolean =>
  /(=>|\))\s*\{\s*["']worklet["'];/.test(String(fn));

for (const [name, fn] of Object.entries(onUiThread)) {
  test(`${name} can run on the UI thread`, () => {
    assert.ok(startsWithWorkletDirective(fn), `${name} must start with "worklet"`);
  });
}

test("a function without the directive is caught", () => {
  assert.equal(
    startsWithWorkletDirective((x: number) => x + 1),
    false,
  );
});
