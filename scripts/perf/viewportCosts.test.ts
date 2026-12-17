import assert from "node:assert/strict";
import { test } from "node:test";
import { viewportCosts } from "./viewportCosts.ts";

const mark = (name: string, at: number, data: object) => ({
  name,
  at,
  detail: JSON.stringify(data),
});

test("matches each shelf's revision, counting skipped snapshots without inventing a bridge time", () => {
  const [home] = viewportCosts([
    {
      viewportMarks: [
        mark("home.publish", 8, { shelf: "recent", revision: 1, bytes: 100, serializeMs: 1 }),
        mark("home.publish", 9, { shelf: "recent", revision: 2, bytes: 200, serializeMs: 3 }),
        mark("home.apply", 10, { shelf: "other", revision: 2, decodeMs: 0.1, applyMs: 0.2 }),
        mark("home.apply", 20, { shelf: "recent", revision: 2, decodeMs: 1.5, applyMs: 0.5 }),
      ],
    },
  ]);
  assert.equal(home?.surface, "home");
  assert.equal(home?.published, 2);
  assert.equal(home?.applied, 2);
  assert.equal(home?.paired, 1);
  assert.deepEqual(home?.costs.ackMs, { n: 1, min: 11, p50: 11, p90: 11, p99: 11, max: 11 });
  assert.deepEqual(home?.costs.serializeMs, { n: 2, min: 1, p50: 1, p90: 3, p99: 3, max: 3 });
  assert.equal(home?.costs.bytes?.max, 200);
});

test("separates typed dispatch from JSON size and does not join revisions across restarts", () => {
  const revision = { source: "list-1", revision: 1 };
  const [list] = viewportCosts([
    {
      viewportMarks: [
        mark("playlists.publish", 11, {
          ...revision,
          rows: 1,
          jsonBytes: 60,
          deltaMs: 2,
          dispatchMs: 0.1,
        }),
      ],
    },
    {
      viewportMarks: [
        mark("playlists.apply", 15, { ...revision, decodeMs: 1, diffMs: 0.5, applyMs: 1 }),
      ],
    },
  ]);
  assert.equal(list?.paired, 0);
  assert.equal(list?.costs.dispatchMs?.p50, 0.1);
  assert.equal(list?.costs.jsonBytes?.p50, 60);
  assert.equal(list?.costs.bytes, undefined);
  assert.equal(list?.costs.serializeMs, undefined);
});
