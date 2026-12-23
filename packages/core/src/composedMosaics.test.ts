import assert from "node:assert/strict";
import { test } from "node:test";

import {
  keepComposedMosaic,
  readComposedMosaics,
  storedComposedMosaics,
  type ComposedMosaics,
} from "./index.ts";

test("drawn mosaics are read back as stored, without unreadable entries", () => {
  const kept = keepComposedMosaic(new Map(), "covers", "image");
  assert.deepEqual([...readComposedMosaics(storedComposedMosaics(kept))], [["covers", "image"]]);
  assert.equal(storedComposedMosaics(keepComposedMosaic(kept, "covers", null)), null);
  assert.equal(readComposedMosaics("not json").size, 0);
  const stored = JSON.stringify({ version: 1, mosaics: [["a", 1], "b", ["c", "image"]] });
  assert.deepEqual([...readComposedMosaics(stored)], [["c", "image"]]);
});

test("the oldest drawn mosaic goes past 500", () => {
  let kept: ComposedMosaics = new Map();
  for (let index = 0; index <= 500; index++) kept = keepComposedMosaic(kept, `${index}`, "image");
  assert.equal(kept.size, 500);
  assert.equal(kept.has("0"), false);
  assert.equal(kept.has("500"), true);
});
