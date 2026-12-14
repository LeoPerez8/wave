import { test } from "node:test";
import assert from "node:assert/strict";
import { scanAddedChanges, scanBatchChange } from "./scanChanges.ts";

test("a completed scan announces newly linked playlist entries in addition to saved tracks", () => {
  assert.deepEqual(scanAddedChanges([42], 1), [scanBatchChange([42]), { kind: "playlists" }]);
  assert.deepEqual(scanAddedChanges([42], 0), [scanBatchChange([42])]);
});
