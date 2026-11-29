import assert from "node:assert/strict";
import { test } from "node:test";

import { popularityWanted, radioCountPopularity } from "./index.ts";

test("only a Popularity slider away from the default wants popularity", () => {
  assert.equal(popularityWanted(undefined), false);
  assert.equal(popularityWanted(3), false);
  assert.equal(popularityWanted(1), true);
  assert.equal(popularityWanted(5), true);
});

test("a song's popularity saturates with the radios that brought it; one no radio brought has none", () => {
  const popularityOf = radioCountPopularity([
    { videoId: "a", radios: 1 },
    { videoId: "b", radios: 3 },
  ]);
  assert.equal(popularityOf("a"), 0.5);
  assert.equal(popularityOf("b"), 0.875);
  assert.equal(popularityOf("c"), 0);
});
