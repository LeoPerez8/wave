import assert from "node:assert/strict";
import { test } from "node:test";

import { reviseHomeViewportPublication } from "./homeViewportRevision.ts";

test("unchanged Home snapshot data keeps the published revision and identity", () => {
  const published = { signature: "snapshot", revision: 7 };
  assert.equal(reviseHomeViewportPublication(published, "snapshot"), published);
});

test("changed Home snapshot data advances one revision", () => {
  assert.deepEqual(reviseHomeViewportPublication({ signature: "before", revision: 7 }, "after"), {
    signature: "after",
    revision: 8,
  });
});
