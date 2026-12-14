import { test } from "node:test";
import assert from "node:assert/strict";
import { auditCodes, uniqueReferences, desktopSupport } from "./code-audit.ts";

const query = {
  title: "Song",
  credit: "Band",
  album: "Record",
  durationMs: 180500,
  code: "USAAA2400001",
};
const rival = { ...query, code: "USAAA2400002" };
test("a withheld code cannot break a tie, even when removing the truth exposes a false match", () => {
  const result = auditCodes([query], [query, rival]);
  assert.equal(result.all.accepted, 0);
  assert.equal(result.all.negatives, 1);
  assert.equal(result.all.falseAccepts, 1);
});
test("rejects a live album and treats a missing provider label as a failure", () => {
  const result = auditCodes(
    [query],
    [
      { ...query, album: "Live at Home" },
      { ...query, code: null },
    ],
  );
  assert.equal(result.plain.accepted, 1);
  assert.equal(result.plain.missing, 1);
  assert.equal(result.plain.correct, 0);
  assert.equal(result.plain.lower95, 0);
});

test("a second code or a shared code disqualifies the recording across both extracts", () => {
  const a = { ...query, rid: 1, source: "benchmark" };
  const b = { ...rival, rid: 2, source: "candidate" };
  assert.deepEqual(uniqueReferences([a, b, { ...a, code: b.code }]), []);
  assert.deepEqual(uniqueReferences([a, { ...a, source: "candidate" }, b]), [a, b]);
});

test("desktop copies count once and a code hit alone cannot verify a live version", () => {
  const copy = { ...query, videoId: "video", genre: null, source: "download" as const };
  const hit = {
    id: "a",
    matchedRows: 1,
    featureRows: 1,
    isrcs: [query.code],
    references: { energy: 0, acousticness: 0, valence: 0 },
  };
  const report = desktopSupport(
    [copy, copy],
    ["a", "a"],
    [hit],
    [{ ...query, album: "Live at Home" }],
  );
  assert.deepEqual(report, { recordings: 1, singletons: 1, knownCode: 1, compatible: 0 });
});
test("the screen needs 100 distinct accepted codes and 30 hard negatives even at perfect agreement", () => {
  const queries = Array.from({ length: 100 }, (_, i) => ({
    ...query,
    title: "Song " + i,
    code: "USAAA" + String(2400000 + i),
  }));
  const negatives = queries
    .slice(0, 30)
    .map((x) => ({ ...x, album: "Live at Home", code: rival.code + "X" }));
  const catalog = [...queries, ...negatives];
  assert.equal(auditCodes(queries, catalog).plain.passesScreen, true);
  assert.equal(auditCodes(queries, catalog.slice(0, -1)).plain.passesScreen, false);
  assert.equal(
    auditCodes([...queries.slice(0, 99), queries[0]!], catalog).plain.passesScreen,
    false,
  );
});
