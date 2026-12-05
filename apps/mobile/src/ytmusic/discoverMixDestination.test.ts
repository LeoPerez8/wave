import assert from "node:assert/strict";
import { test } from "node:test";

import { discoverMixDestination } from "./discoverMixDestination.ts";

test("a saved Genre mix opens Home, while an Artist mix opens its mix page", () => {
  assert.equal(discoverMixDestination("genre:rock"), "/");
  assert.equal(discoverMixDestination("artist:123"), "/library/discover-mix/artist%3A123");
});
