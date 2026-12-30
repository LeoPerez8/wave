import assert from "node:assert/strict";
import { test } from "node:test";

import { recordSeek, seekSignal } from "./seekSignal.ts";

test("a seek signal retains its source and advances once per seek", () => {
  const before = seekSignal.get();
  recordSeek(12_500, "lyric");
  const lyric = seekSignal.get();
  assert.equal(lyric.positionMs, 12_500);
  assert.equal(lyric.source, "lyric");
  assert.equal(lyric.sequence, before.sequence + 1);

  recordSeek(20_000, "scrubber");
  assert.equal(seekSignal.get().sequence, lyric.sequence + 1);
  assert.equal(seekSignal.get().source, "scrubber");
});
