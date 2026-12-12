import assert from "node:assert/strict";
import { test } from "node:test";
import {
  genrePilotBaseline,
  genrePilotCoverage,
  genrePilotFill,
  type GenrePilotDecision,
  type GenrePilotLabelSource,
  type PilotCopy,
} from "./index.ts";

// Synthetic copies; no row comes from a real Library.
const copy = (
  videoId: string | null,
  title: string,
  credit: string,
  album: string | null,
  genre: string | null = null,
  durationMs: number | null = 200_000,
): PilotCopy => ({ videoId, title, credit, album, durationMs, genre });

const LABEL: GenrePilotLabelSource = {
  source: "library-label",
  origin: "deezer-album",
  version: "snapshot-1",
  rights: "origin's terms",
};

const fill = (copies: readonly PilotCopy[]) => {
  const baseline = genrePilotBaseline(copies);
  return { baseline, ...genrePilotFill(copies, baseline, LABEL) };
};

/** The decision for the recording holding copy [index]. */
const decisionOf = (
  result: { decisions: readonly GenrePilotDecision[] },
  copies: readonly PilotCopy[],
  title: string,
) => {
  const index = copies.findIndex((c) => c.title === title);
  const decision = result.decisions.find((d) => d.copies.includes(index));
  assert.ok(decision, `no decision for ${title}`);
  return decision;
};

test("a gap with a label on the same album and artist is provisional and never applied", () => {
  const copies = [
    copy("vid-a", "Song A", "Band", "Album", "Rock"),
    copy("vid-b", "Song B", "Band", "Album"),
  ];
  const result = fill(copies);
  const gap = decisionOf(result, copies, "Song B");
  assert.equal(gap.outcome, "provisional");
  assert.equal(gap.reason, "albumOnly");
  assert.deepEqual(gap.genres, ["Rock"]);
  assert.deepEqual(gap.before, []);
  assert.deepEqual(gap.after, []);
  assert.deepEqual(gap.evidence, [
    {
      source: "library-label",
      origin: "deezer-album",
      version: "snapshot-1",
      rights: "origin's terms",
      scope: "albumEdition",
    },
  ]);
  // Recording 0 holds Song A.
  assert.deepEqual(gap.from, { albumEdition: [0], artist: [] });
});

test("many recordings repeating one album label are one origin and stay provisional", () => {
  const copies = [
    copy("vid-a", "Song A", "Band", "Album", "Pop"),
    copy("vid-b", "Song B", "Band", "Album", "Pop"),
    copy("vid-c", "Song C", "Band", "Album", "Pop"),
    copy("vid-d", "Song D", "Band", "Album"),
  ];
  const gap = decisionOf(fill(copies), copies, "Song D");
  assert.equal(gap.outcome, "provisional");
  assert.equal(gap.reason, "albumOnly");
  assert.equal(gap.from.albumEdition.length, 3);
});

test("a label by the same artist on another album is artist evidence only", () => {
  const copies = [
    copy("vid-a", "Song A", "Band feat. Guest", "First Album", "Samba"),
    copy("vid-b", "Song B", "Band", "Second Album"),
    copy("vid-c", "Song C", "Other Band", "Second Album", "Rock"),
  ];
  const result = fill(copies);
  const gap = decisionOf(result, copies, "Song B");
  assert.equal(gap.outcome, "provisional");
  assert.equal(gap.reason, "artistOnly");
  assert.deepEqual(gap.genres, ["Samba"]);
  // Another artist's album of the same name says nothing about this one.
  assert.deepEqual(gap.from.albumEdition, []);
  assert.equal(gap.from.artist.length, 1);
});

test("a gap no cleared source speaks to stays unknown", () => {
  const copies = [copy("vid-a", "Song A", "Band", "Album"), copy(null, "Song Z", "Solo", null)];
  const result = fill(copies);
  for (const title of ["Song A", "Song Z"]) {
    const gap = decisionOf(result, copies, title);
    assert.equal(gap.outcome, "unknown");
    assert.equal(gap.reason, "noEvidence");
    assert.deepEqual(gap.evidence, []);
    assert.deepEqual(gap.after, []);
  }
});

test("a recording with a label keeps it untouched, whatever its album says", () => {
  const copies = [
    copy("vid-a", "Song A", "Band", "Album", "Samba/Pagode"),
    copy("vid-b", "Song B", "Band", "Album", "Rock"),
    copy("vid-c", "Song C", "Band", "Album", "Rock"),
  ];
  const result = fill(copies);
  const kept = decisionOf(result, copies, "Song A");
  assert.equal(kept.preserved, true);
  assert.equal(kept.reason, "fileTag");
  assert.deepEqual(
    kept.evidence.map((used) => used.rights),
    ["listener"],
  );
  assert.deepEqual(kept.before, ["Samba/Pagode"]);
  assert.deepEqual(kept.after, ["Samba/Pagode"]);
  assert.deepEqual(kept.from, { albumEdition: [], artist: [] });
  assert.deepEqual(result.checks.preservedChanged, []);
  assert.deepEqual(result.checks.unconfirmedApplied, []);
});

test("unresolved copies get no decision and lend no evidence", () => {
  const copies = [
    // One video id, titles that disagree: unresolved.
    copy("vid-x", "Song X", "Band", "Album", "Rock"),
    copy("vid-x", "Another Song", "Band", "Album", "Rock"),
    copy("vid-b", "Song B", "Band", "Album"),
  ];
  const result = fill(copies);
  assert.equal(result.baseline.unresolvedIdentities, 1);
  assert.equal(result.decisions.length, result.baseline.identifiedRecordings);
  const gap = decisionOf(result, copies, "Song B");
  assert.equal(gap.outcome, "unknown");
});

test("every identified recording gets one decision, ordered as the baseline's recordings", () => {
  const copies = [
    copy("vid-a", "Song A", "Band", "Album", "Rock"),
    copy("vid-a", "Song A", "Band", "Album"),
    copy("vid-b", "Song B", "Band", "Album"),
    copy(null, "Song C", "Solo", null),
  ];
  const result = fill(copies);
  assert.deepEqual(
    result.decisions.map((d) => d.recording),
    [0, 1, 2],
  );
  assert.deepEqual(result.decisions[0]!.copies, [0, 1]);
});

test("the coverage report splits the gaps into four outcomes that add up", () => {
  const copies = [
    copy("vid-a", "Song A", "Band", "Album", "Rock"),
    copy("vid-b", "Song B", "Band", "Album"),
    copy("vid-c", "Song C", "Band", "Other Album"),
    copy(null, "Song Z", "Solo", null),
  ];
  const { coverage, checks } = fill(copies);
  assert.deepEqual(coverage, {
    missingAtBaseline: 3,
    confirmed: 0,
    provisional: 2,
    conflicting: 0,
    unknown: 1,
    confirmedShare: { confirmed: 0, of: 3 },
    reasons: { albumOnly: 1, artistOnly: 1, noEvidence: 1 },
  });
  assert.equal(checks.outcomesAddUp, true);
});

/** A hand-built decision, for counting alone. */
const decision = (
  outcome: GenrePilotDecision["outcome"],
  reason: GenrePilotDecision["reason"],
  before: string[] = [],
): GenrePilotDecision => ({
  recording: 0,
  copies: [0],
  before,
  outcome,
  reason,
  genres: [],
  evidence: [],
  from: { albumEdition: [], artist: [] },
  preserved: before.length > 0,
  after: before,
});

test("coverage counts confirmed and conflicting gaps and ignores preserved recordings", () => {
  const coverage = genrePilotCoverage([
    decision("confirmed", "fileTag", ["Rock"]),
    decision("confirmed", "agreeingEdition"),
    decision("conflicting", "conflictingSources"),
    decision("unknown", "noEvidence"),
    decision("unknown", "noEvidence"),
  ]);
  assert.deepEqual(coverage, {
    missingAtBaseline: 4,
    confirmed: 1,
    provisional: 0,
    conflicting: 1,
    unknown: 2,
    confirmedShare: { confirmed: 1, of: 4 },
    reasons: { agreeingEdition: 1, conflictingSources: 1, noEvidence: 2 },
  });
});

test("the same sample gives the same decisions and totals twice", () => {
  const copies = [
    copy("vid-a", "Song A", "Band", "Album", "Rock"),
    copy("vid-b", "Song B", "Band", "Album", "Pop"),
    copy("vid-c", "Song C", "Band", "Album"),
  ];
  assert.deepEqual(fill(copies), fill(copies));
});
