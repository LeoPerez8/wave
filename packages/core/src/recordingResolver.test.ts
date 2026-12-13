import assert from "node:assert/strict";
import { test } from "node:test";
import { resolveRecordingCandidate, type RecordingCandidate } from "./index.ts";

const song: RecordingCandidate = {
  id: "wave-1",
  title: "Teardrop",
  credit: "Massive Attack",
  album: "Mezzanine",
  durationMs: 331_000,
  source: "reccobeats",
  isrc: null,
  musicBrainzRecordingId: null,
  videoId: "video-not-an-isrc",
};

test("a unique compatible metadata candidate can be accepted with provenance", () => {
  assert.deepEqual(
    resolveRecordingCandidate({ ...song, id: "query", isrc: null, musicBrainzRecordingId: null }, [
      song,
    ]),
    { verdict: "matched", candidateId: "wave-1", basis: "metadata", source: "reccobeats" },
  );
});

test("video IDs are never confused with ISRCs", () => {
  assert.deepEqual(
    resolveRecordingCandidate({ ...song, id: "query", isrc: null, musicBrainzRecordingId: null }, [
      { ...song, id: "other", title: "Different song", isrc: null },
    ]),
    { verdict: "abstained", reason: "noCompatibleCandidate" },
  );
});

test("a tie between compatible metadata candidates is rejected", () => {
  assert.deepEqual(
    resolveRecordingCandidate({ ...song, id: "query", isrc: null, musicBrainzRecordingId: null }, [
      song,
      { ...song, id: "wave-2", source: "other" },
    ]),
    { verdict: "abstained", reason: "ambiguousCandidates" },
  );
});

test("incompatible editions and conflicting ISRCs cannot fall back to metadata", () => {
  const query = { ...song, id: "query", isrc: "GBAYE0601498" };
  assert.deepEqual(
    resolveRecordingCandidate(query, [{ ...song, id: "live", title: "Teardrop (Live)" }]),
    { verdict: "abstained", reason: "noCompatibleCandidate" },
  );
  assert.deepEqual(
    resolveRecordingCandidate(query, [{ ...song, id: "different-isrc", isrc: "USRC17607839" }]),
    { verdict: "abstained", reason: "noCompatibleCandidate" },
  );
});

test("matching ISRCs retain their evidence basis only when metadata agrees", () => {
  assert.deepEqual(
    resolveRecordingCandidate({ ...song, id: "query", isrc: "GBAYE0601498" }, [
      { ...song, id: "known", isrc: "GBAYE0601498" },
    ]),
    { verdict: "matched", candidateId: "known", basis: "isrc", source: "reccobeats" },
  );
});

test("matching trusted IDs with conflicting metadata are rejected", () => {
  assert.deepEqual(
    resolveRecordingCandidate({ ...song, id: "query", isrc: "GBAYE0601498" }, [
      { ...song, id: "bad-edition", title: "Teardrop (Live)", isrc: "GBAYE0601498" },
    ]),
    { verdict: "abstained", reason: "identityConflict" },
  );
  assert.deepEqual(
    resolveRecordingCandidate(
      {
        ...song,
        id: "query",
        isrc: null,
        musicBrainzRecordingId: "12345678-1234-4234-8234-123456789abc",
      },
      [
        {
          ...song,
          id: "bad-mbid",
          title: "Teardrop (Live)",
          musicBrainzRecordingId: "12345678-1234-4234-8234-123456789abc",
        },
      ],
    ),
    { verdict: "abstained", reason: "identityConflict" },
  );
});

test("a shared MusicBrainz recording ID is identified as the evidence basis", () => {
  const mbid = "12345678-1234-4234-8234-123456789abc";
  assert.deepEqual(
    resolveRecordingCandidate({ ...song, id: "query", isrc: null, musicBrainzRecordingId: mbid }, [
      { ...song, id: "known", musicBrainzRecordingId: mbid },
    ]),
    {
      verdict: "matched",
      candidateId: "known",
      basis: "musicBrainzRecordingId",
      source: "reccobeats",
    },
  );
});

test("radio edits and distinct named remixes or live takes never collapse", () => {
  for (const [title, other] of [
    ["Teardrop", "Teardrop (Radio Edit)"],
    ["Teardrop (Alpha Remix)", "Teardrop (Beta Remix)"],
    ["Teardrop (Live at Paris)", "Teardrop (Live at London)"],
  ] as const) {
    assert.equal(
      resolveRecordingCandidate({ ...song, title }, [{ ...song, id: "second", title: other }])
        .verdict,
      "abstained",
    );
  }
});

test("contradictory trusted identities prevent a weaker fallback", () => {
  const query = {
    ...song,
    isrc: "GBAYE0601498",
    musicBrainzRecordingId: "12345678-1234-4234-8234-123456789abc",
  };
  assert.equal(
    resolveRecordingCandidate(query, [
      { ...query, id: "mismatch", isrc: "USRC17607839" },
      { ...song, id: "fallback" },
    ]).verdict,
    "abstained",
  );
});
