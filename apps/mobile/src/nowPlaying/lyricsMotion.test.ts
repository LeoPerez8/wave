import assert from "node:assert/strict";
import { test } from "node:test";

import {
  lyricAnchorScrollOffset,
  lyricFlightCanHideCard,
  lyricMotionItems,
} from "./lyricsMotion.ts";

const rect = (left: number, top: number, right: number, bottom: number) => ({
  left,
  top,
  right,
  bottom,
});

test("a visible sung line stays at its viewport position as a whole scroll adjusts", () => {
  assert.equal(
    lyricAnchorScrollOffset({
      previousLineY: 430,
      nextLineY: 512,
      lineHeight: 58,
      scrollOffset: 390,
      viewportHeight: 600,
      contentHeight: 1400,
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
      contentHeight: 1400,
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
      contentHeight: 1400,
    }),
    null,
  );
});

test("whole-scroll correction clamps at both ends without changing lyric row spacing", () => {
  assert.equal(
    lyricAnchorScrollOffset({
      previousLineY: 430,
      nextLineY: 512,
      lineHeight: 58,
      scrollOffset: 390,
      viewportHeight: 600,
      contentHeight: 900,
    }),
    300,
  );
  assert.equal(
    lyricAnchorScrollOffset({
      previousLineY: 430,
      nextLineY: 120,
      lineHeight: 58,
      scrollOffset: 20,
      viewportHeight: 600,
      contentHeight: 1600,
    }),
    0,
  );
});

test("card flight only hides the static card when its overlay is renderable", () => {
  const ready = {
    active: true,
    itemsReady: true,
    frameReady: true,
    reducedMotion: false,
    exporting: false,
  };
  assert.equal(lyricFlightCanHideCard(ready), true);
  assert.equal(lyricFlightCanHideCard({ ...ready, frameReady: false }), false);
  assert.equal(lyricFlightCanHideCard({ ...ready, itemsReady: false }), false);
  assert.equal(lyricFlightCanHideCard({ ...ready, reducedMotion: true }), false);
  assert.equal(lyricFlightCanHideCard({ ...ready, exporting: true }), false);
});

test("a visible cover and selected lines pair with their fitted-card positions in order", () => {
  const source = {
    artwork: rect(20, 120, 62, 162),
    lines: [rect(18, 300, 300, 340), rect(18, 348, 300, 388)],
  };
  const target = {
    artwork: rect(80, 180, 116, 216),
    lines: [rect(95, 270, 280, 298), rect(95, 310, 280, 338)],
  };
  assert.deepEqual(lyricMotionItems(source, target, rect(0, 0, 360, 780)), [
    { key: "artwork", from: source.artwork, to: target.artwork },
    { key: "line:0", from: source.lines[0], to: target.lines[0] },
    { key: "line:1", from: source.lines[1], to: target.lines[1] },
  ]);
});

test("shared lyric motion falls back when a selected line is offscreen or a target is missing", () => {
  const source = { artwork: rect(20, 120, 62, 162), lines: [rect(18, 300, 300, 340)] };
  const target = { artwork: rect(80, 180, 116, 216), lines: [rect(95, 270, 280, 298)] };
  assert.equal(lyricMotionItems(source, target, rect(0, 0, 360, 320)), null);
  assert.equal(
    lyricMotionItems(source, { artwork: target.artwork, lines: [] }, rect(0, 0, 360, 780)),
    null,
  );
});
