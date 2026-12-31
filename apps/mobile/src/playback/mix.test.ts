import assert from "node:assert/strict";
import { test } from "node:test";

import { mixEnded, mixMoved, mixStarted, mixState } from "./mix.ts";

const mix = (itemId: string) => ({
  itemId,
  startedAt: 0,
  overlapMs: 80,
  beatInMs: null,
  periodMs: null,
});

test("a mix lasts while its song plays, whatever older move is heard first", () => {
  mixStarted(mix("b"));
  mixMoved({ itemId: "a" });
  assert.equal(mixState.get()?.itemId, "b");
  mixMoved({ itemId: "b" });
  assert.equal(mixState.get()?.itemId, "b");
  mixMoved({ itemId: "c" });
  assert.equal(mixState.get(), null);
});

test("another automatic join replaces it, and a seek or a failure ends it", () => {
  mixStarted(mix("b"));
  mixMoved({ itemId: "b" });
  mixStarted(mix("c"));
  mixMoved({ itemId: "c" });
  assert.equal(mixState.get()?.itemId, "c");
  mixEnded();
  assert.equal(mixState.get(), null);
});
