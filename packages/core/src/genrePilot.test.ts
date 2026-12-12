import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GENRE_PILOT_RULES_VERSION,
  currentRecordingIdentity,
  frozenGenrePilotRows,
  genrePilotBaseline,
  genrePilotCopies,
  type PilotCopy,
} from "./index.ts";

// Synthetic copies; no row comes from a real Library.
const copy = (
  videoId: string | null,
  title: string,
  credit: string,
  durationMs: number | null,
  genre: string | null = null,
  album: string | null = null,
): PilotCopy => ({ videoId, title, credit, album, durationMs, genre });

const copiesOf = (rows: unknown): { copies: PilotCopy[]; skipped: number } => {
  const read = genrePilotCopies(rows);
  assert.notEqual(read, null);
  return read!;
};

test("freezing keeps what the pilot needs, drops the occurrence count and sorts the copies", () => {
  const rows = [
    ["vid-bbbbbbb", "Second Song", "Band B", "Album B", "200000", "Rock", "3"],
    ["vid-aaaaaaa", "First Song", "Band A", "", "180000", "", "1"],
  ];
  const { copies, skipped } = copiesOf(rows);
  assert.equal(skipped, 0);
  assert.deepEqual(frozenGenrePilotRows(copies), [
    ["vid-aaaaaaa", "First Song", "Band A", null, 180000, null],
    ["vid-bbbbbbb", "Second Song", "Band B", "Album B", 200000, "Rock"],
  ]);
  assert.deepEqual(copiesOf(rows.toReversed()).copies, copies);
  // The frozen rows read back as the same copies.
  assert.deepEqual(copiesOf(frozenGenrePilotRows(copies)).copies, copies);
});

test("freezing skips rows that aren't copies and keeps a copy without a video id or length", () => {
  const { copies, skipped } = copiesOf([
    ["", "Local Song", "Band", "Album", "0", "Pop"],
    "not a row",
    ["vid-ccccccc", 42, "Band", "", "1000", ""],
  ]);
  assert.equal(skipped, 2);
  assert.deepEqual(copies, [copy(null, "Local Song", "Band", null, "Pop", "Album")]);
  assert.equal(genrePilotCopies({ rows: [] }), null);
});

test("copies of one video or one recording count once, carrying every genre they have", () => {
  const baseline = genrePilotBaseline([
    copy("vid-1", "Song One", "Band", 180_000, "Rock"),
    copy("vid-1", "Song One", "Band", 180_000, "Alternativo"),
    // A local copy with no video id: same title, a shared artist, a length within 3 s.
    copy(null, "Song One (Remastered 2011)", "Band feat. Guest", 181_500),
    copy("vid-2", "Song Two", "Band", 200_000),
  ]);
  assert.equal(baseline.rulesVersion, GENRE_PILOT_RULES_VERSION);
  assert.equal(baseline.inputCopies, 4);
  assert.equal(baseline.identifiedRecordings, 2);
  assert.equal(baseline.unresolvedIdentities, 0);
  assert.equal(baseline.identifiedWithGenre, 1);
  assert.equal(baseline.identifiedMissingGenre, 1);
  assert.deepEqual(
    baseline.recordings.map((r) => [r.status, r.copies, r.genres]),
    [
      ["identified", [0, 1, 2], ["Rock", "Alternativo"]],
      ["identified", [3], []],
    ],
  );
});

test("a live take, a remix or another artist's song of the same name stays its own recording", () => {
  const baseline = genrePilotBaseline([
    copy("vid-1", "Song", "Band", 180_000, "Rock"),
    copy("vid-2", "Song (Live)", "Band", 180_000),
    copy("vid-3", "Song (Remix)", "Band", 180_000),
    copy("vid-4", "Song", "Someone Else", 180_000),
    copy("vid-5", "Song", "Band", 240_000),
  ]);
  assert.equal(baseline.identifiedRecordings, 5);
  assert.equal(baseline.identifiedMissingGenre, 4);
});

test("copies chained together that aren't all one recording stay unresolved", () => {
  // A matches B and B matches C by length, but A and C are 5 s apart.
  const baseline = genrePilotBaseline([
    copy(null, "Song", "Band", 180_000, "Pop"),
    copy(null, "Song", "Band", 182_500),
    copy(null, "Song", "Band", 185_000),
    copy("vid-9", "Other", "Band", 100_000, "Pop"),
  ]);
  assert.equal(baseline.inputCopies, 4);
  assert.equal(baseline.identifiedRecordings, 1);
  assert.equal(baseline.unresolvedIdentities, 1);
  assert.equal(baseline.unresolvedCopies, 3);
  assert.equal(baseline.identifiedWithGenre, 1);
  assert.equal(baseline.identifiedMissingGenre, 0);
  assert.deepEqual(baseline.recordings[0], {
    status: "unresolved",
    copies: [0, 1, 2],
    genres: ["Pop"],
    reasons: ["chain"],
  });
  assert.equal(baseline.unresolvedReasons.chain, 1);
});

test("a blank genre or a bare ID3v1 number is no genre, as the Library reads tags", () => {
  const baseline = genrePilotBaseline([
    copy("vid-1", "One", "Band", 1000, "  "),
    copy("vid-2", "Two", "Band", 1000, "(17)"),
    copy("vid-3", "Three", "Band", 1000, "(17)Rock"),
  ]);
  assert.deepEqual(
    baseline.recordings.map((r) => r.genres),
    [[], [], ["Rock"]],
  );
  assert.equal(baseline.identifiedMissingGenre, 2);
});

test("the same copies in another order give the same decisions and totals", () => {
  const copies = [
    copy("vid-1", "Song", "Band", 180_000, "Rock"),
    copy(null, "Song", "Band", 180_500),
    copy("vid-2", "Other", "Band", 90_000),
  ];
  const frozen = copiesOf(frozenGenrePilotRows(copies)).copies;
  const reordered = copiesOf(frozenGenrePilotRows(copies.toReversed())).copies;
  assert.deepEqual(genrePilotBaseline(reordered), genrePilotBaseline(frozen));
});

test("another identity rule plugs in through the same seam", () => {
  const copies = [
    copy("vid-1", "Song", "Band", 180_000, "Rock"),
    copy(null, "Song", "Band", 180_000),
  ];
  assert.equal(genrePilotBaseline(copies, currentRecordingIdentity).identifiedRecordings, 1);
  const videoIdOnly = {
    keys: currentRecordingIdentity.keys,
    compare: (a: PilotCopy, b: PilotCopy) =>
      a.videoId !== null && a.videoId === b.videoId
        ? ({ verdict: "same" } as const)
        : ({ verdict: "different" } as const),
  };
  const baseline = genrePilotBaseline(copies, videoIdOnly);
  assert.equal(baseline.identifiedRecordings, 2);
  assert.equal(baseline.identifiedMissingGenre, 1);
});
