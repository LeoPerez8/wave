import assert from "node:assert/strict";
import test from "node:test";
import {
  PROFILE_FIELDS,
  compareCohorts,
  summarizeLibraryBaseline,
  type LibraryCopy,
} from "./library-baseline.ts";

const copy = (overrides: Partial<LibraryCopy> & Pick<LibraryCopy, "source">): LibraryCopy => ({
  videoId: null,
  title: "Harbor Lights",
  credit: "The Tides",
  album: "Harbor",
  durationMs: 200_000,
  genre: null,
  ...overrides,
});

test("counts a download, an imported copy and a saved stream of one recording once, with their overlap", () => {
  const result = summarizeLibraryBaseline(
    [
      copy({ source: "download", videoId: "aaaaaaaaaaa" }),
      copy({ source: "saved-stream", videoId: "aaaaaaaaaaa" }),
      copy({ source: "import", videoId: null, durationMs: 201_000 }),
      copy({ source: "import", title: "Quiet Room", credit: "Other Band", durationMs: 150_000 }),
    ],
    { featureCache: false },
  );
  assert.equal(result.copies, 4);
  assert.equal(result.identifiedRecordings, 2);
  assert.equal(result.duplicateCopies, 2);
  assert.deepEqual(result.bySource, {
    download: { copies: 1, recordings: 1, unresolvedGroups: 0 },
    import: { copies: 2, recordings: 2, unresolvedGroups: 0 },
    "saved-stream": { copies: 1, recordings: 1, unresolvedGroups: 0 },
  });
  assert.deepEqual(result.sourceOverlaps, { import: 1, "download+import+saved-stream": 1 });
});

test("keeps edits, remixes and live performances as recordings of their own", () => {
  const result = summarizeLibraryBaseline(
    [
      copy({ source: "download", videoId: "aaaaaaaaaaa" }),
      copy({ source: "download", videoId: "bbbbbbbbbbb", title: "Harbor Lights (Radio Edit)" }),
      copy({ source: "download", videoId: "ccccccccccc", title: "Harbor Lights (Remix)" }),
      copy({ source: "download", videoId: "ddddddddddd", title: "Harbor Lights (Live)" }),
    ],
    { featureCache: false },
  );
  assert.equal(result.identifiedRecordings, 4);
  assert.equal(result.duplicateCopies, 0);
  assert.deepEqual(result.versionMarked, { live: 1, remix: 1 });
});

test("shows unresolved groups and keeps them in conservative bounds", () => {
  const result = summarizeLibraryBaseline(
    [
      copy({
        source: "download",
        videoId: "aaaaaaaaaaa",
        fields: { energy: 0.7, acousticness: 0.2, valence: 0.5 },
      }),
      copy({ source: "import", title: "Quiet Room", credit: "Other Band", durationMs: 150_000 }),
      // One video id, titles that disagree: an unresolved group of two copies.
      copy({ source: "download", videoId: "eeeeeeeeeee", title: "Northern Song", credit: "Fjord" }),
      copy({
        source: "saved-stream",
        videoId: "eeeeeeeeeee",
        title: "Southern Song",
        credit: "Fjord",
      }),
    ],
    { featureCache: true },
  );
  assert.equal(result.identifiedRecordings, 2);
  assert.equal(result.unresolvedGroups, 1);
  assert.equal(result.unresolvedCopies, 2);
  assert.equal(result.bySource["saved-stream"]?.unresolvedGroups, 1);
  // Lower: 1 complete over 2 identified + 2 unresolved copies counted as recordings of their own.
  // Upper: the other identified recording (unknown in the cache) and both unresolved copies could be complete.
  assert.deepEqual(result.completeCoreProfile, {
    recordings: 1,
    ofIdentified: 0.5,
    lowerBound: 1 / 4,
    upperBound: 4 / 4,
    lowerDenominator: 4,
    upperDenominator: 4,
  });
});

test("tells an unavailable cache from a miss, pending, cleared and unknown field", () => {
  const unavailable = summarizeLibraryBaseline([copy({ source: "download" })], {
    featureCache: false,
  });
  assert.deepEqual(unavailable.fields.energy, {
    available: 0,
    miss: 0,
    pending: 0,
    cleared: 0,
    unknown: 0,
    unavailable: 1,
  });
  const cached = summarizeLibraryBaseline(
    [
      copy({ source: "download", videoId: "aaaaaaaaaaa", fields: { energy: 0.4 } }),
      copy({ source: "download", videoId: "bbbbbbbbbbb", title: "B", states: { energy: "miss" } }),
      copy({
        source: "download",
        videoId: "ccccccccccc",
        title: "C",
        states: { energy: "pending" },
      }),
      copy({
        source: "download",
        videoId: "ddddddddddd",
        title: "D",
        states: { energy: "cleared" },
      }),
      copy({ source: "download", videoId: "fffffffffff", title: "F" }),
    ],
    { featureCache: true },
  );
  assert.deepEqual(cached.fields.energy, {
    available: 1,
    miss: 1,
    pending: 1,
    cleared: 1,
    unknown: 1,
    unavailable: 0,
  });
  assert.deepEqual(Object.keys(cached.fields), [...PROFILE_FIELDS]);
  // A miss and a clear can't become complete; pending and unknown might.
  assert.equal(cached.completeCoreProfile.upperBound, 3 / 5);
});

test("a listener's clear outranks a cached value on another copy", () => {
  const result = summarizeLibraryBaseline(
    [
      copy({ source: "download", videoId: "aaaaaaaaaaa", fields: { energy: 0.4 } }),
      copy({ source: "saved-stream", videoId: "aaaaaaaaaaa", states: { energy: "cleared" } }),
    ],
    { featureCache: true },
  );
  assert.equal(result.fields.energy.cleared, 1);
  assert.equal(result.fields.energy.available, 0);
});

test("needs energy, acousticness and valence together for a complete profile", () => {
  const result = summarizeLibraryBaseline(
    [
      copy({ source: "download", videoId: "aaaaaaaaaaa", fields: { energy: 0.4, valence: 0.3 } }),
      copy({ source: "saved-stream", videoId: "aaaaaaaaaaa", fields: { acousticness: 0.9 } }),
      copy({
        source: "download",
        videoId: "bbbbbbbbbbb",
        title: "Other",
        fields: { energy: 0.4, valence: 0.3, tempo: 120 },
      }),
    ],
    { featureCache: true },
  );
  assert.equal(result.completeCoreProfile.recordings, 1);
  assert.equal(result.fields.tempo.available, 1);
  assert.equal(result.fields.acousticness.available, 1);
});

test("counts track-supported styles by evidence origin, each recording once", () => {
  const result = summarizeLibraryBaseline(
    [
      copy({
        source: "download",
        videoId: "aaaaaaaaaaa",
        styleClaims: [{ origin: "tag", styles: ["Deep House"] }],
      }),
      copy({
        source: "import",
        videoId: "aaaaaaaaaaa",
        styleClaims: [{ origin: "tag", styles: ["Deep House"] }],
      }),
      copy({
        source: "download",
        videoId: "bbbbbbbbbbb",
        title: "Other",
        styleClaims: [
          { origin: "tag", styles: ["Bossa Nova"] },
          { origin: "apple-track", styles: ["Bossa Nova", "MPB"] },
        ],
      }),
      copy({ source: "download", videoId: "ccccccccccc", title: "None", styleClaims: [] }),
    ],
    { featureCache: false },
  );
  assert.deepEqual(result.styles, {
    recordings: 2,
    byOrigin: {
      "apple-track": { recordings: 1, styles: 2 },
      tag: { recordings: 2, styles: 2 },
    },
    multipleOrigins: 1,
  });
});

test("copy order changes no aggregate", () => {
  const copies = [
    copy({ source: "download", videoId: "aaaaaaaaaaa", fields: { energy: 0.1 } }),
    copy({ source: "saved-stream", videoId: "aaaaaaaaaaa", states: { valence: "pending" } }),
    copy({ source: "download", videoId: "eeeeeeeeeee", title: "Northern Song", credit: "Fjord" }),
    copy({ source: "import", videoId: "eeeeeeeeeee", title: "Southern Song", credit: "Fjord" }),
    copy({
      source: "import",
      title: "Quiet Room",
      credit: "Other Band",
      styleClaims: [{ origin: "tag", styles: ["Dub"] }],
    }),
  ];
  const forward = summarizeLibraryBaseline(copies, { featureCache: true });
  assert.deepEqual(
    summarizeLibraryBaseline([...copies].reverse(), { featureCache: true }),
    forward,
  );
  assert.deepEqual(
    summarizeLibraryBaseline([copies[2]!, copies[0]!, copies[4]!, copies[1]!, copies[3]!], {
      featureCache: true,
    }),
    forward,
  );
});

test("an empty Library has no shares rather than zero or a division error", () => {
  const empty = summarizeLibraryBaseline([], { featureCache: false });
  assert.deepEqual(empty.completeCoreProfile, {
    recordings: 0,
    ofIdentified: null,
    lowerBound: null,
    upperBound: null,
    lowerDenominator: 0,
    upperDenominator: 0,
  });
  assert.deepEqual(empty.bySource, {});
  assert.equal(empty.fields.energy.unavailable, 0);
});

test("compares a frozen cohort with the grown Library by recording", () => {
  const frozen = [
    copy({ source: "unknown", videoId: "aaaaaaaaaaa" }),
    copy({ source: "unknown", videoId: "bbbbbbbbbbb", title: "Left Behind" }),
  ];
  const current = [
    copy({ source: "download", videoId: "aaaaaaaaaaa" }),
    copy({ source: "import", videoId: null }),
    copy({ source: "download", videoId: "ccccccccccc", title: "Brand New" }),
    copy({ source: "download", videoId: "eeeeeeeeeee", title: "Northern Song", credit: "Fjord" }),
    copy({
      source: "saved-stream",
      videoId: "eeeeeeeeeee",
      title: "Southern Song",
      credit: "Fjord",
    }),
  ];
  const expected = { shared: 1, onlyFrozen: 1, onlyCurrent: 1, unresolvedGroups: 1 };
  assert.deepEqual(compareCohorts(frozen, current), expected);
  assert.deepEqual(compareCohorts([...frozen].reverse(), [...current].reverse()), expected);
  assert.deepEqual(compareCohorts([], []), {
    shared: 0,
    onlyFrozen: 0,
    onlyCurrent: 0,
    unresolvedGroups: 0,
  });
});

test("the upper bound allows every unresolved copy to be a distinct complete recording", () => {
  const result = summarizeLibraryBaseline(
    [
      copy({ source: "import", title: "Known miss", states: { energy: "miss" } }),
      copy({ source: "download", videoId: "aaaaaaaaaaa", title: "One" }),
      copy({ source: "saved-stream", videoId: "aaaaaaaaaaa", title: "Two" }),
    ],
    { featureCache: true },
  );
  assert.equal(result.completeCoreProfile.upperBound, 2 / 3);
});
