import assert from "node:assert/strict";
import { test } from "node:test";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

const [{ lyricsEdges }] = await loadWithStubs<[typeof import("./lyricsEdges.ts")]>(
  [import.meta.resolve("./lyricsEdges.ts")],
  { "@/catalog/grid": stubModule("export const CELL = 8;") },
);

const line = (top: number) => ({ top, bottom: top + 44 });

test("lines fade at both edges, but not the first of them before any scroll", () => {
  assert.deepEqual(lyricsEdges(0, 600, null), { start: 0, end: 48 });
  assert.deepEqual(lyricsEdges(20, 600, null), { start: 20, end: 48 });
  assert.deepEqual(lyricsEdges(500, 600, line(700)), { start: 48, end: 48 });
});

test("a fade stops short of the sung line, and comes back once the line is out", () => {
  assert.equal(lyricsEdges(500, 600, line(510)).start, 10);
  assert.equal(lyricsEdges(500, 600, line(480)).start, 0, "cut by the edge, it is still ink");
  assert.equal(lyricsEdges(500, 600, line(426)).start, 30);
  assert.equal(lyricsEdges(500, 600, line(1040)).end, 16);
  assert.equal(lyricsEdges(500, 600, line(1080)).end, 0);
  assert.equal(lyricsEdges(500, 600, line(1200)).end, 48);
});
