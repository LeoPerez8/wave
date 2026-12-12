import assert from "node:assert/strict";
import { test } from "node:test";
import {
  compareRecordingCopies,
  genrePilotBaseline,
  strictRecordingIdentity,
  type PilotCopy,
} from "./index.ts";

// Synthetic copies; no row comes from a real Library.
const copy = (
  videoId: string | null,
  title: string,
  credit: string,
  durationMs: number | null,
  album: string | null = null,
  genre: string | null = null,
): PilotCopy => ({ videoId, title, credit, album, durationMs, genre });

const verdict = (a: PilotCopy, b: PilotCopy) => {
  const there = compareRecordingCopies(a, b);
  const back = compareRecordingCopies(b, a);
  assert.deepEqual(back, there, "the comparison doesn't depend on the order");
  return there.verdict === "unresolved" ? there.reason : there.verdict;
};

test("a local copy and a streamed copy of one recording are one", () => {
  const streamed = copy("vid-1", "Song One", "Band & Guest", 180_000, "Album");
  assert.equal(
    verdict(streamed, copy(null, "Song One (Remastered 2011)", "Band feat. Guest", 181_500)),
    "same",
  );
  assert.equal(verdict(streamed, copy(null, "Song One [feat. Guest]", "Band", 178_000)), "same");
});

test("copies without a video id are compared by their tags, editions aside", () => {
  assert.equal(
    verdict(
      copy(null, "Song", "Band", 200_000, "Album"),
      copy(null, "Song", "Band", 201_000, "Album (Deluxe Edition)"),
    ),
    "same",
  );
  assert.equal(
    verdict(
      copy(null, "Song", "Band", 200_000, "Album"),
      copy("vid-2", "Song", "Band", 200_000, "Greatest Hits (Remastered)"),
    ),
    "same",
  );
});

test("the same video id with an agreeing title is one, even with a length unknown", () => {
  assert.equal(
    verdict(copy("vid-1", "Song", "Band", 180_000), copy("vid-1", "Song", "Band", null)),
    "same",
  );
  assert.equal(
    verdict(copy("vid-1", "Song", "Band", 180_000), copy("vid-1", "Song", "", 180_000)),
    "same",
  );
});

test("a video id alone doesn't prove identity: a disagreement is a conflict", () => {
  const song = copy("vid-1", "Song", "Band", 180_000);
  assert.equal(
    verdict(song, copy("vid-1", "Song (Live)", "Band", 180_000)),
    "videoIdTitleConflict",
  );
  assert.equal(verdict(song, copy("vid-1", "Other Song", "Band", 180_000)), "videoIdTitleConflict");
  assert.equal(
    verdict(song, copy("vid-1", "Song", "Someone Else", 180_000)),
    "videoIdCreditConflict",
  );
  assert.equal(verdict(song, copy("vid-1", "Song", "Band", 240_000)), "videoIdLengthConflict");
});

test("a title and credit match alone leaves the copies unresolved", () => {
  assert.equal(
    verdict(copy("vid-1", "Song", "Band", 180_000), copy(null, "Song", "Band", null)),
    "lengthUnknown",
  );
  assert.equal(
    verdict(copy(null, "Song", "Band", null), copy(null, "Song", "Band", null)),
    "lengthUnknown",
  );
});

test("a credit naming nobody or another first artist leaves the copies unresolved", () => {
  assert.equal(
    verdict(copy(null, "Song", "A & B", 180_000), copy(null, "Song", "B & A", 180_000)),
    "creditUnclear",
  );
  assert.equal(
    verdict(copy(null, "Song", "Band", 180_000), copy(null, "Song", "Unknown Artist", 180_000)),
    "creditUnclear",
  );
});

test("covers, remixes, live and other versions stay separate recordings", () => {
  const original = copy("vid-1", "Song", "Band", 180_000, "Album");
  for (const version of [
    copy("vid-2", "Song", "Other Singer", 180_000),
    copy("vid-3", "Song (Remix)", "Band", 180_000),
    copy("vid-4", "Song - Live", "Band", 180_000),
    copy(null, "Song (Acoustic)", "Band", 180_000),
    copy(null, "Song - Acapella", "Band", 180_000),
    copy(null, "Song (Instrumental)", "Band", 180_000),
    copy("vid-5", "Song (Sped Up)", "Band", 180_000),
    copy("vid-6", "Song", "Band", 260_000),
  ])
    assert.equal(verdict(original, version), "different", version.title);
});

test("a lookalike from an album that marks another version stays unresolved", () => {
  const studio = copy(null, "Song", "Band", 180_000, "Album");
  assert.equal(
    verdict(studio, copy(null, "Song", "Band", 181_000, "Live at the Arena")),
    "albumVersion",
  );
  assert.equal(
    verdict(studio, copy(null, "Song", "Band", 180_000, "Album (Acapellas and Instrumentals)")),
    "albumVersion",
  );
  assert.equal(
    verdict(
      copy(null, "Song", "Band", 180_000, "Ao Vivo"),
      copy("vid-1", "Song", "Band", 180_000, "Ao Vivo em Lisboa"),
    ),
    "same",
  );
});

test("the pilot counts each identified recording once and lists unresolved copies with a reason", () => {
  const baseline = genrePilotBaseline(
    [
      copy("vid-1", "Song", "Band", 180_000, "Album", "Rock"),
      copy(null, "Song", "Band", 180_500, "Album", "Pop"),
      copy(null, "Song (Live)", "Band", 180_000, "Album"),
      copy("vid-2", "Other", "Band", 200_000),
      copy(null, "Other", "Band", null, null, "Jazz"),
      copy("vid-3", "Third", "Band", 150_000),
      copy("vid-3", "Fourth", "Band", 150_000),
    ],
    strictRecordingIdentity,
  );
  assert.equal(baseline.inputCopies, 7);
  assert.equal(baseline.identifiedRecordings, 2);
  assert.equal(baseline.identifiedWithSeveralGenres, 1);
  assert.equal(baseline.identifiedMissingGenre, 1);
  assert.equal(baseline.unresolvedIdentities, 2);
  assert.equal(baseline.unresolvedCopies, 4);
  assert.equal(baseline.unresolvedReasons.lengthUnknown, 1);
  assert.equal(baseline.unresolvedReasons.videoIdTitleConflict, 1);
  assert.equal(baseline.unresolvedReasons.chain, 0);
  assert.deepEqual(
    baseline.recordings.map((r) => [r.status, r.copies, r.genres, r.reasons]),
    [
      ["identified", [0, 1], ["Rock", "Pop"], []],
      ["identified", [2], [], []],
      ["unresolved", [3, 4], ["Jazz"], ["lengthUnknown"]],
      ["unresolved", [5, 6], [], ["videoIdTitleConflict"]],
    ],
  );
});
