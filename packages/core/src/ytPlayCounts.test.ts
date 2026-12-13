import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { newerPlayCount, withPlayCounts, ytPlayCountsSeen, type YtPlayCount } from "./index.ts";

const count = (videoId: string, views: number, seenAt: number): YtPlayCount => ({
  videoId,
  views,
  seenAt,
});

describe("YouTube play counts", () => {
  test("a song that carries a count is seen with it, one without is left out", () => {
    assert.deepEqual(
      ytPlayCountsSeen(
        [
          { videoId: "a", views: 847_000_000 },
          { videoId: "b", views: null },
          { videoId: "c" },
          { videoId: "d", views: 0 },
        ],
        100,
      ),
      [count("a", 847_000_000, 100), count("d", 0, 100)],
    );
  });

  test("a count that isn't a whole non-negative number is left out", () => {
    assert.deepEqual(
      ytPlayCountsSeen(
        [
          { videoId: "a", views: -1 },
          { videoId: "b", views: Number.NaN },
          { videoId: "c", views: Number.POSITIVE_INFINITY },
          { videoId: "d", views: 1_200.4 },
        ],
        100,
      ),
      [count("d", 1_200, 100)],
    );
  });

  test("a video listed twice in one answer keeps its last count", () => {
    assert.deepEqual(
      ytPlayCountsSeen(
        [
          { videoId: "a", views: 13_000 },
          { videoId: "a", views: 14_000 },
        ],
        100,
      ),
      [count("a", 14_000, 100)],
    );
  });

  test("a newer count replaces an older one, and an older one doesn't replace a newer", () => {
    assert.deepEqual(newerPlayCount(count("a", 1, 100), count("a", 2, 200)), count("a", 2, 200));
    assert.deepEqual(newerPlayCount(count("a", 2, 200), count("a", 1, 100)), count("a", 2, 200));
    assert.deepEqual(newerPlayCount(undefined, count("a", 1, 100)), count("a", 1, 100));
    assert.deepEqual(newerPlayCount(count("a", 1, 100), count("a", 3, 100)), count("a", 3, 100));
  });

  test("counts waiting to be written take later ones by video", () => {
    const held = withPlayCounts(new Map(), [count("a", 1, 100), count("b", 5, 100)]);
    const merged = withPlayCounts(held, [count("a", 2, 200), count("b", 4, 50)]);
    assert.deepEqual([...merged.values()], [count("a", 2, 200), count("b", 5, 100)]);
    assert.deepEqual([...held.values()], [count("a", 1, 100), count("b", 5, 100)]);
  });
});
