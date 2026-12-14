import assert from "node:assert/strict";
import test from "node:test";
import { auditAlternatives, independentPages, provisionalReach } from "./profile-coverage.ts";

const track = (id: string, isrc: string | null, title = "North") => ({
  id,
  isrc,
  title,
  credit: "Example",
  album: "One",
  durationMs: 180000,
  videoId: null,
  musicBrainzRecordingId: null,
  source: "catalog",
});
test("verification excludes entire pages containing a development label, even on a different release", () => {
  const label = track("1", "USAAA2400001");
  const fresh = track("2", "USAAA2400002");
  const pages = independentPages([[label]], [[{ ...label, id: "3" }, fresh], [fresh]]);
  assert.deepEqual(pages, [[fresh]]);
});

test("unverified hits stay separate and unknown entries break both adjacent pairs across pages", () => {
  const copy = { ...track("1", null), genre: null, source: "download" as const };
  const other = { ...copy, title: "South" };
  const report = provisionalReach(
    [copy, copy, other],
    ["a", "a", "b"],
    [
      {
        id: "a",
        matchedRows: 2,
        featureRows: 1,
        isrcs: ["USAAA2400001"],
        references: { energy: 0, acousticness: 1, valence: 0.5 },
      },
      {
        id: "b",
        matchedRows: 1,
        featureRows: 1,
        isrcs: ["USAAA2400002"],
        references: { energy: 1, acousticness: 0.2, valence: 0.5 },
      },
    ],
    [
      [
        ["0", "1"],
        ["unknown", "1", "1"],
      ],
    ],
  );
  assert.deepEqual(report.all, { recordings: 2, logged: 2, complete: 2, singleton: 1 });
  assert.deepEqual(report.first, { pairs: 1, complete: 1, singleton: 0 });
  assert.deepEqual(report.append, { pairs: 3, complete: 1, singleton: 1 });
});
test("the strict alternative keeps ties unknown and rejects a shorter cut", () => {
  const original = track("1", "USAAA2400001");
  const copy = { ...original, id: "2" };
  const cut = { ...track("3", "USAAA2400003"), durationMs: 178000 };
  const audit = auditAlternatives([[original, copy, cut]], true);
  assert.equal(audit.all.ties, 2);
  assert.equal(auditAlternatives([[original, cut]], true).all.abstained, 2);
  assert.equal(auditAlternatives([[original, copy]], true).all.correct, 1);
});

test("a unique wrong edition is an error even when all matching metadata agrees", () => {
  const original = track("1", "USAAA2400001");
  const alternative = track("2", "USAAA2400002");
  const counts = auditAlternatives([[original, alternative, track("3", null, "South")]]);
  assert.equal(counts.all.wrong, 2);
  assert.equal(counts.all.correct, 0);
  assert.equal(counts.all.absent, 2);
});
