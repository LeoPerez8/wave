/// <reference types="node" />
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import type { YtPlayCount } from "@wave/core";

import { playCountNotes } from "./playCountNotes.ts";

let clock = 0;
let turns: (() => void)[] = [];
let written: (readonly YtPlayCount[])[] = [];

const note = () =>
  playCountNotes({
    now: () => clock,
    later: (run) => void turns.push(run),
    write: (counts) => void written.push(counts),
  });

const takeTurns = () => {
  for (const run of turns.splice(0)) run();
};

beforeEach(() => {
  clock = 100;
  turns = [];
  written = [];
});

describe("Noting play counts", () => {
  test("the counts of answers seen before a free turn are written on it, in one write", () => {
    const seen = note();
    seen([{ videoId: "a", views: 13_000 }, { videoId: "b" }]);
    clock = 200;
    seen([
      { videoId: "a", views: 14_000 },
      { videoId: "c", views: 847_000_000 },
    ]);
    assert.deepEqual(written, []);
    assert.equal(turns.length, 1);
    takeTurns();
    assert.deepEqual(written, [
      [
        { videoId: "a", views: 14_000, seenAt: 200 },
        { videoId: "c", views: 847_000_000, seenAt: 200 },
      ],
    ]);
  });

  test("an answer without counts asks for no turn", () => {
    const seen = note();
    seen([{ videoId: "a" }, { videoId: "b", views: null }]);
    assert.equal(turns.length, 0);
  });

  test("counts seen after a write wait for the next turn", () => {
    const seen = note();
    seen([{ videoId: "a", views: 1 }]);
    takeTurns();
    seen([{ videoId: "b", views: 2 }]);
    takeTurns();
    assert.deepEqual(
      written.map((counts) => counts.map((count) => count.videoId)),
      [["a"], ["b"]],
    );
  });

  test("a write that throws is left out and later counts are still written", () => {
    let fail = true;
    const seen = playCountNotes({
      now: () => clock,
      later: (run) => void turns.push(run),
      write: (counts) => {
        if (fail) throw new Error("locked");
        written.push(counts);
      },
    });
    seen([{ videoId: "a", views: 1 }]);
    takeTurns();
    fail = false;
    seen([{ videoId: "b", views: 2 }]);
    takeTurns();
    assert.deepEqual(written, [[{ videoId: "b", views: 2, seenAt: 100 }]]);
  });
});
