import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { statsSeeAll } from "./index.ts";

describe("statsSeeAll", () => {
  test("reads a See all route's ranking and period", () => {
    assert.deepEqual(statsSeeAll("songs", "week"), { ranking: "songs", period: "week" });
    assert.deepEqual(statsSeeAll("albums", "all"), { ranking: "albums", period: "all" });
    assert.deepEqual(statsSeeAll("artists", "year"), { ranking: "artists", period: "year" });
  });

  test("takes the first value of a repeated param", () => {
    assert.deepEqual(statsSeeAll(["artists", "songs"], ["month", "week"]), {
      ranking: "artists",
      period: "month",
    });
  });

  test("rejects an unknown ranking or period", () => {
    assert.equal(statsSeeAll("genres", "week"), undefined);
    assert.equal(statsSeeAll("songs", "decade"), undefined);
    assert.equal(statsSeeAll(undefined, "week"), undefined);
    assert.equal(statsSeeAll("songs", undefined), undefined);
    assert.equal(statsSeeAll("toString", "week"), undefined);
  });
});
