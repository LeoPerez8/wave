import { candidateReach } from "./candidate-reach.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
const copy = {
  title: "Song",
  credit: "Band",
  album: null,
  videoId: "video000001",
  durationMs: 200000,
  genre: null,
  source: "download" as const,
};
const miss = { id: "x", matchedRows: 0, isrcs: [], featureRows: 0, references: {} };
test("a retry adds one candidate group even when copies have different codes", () => {
  const report = candidateReach(
    [copy, copy],
    ["x", "y"],
    [miss, { ...miss, id: "y" }],
    [
      { id: "x", matched: 2, codes: ["USAAA2400001"] },
      { id: "y", matched: 1, codes: ["USAAA2400002"] },
    ],
  );
  assert.equal(report.all.total, 1);
  assert.equal(report.all.initial, 0);
  assert.equal(report.all.combined, 1);
  assert.equal(report.all.oneCode, 0);
});
test("an existing hit cannot be counted twice and missing logs stay in the denominator", () => {
  const report = candidateReach(
    [copy, { ...copy, title: "Other", videoId: "video000002" }],
    ["x", undefined],
    [{ ...miss, matchedRows: 2, isrcs: ["USAAA2400001"] }],
    [{ id: "x", matched: 1, codes: ["USAAA2400002"] }],
  );
  assert.equal(report.all.total, 2);
  assert.equal(report.all.initial, 1);
  assert.equal(report.all.combined, 1);
  assert.equal(report.all.oneCode, 1);
});

test("count ten dimensions on the same code and distinguish ambiguous profiles", () => {
  const complete = {
    energy: 0,
    valence: 0,
    acousticness: 0,
    mode: 0,
    key: 0,
    liveness: 0,
    danceability: 0,
    instrumentalness: 0,
    speechiness: 0,
    tempo: 90,
  };
  const code = "USAAA2400001";
  const profiles = new Map([[code, complete]]);
  const result = candidateReach(
    [copy],
    ["x"],
    [{ ...miss, matchedRows: 2, isrcs: [code, "USAAA2400002"] }],
    [],
    profiles,
  );
  assert.equal(result.all.anyTen, 1);
  assert.equal(result.all.singleTen, 0);
  const partial = candidateReach(
    [copy],
    ["x"],
    [{ ...miss, matchedRows: 1, isrcs: [code.toLowerCase()] }],
    [],
    new Map([[code, { energy: 0, valence: 0, acousticness: 0 }]]),
  );
  assert.equal(partial.all.singleTriple, 1);
  assert.equal(partial.all.singleTen, 0);
});
