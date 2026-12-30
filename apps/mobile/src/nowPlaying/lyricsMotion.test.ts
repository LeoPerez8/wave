import assert from "node:assert/strict";
import { test } from "node:test";

import { lyricAnchorScrollOffset } from "./lyricsMotion.ts";

test("a visible sung line stays at the same screen position when translated lines change height", () => {
  assert.equal(
    lyricAnchorScrollOffset({
      previousLineY: 430,
      nextLineY: 512,
      lineHeight: 58,
      scrollOffset: 390,
      viewportHeight: 600,
    }),
    472,
  );
});

test("translation layout does not pull an offscreen sung line into view", () => {
  assert.equal(
    lyricAnchorScrollOffset({
      previousLineY: 120,
      nextLineY: 202,
      lineHeight: 58,
      scrollOffset: 400,
      viewportHeight: 600,
    }),
    null,
  );
});

test("an unchanged lyric layout leaves the scroll offset alone", () => {
  assert.equal(
    lyricAnchorScrollOffset({
      previousLineY: 430,
      nextLineY: 430,
      lineHeight: 58,
      scrollOffset: 390,
      viewportHeight: 600,
    }),
    null,
  );
});
