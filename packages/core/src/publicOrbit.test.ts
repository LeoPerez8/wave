import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  orbitSummary,
  publicOrbitSentAfter,
  publicOrbitSummary,
  publicOrbitStep,
  publicOrbitTrackIds,
  readPublicProfile,
  readPublicProfileNoticeSeen,
  writePublicProfile,
  writePublicProfileNoticeSeen,
  type PublicOrbitSeed,
  type OrbitSongSource,
  type OrbitSummary,
  type PublicOrbitInput,
} from "./index.ts";

const HOUR = 3_600_000;
const NOW = 1_800_000_000_000;

const song = (n: number): OrbitSongSource => ({
  title: `Song ${n}`,
  credit: "Artist",
  album: null,
  albumArtist: "Artist",
  discNumber: null,
  trackNumber: null,
  durationMs: null,
  videoId: null,
});

const summaryOf = (at: number, first = 0): OrbitSummary =>
  orbitSummary({
    at,
    orbit: Array.from({ length: 9 }, (_, n) => song(first + n)),
    taste: { at, songs: new Map(), artists: new Map(), genres: new Map() },
    dislikes: [],
    librarySong: () => undefined,
  })!;

const SUMMARY = summaryOf(NOW);

const input = (over: Partial<PublicOrbitInput> = {}): PublicOrbitInput => ({
  signedIn: true,
  publicProfile: true,
  noticeSeen: true,
  sent: null,
  changed: true,
  now: NOW,
  ...over,
});

describe("The public orbit", () => {
  test("is built, then sent, while the profile is public and its notice seen", () => {
    assert.deepEqual(publicOrbitStep(input()), { kind: "build" });
    const step = publicOrbitStep(input({ summary: SUMMARY }));
    assert.equal(step.kind, "put");
    assert.equal(step.kind === "put" && step.summary, SUMMARY);
  });

  test("sends nothing, not even a removal, before the notice is seen or signed out", () => {
    for (const over of [{ noticeSeen: false }, { signedIn: false }]) {
      assert.deepEqual(publicOrbitStep(input(over)), { kind: "wait" });
      assert.deepEqual(publicOrbitStep(input({ ...over, summary: SUMMARY })), { kind: "wait" });
      assert.deepEqual(publicOrbitStep(input({ ...over, summary: null })), { kind: "wait" });
      assert.deepEqual(publicOrbitStep(input({ ...over, publicProfile: false })), {
        kind: "wait",
      });
    }
  });

  test("a private profile removes the summary at once, without building one, and then waits", () => {
    const justSent: PublicOrbitInput["sent"] = { kind: "put", at: NOW - 1, fingerprint: "x" };
    for (const sent of [null, justSent]) {
      assert.deepEqual(publicOrbitStep(input({ publicProfile: false, sent })), {
        kind: "remove",
        sent: { kind: "removed" },
      });
    }
    assert.deepEqual(publicOrbitStep(input({ publicProfile: false, sent: { kind: "removed" } })), {
      kind: "wait",
    });
  });

  test("goes out at most once an hour, without building in between", () => {
    const sent: PublicOrbitInput["sent"] = { kind: "put", at: NOW, fingerprint: "x" };
    const later = summaryOf(NOW + HOUR - 1, 5);
    assert.deepEqual(publicOrbitStep(input({ sent, now: NOW + HOUR - 1 })), { kind: "wait" });
    assert.deepEqual(publicOrbitStep(input({ sent, now: NOW + HOUR - 1, summary: later })), {
      kind: "wait",
    });
    assert.deepEqual(publicOrbitStep(input({ sent, now: NOW + HOUR })), { kind: "build" });
    // A clock set back doesn't hold the summary until it catches up.
    assert.deepEqual(publicOrbitStep(input({ sent, now: NOW - 1 })), { kind: "build" });
    // After a removal, the next summary goes out at once.
    assert.deepEqual(publicOrbitStep(input({ sent: { kind: "removed" } })), { kind: "build" });
  });

  test("goes out only when it differs from the last one sent", () => {
    const first = publicOrbitStep(input({ summary: SUMMARY }));
    assert.ok(first.kind === "put");
    const later = NOW + 2 * HOUR;
    // Nothing moved it: no build at all.
    assert.deepEqual(publicOrbitStep(input({ sent: first.sent, now: later, changed: false })), {
      kind: "wait",
    });
    // Built again, the same songs and taste at another time: nothing to send.
    assert.deepEqual(
      publicOrbitStep(input({ sent: first.sent, now: later, summary: summaryOf(later) })),
      { kind: "wait" },
    );
    const other = summaryOf(later, 1);
    const step = publicOrbitStep(input({ sent: first.sent, now: later, summary: other }));
    assert.deepEqual(step.kind === "put" && step.summary, other);
    assert.ok(step.kind === "put" && step.sent.kind === "put" && step.sent.at === later);
  });

  test("a summary the service refuses holds the next one back an hour, then goes out again", () => {
    const step = publicOrbitStep(input({ summary: SUMMARY }));
    assert.ok(step.kind === "put");
    const refused = publicOrbitSentAfter(step, "refused");
    // Within the hour nothing is built or sent, moved or not.
    for (const changed of [true, false]) {
      assert.deepEqual(publicOrbitStep(input({ sent: refused, now: NOW + HOUR - 1, changed })), {
        kind: "wait",
      });
    }
    // After it, the same summary is built and sent again, even with nothing moved.
    const later = NOW + HOUR;
    assert.deepEqual(publicOrbitStep(input({ sent: refused, now: later, changed: false })), {
      kind: "build",
    });
    const again = publicOrbitStep(
      input({ sent: refused, now: later, changed: false, summary: summaryOf(later) }),
    );
    assert.equal(again.kind, "put");
    // A summary the service took is kept as sent.
    assert.deepEqual(publicOrbitSentAfter(step, "done"), step.sent);
  });

  test("a removal the service refuses or takes counts as done", () => {
    const step = publicOrbitStep(input({ publicProfile: false }));
    assert.ok(step.kind === "remove");
    for (const outcome of ["done", "refused"] as const) {
      assert.deepEqual(publicOrbitSentAfter(step, outcome), { kind: "removed" });
    }
  });

  test("an account with no orbit has its summary removed once", () => {
    const sent: PublicOrbitInput["sent"] = { kind: "put", at: NOW - 2 * HOUR, fingerprint: "x" };
    for (const before of [null, sent]) {
      assert.deepEqual(publicOrbitStep(input({ sent: before, summary: null })), {
        kind: "remove",
        sent: { kind: "removed" },
      });
    }
    assert.deepEqual(publicOrbitStep(input({ sent: { kind: "removed" }, summary: null })), {
      kind: "wait",
    });
    assert.deepEqual(publicOrbitStep(input({ sent: { kind: "removed" }, changed: false })), {
      kind: "wait",
    });
    // A phone that never sent anything builds once, moved or not.
    assert.deepEqual(publicOrbitStep(input({ changed: false })), { kind: "build" });
  });
});

const librarySeed = (id: number, title: string): PublicOrbitSeed => ({
  source: "library",
  song: {
    id,
    title,
    artist: "Daft Punk",
    album: "Discovery",
    durationMs: 200_000,
    discNumber: 1,
    trackNumber: id,
  },
});

describe("The public orbit's summary", () => {
  const streamed: PublicOrbitSeed = {
    source: "stream",
    song: {
      videoId: "abc",
      title: "Get Lucky",
      artists: ["Daft Punk", "Pharrell Williams", "Nile Rodgers"],
      album: null,
      durationMs: null,
    },
  };
  const orbit = [streamed, ...Array.from({ length: 8 }, (_, n) => librarySeed(n + 1, `Song ${n}`))];
  const sources = {
    at: NOW,
    orbit,
    taste: {
      at: NOW,
      songs: new Map([
        ["2", 3],
        ["yt:xyz", 2],
        ["77", 1],
      ]),
      artists: new Map([["daft punk", 4]]),
      genres: new Map(),
    },
    dislikes: [
      { key: "yt:bad", dislikedAt: NOW - 2 },
      { key: "40", dislikedAt: NOW - 1 },
    ],
  };
  const tracks = new Map([
    [1, { recordingKey: "kept 1", videoId: null, albumArtist: "Daft Punk" }],
    [2, { recordingKey: "kept 2", videoId: "def", albumArtist: "Daft Punk" }],
    [40, { recordingKey: "kept 40", videoId: null, albumArtist: "Air" }],
    [4, { recordingKey: null, videoId: null, albumArtist: "" }],
  ]);

  test("reads the Library songs its orbit, taste and dislikes name, each once", () => {
    assert.deepEqual(
      [...publicOrbitTrackIds(sources)].sort((a, b) => a - b),
      [1, 2, 3, 4, 5, 6, 7, 8, 40, 77],
    );
  });

  test("names Library songs by the key they were stored with, and streamed ones by their video", () => {
    const summary = publicOrbitSummary(sources, tracks);
    assert.ok(summary !== null);
    assert.equal(summary.at, NOW);
    assert.deepEqual(summary.orbit[0], {
      recordingKey: summary.orbit[0]!.recordingKey,
      videoId: "abc",
      title: "Get Lucky",
      credit: "Daft Punk, Pharrell Williams & Nile Rodgers",
      album: null,
      albumArtist: "Daft Punk, Pharrell Williams & Nile Rodgers",
      durationMs: null,
    });
    assert.deepEqual(summary.orbit[1], {
      recordingKey: "kept 1",
      videoId: null,
      title: "Song 0",
      credit: "Daft Punk",
      album: "Discovery",
      albumArtist: "Daft Punk",
      durationMs: 200_000,
    });
    assert.equal(summary.orbit[2]!.videoId, "def");
    // A song the read didn't find goes by its tags' key, under its credit.
    assert.equal(summary.orbit[3]!.albumArtist, "Daft Punk");
    assert.notEqual(summary.orbit[3]!.recordingKey, summary.orbit[4]!.recordingKey);
    // An album without an artist credit, or a song not keyed yet, goes by its own.
    assert.equal(summary.orbit[4]!.albumArtist, "Daft Punk");
    assert.ok(!summary.orbit[4]!.recordingKey.startsWith("kept"));
    assert.deepEqual(summary.taste.songs, [
      ["kept 2", 3],
      ["yt:xyz", 2],
    ]);
    assert.deepEqual(summary.disliked, ["kept 40", "yt:bad"]);
  });

  test("is none without 9 songs in orbit", () => {
    assert.equal(publicOrbitSummary({ ...sources, orbit: orbit.slice(1) }, tracks), null);
  });

  test("leaves a Library song's missing album out", () => {
    const albumless = (album: string): PublicOrbitSeed => {
      const seed = librarySeed(1, "Loose");
      return seed.source === "library" ? { ...seed, song: { ...seed.song, album } } : seed;
    };
    for (const album of ["", "Unknown Album"]) {
      const summary = publicOrbitSummary(
        { ...sources, orbit: [...orbit.slice(1), albumless(album)] },
        tracks,
      );
      assert.equal(summary?.orbit[8]!.album, null);
    }
  });
});

describe("The Public profile settings", () => {
  test("the switch is on until turned off, and the notice unseen until seen", () => {
    assert.equal(readPublicProfile(null), true);
    assert.equal(readPublicProfile(undefined), true);
    assert.equal(readPublicProfile(writePublicProfile(true)), true);
    assert.equal(readPublicProfile(writePublicProfile(false)), false);
    assert.equal(writePublicProfile(true), null);
    assert.equal(readPublicProfileNoticeSeen(null), false);
    assert.equal(readPublicProfileNoticeSeen(writePublicProfileNoticeSeen(true)), true);
    assert.equal(readPublicProfileNoticeSeen(writePublicProfileNoticeSeen(false)), false);
  });
});
