import assert from "node:assert/strict";
import { test } from "node:test";

import { previewMounts } from "./previewMounts.ts";

test("a song preview mounts only the rows that start on screen in its first frame", () => {
  assert.deepEqual(previewMounts(5, 3, 5), [3, 5], "an ordinary preview keeps its usual staging");
  assert.deepEqual(previewMounts(5, 3, 5, 0), [0, 3, 5], "no row starts on screen");
  assert.deepEqual(previewMounts(5, 3, 5, 1), [1, 4, 5], "one row starts on screen");
  assert.deepEqual(previewMounts(5, 3, 5, 4), [4, 5], "four rows start on screen");
  assert.deepEqual(previewMounts(5, 3, 5, 5), [5], "the whole preview starts on screen");
  assert.deepEqual(previewMounts(0, 3, 0, 0), [0], "an empty preview mounts nothing");
});
