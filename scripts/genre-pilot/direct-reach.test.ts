import { test } from "node:test";
import assert from "node:assert/strict";
import { directReach } from "./direct-reach.ts";
const code = "USAAA2400001";
const copy = {
  title: "Song",
  credit: "Band",
  album: null,
  videoId: "video000001",
  durationMs: 200000,
  genre: null,
  source: "download" as const,
};
const pages = [
  {
    asked: [code],
    rows: [
      { isrc: code.toLowerCase(), energy: 0, valence: 0, acousticness: 0 },
      { isrc: "USAAA2400002", energy: 1, valence: 1, acousticness: 1 },
    ],
  },
];
test("counts a recording once, ignores unrequested rows, includes the seed edge and missing tracks", () => {
  const report = directReach(
    [copy, copy],
    [[copy.videoId, copy.videoId, "video000002", null]],
    new Map([
      [copy.videoId, code],
      ["video000002", "USAAA2400002"],
    ]),
    pages,
  );
  assert.equal(report.library.total, 1);
  assert.equal(report.library.complete, 1);
  assert.deepEqual(report.transitions, { total: 3, complete: 1, firstComplete: 1, oneSide: 1 });
});
test("partial evidence does not complete a profile", () => {
  const report = directReach([copy], [], new Map([[copy.videoId, code]]), [
    { asked: [code], rows: [{ isrc: code.toLowerCase(), energy: 1, valence: 0, acousticness: 2 }] },
  ]);
  assert.equal(report.library.linked, 1);
  assert.equal(report.library.complete, 0);
});
