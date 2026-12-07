import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { relatedHeadings, relatedPages, relatedRowsThatFit } from "./index.ts";

/** "6×2" for two pages of six, as the ticket writes them. */
const paged = (count: number, fit: number): string => {
  const { pageSize, shown } = relatedPages(count, fit);
  return pageSize === 0 ? "none" : `${pageSize}×${shown / pageSize}`;
};

describe("Related pages", () => {
  test("every count from 0 to 30 at 6 rows", () => {
    assert.deepEqual(
      Array.from({ length: 31 }, (_, count) => paged(count, 6)),
      [
        "none",
        "1×1",
        "2×1",
        "3×1",
        "4×1",
        "5×1",
        "6×1",
        "6×1",
        "4×2",
        "4×2",
        "5×2",
        "5×2",
        "6×2",
        "6×2",
        "6×2",
        "5×3",
        "4×4",
        "4×4",
        "6×3",
        "6×3",
        "5×4",
        "5×4",
        "5×4",
        "5×4",
        "6×4",
        "5×5",
        "5×5",
        "5×5",
        "4×7",
        "4×7",
        "6×5",
      ],
    );
  });

  test("every count from 0 to 30 at 5 rows", () => {
    assert.deepEqual(
      Array.from({ length: 31 }, (_, count) => paged(count, 5)),
      [
        "none",
        "1×1",
        "2×1",
        "3×1",
        "4×1",
        "5×1",
        "5×1",
        "5×1",
        "4×2",
        "4×2",
        "5×2",
        "5×2",
        "4×3",
        "4×3",
        "4×3",
        "5×3",
        "4×4",
        "4×4",
        "4×4",
        "4×4",
        "5×4",
        "5×4",
        "5×4",
        "5×4",
        "4×6",
        "5×5",
        "5×5",
        "5×5",
        "4×7",
        "4×7",
        "5×6",
      ],
    );
  });

  test("every count from 0 to 30 at 4 rows", () => {
    assert.deepEqual(
      Array.from({ length: 31 }, (_, count) => paged(count, 4)),
      Array.from({ length: 31 }, (_, count) =>
        count === 0 ? "none" : count < 4 ? `${count}×1` : `4×${Math.floor(count / 4)}`,
      ),
    );
  });

  test("a fit outside 4 to 6 pages as the nearest of them", () => {
    assert.deepEqual(relatedPages(13, 9), relatedPages(13, 6));
    assert.deepEqual(relatedPages(9, 2), relatedPages(9, 4));
    assert.deepEqual(relatedPages(9, 5.7), relatedPages(9, 5));
  });
});

describe("Related rows that fit", () => {
  test("the measured section headings leave 4 to 6 full rows below them", () => {
    // Five rows of space minus the two measured headings (24 dp each) leaves 4 rows.
    assert.equal(relatedRowsThatFit(56 * 5 - 24 - 24, 56), 4);
    // At a taller viewport, both headings still leave room for the six-row cap.
    assert.equal(relatedRowsThatFit(56 * 8 - 24 - 24, 56), 6);
  });

  test("as many whole rows as the space holds, 6 at most", () => {
    assert.equal(relatedRowsThatFit(56 * 5, 56), 5);
    assert.equal(relatedRowsThatFit(56 * 5 + 55, 56), 5);
    assert.equal(relatedRowsThatFit(56 * 9, 56), 6);
  });

  test("4 when fewer fit, so the screen scrolls", () => {
    assert.equal(relatedRowsThatFit(56 * 3, 56), 4);
    assert.equal(relatedRowsThatFit(0, 56), 4);
  });

  test("4 for a space or a row not measured yet", () => {
    assert.equal(relatedRowsThatFit(Number.NaN, 56), 4);
    assert.equal(relatedRowsThatFit(400, 0), 4);
  });
});

describe("Related section headings", () => {
  test("loading shows the songs heading and an artists-only answer shows its heading", () => {
    assert.deepEqual(relatedHeadings("loading", false, false), { songs: true, artists: false });
    assert.deepEqual(relatedHeadings("failed", false, true), { songs: false, artists: false });
    assert.deepEqual(relatedHeadings("loaded", false, true), { songs: false, artists: true });
  });

  test("a loaded songs section gets an artists heading only when artists are present", () => {
    assert.deepEqual(relatedHeadings("loaded", true, false), { songs: true, artists: false });
    assert.deepEqual(relatedHeadings("loaded", true, true), { songs: true, artists: true });
  });
});
