import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { trackRowTrailing } from "./index.ts";

describe("trackRowTrailing", () => {
  test("a row on a ranking by plays shows its counted plays, compact, instead of the length", () => {
    assert.equal(trackRowTrailing({ durationMs: 187_000, countedPlays: 12 }), "12×");
    assert.equal(trackRowTrailing({ durationMs: 187_000, countedPlays: 1 }), "1×");
    assert.equal(trackRowTrailing({ durationMs: 187_000, countedPlays: 1234 }), "1,234×");
  });

  test("any other list shows the song's length", () => {
    assert.equal(trackRowTrailing({ durationMs: 187_000 }), "3:07");
  });

  test("a song whose length isn't known leaves the cell empty", () => {
    assert.equal(trackRowTrailing({ durationMs: null }), "");
  });
});

describe("trackRowTrailing in Portuguese", () => {
  test("plays are counted with Portuguese digits", () => {
    assert.equal(trackRowTrailing({ durationMs: 1000, countedPlays: 1 }, "pt-BR"), "1×");
    assert.equal(trackRowTrailing({ durationMs: 1000, countedPlays: 1200 }, "pt-BR"), "1.200×");
  });
});
