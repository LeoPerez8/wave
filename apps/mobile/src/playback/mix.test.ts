import assert from "node:assert/strict";
import { test } from "node:test";

import { mixEnded, mixStarted, mixState } from "./mix.ts";

const mix = (fade: number) => ({
  itemId: `song ${fade}`,
  fade,
  startedAt: 0,
  lengthMs: 7000,
  beatInMs: null,
  periodMs: null,
});

test("a mix lasts until its own end, not a late one from the mix before", () => {
  mixStarted(mix(1));
  mixStarted(mix(2));
  mixEnded({ fade: 1 });
  assert.equal(mixState.get()?.itemId, "song 2");
  mixEnded({ fade: 2 });
  assert.equal(mixState.get(), null);
});
