import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  orbitSummary,
  otherOrbitsShown,
  editOtherOrbitsChoice,
  orbitSongCover,
  otherOrbitsReadDue,
  readOrbitCovers,
  storedOrbitCovers,
  parseKeptOtherOrbits,
  readOtherOrbitsChoice,
  sameOtherOrbitsChoice,
  storedKeptOtherOrbits,
  storedOtherOrbitsChoice,
  type OrbitSongSource,
  type OrbitSummary,
  type ServedOrbit,
} from "./index.ts";

const DAY = 86_400_000;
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

const SUMMARY: OrbitSummary = orbitSummary({
  at: NOW - DAY,
  orbit: Array.from({ length: 9 }, (_, n) => song(n)),
  taste: { at: NOW, songs: new Map(), artists: new Map(), genres: new Map() },
  dislikes: [],
  librarySong: () => undefined,
})!;

const served = (accountId: string, summary: Partial<OrbitSummary> = {}): ServedOrbit => ({
  accountId,
  name: `Name ${accountId}`,
  photo: null,
  summary: { ...SUMMARY, ...summary },
});

const shown = (chosen: readonly string[], summaries: readonly ServedOrbit[]) =>
  otherOrbitsShown({ chosen, served: summaries, self: "me", now: NOW });

const ids = (orbits: readonly { readonly accountId: string }[]) => orbits.map((o) => o.accountId);

describe("Other orbits", () => {
  test("shows the chosen people's carousels in the chosen order", () => {
    const result = shown(["c", "a"], [served("a"), served("b"), served("c")]);
    assert.deepEqual(ids(result.carousels.map((carousel) => carousel.orbit)), ["c", "a"]);
    assert.equal(result.carousels[0]?.orbit.name, "Name c");
  });

  test("leaves out a private, stale or short orbit, and the owner's own", () => {
    const result = shown(
      ["private", "stale", "short", "me", "fresh"],
      [
        served("stale", { at: NOW - 15 * DAY }),
        served("short", { orbit: SUMMARY.orbit.slice(0, 8) }),
        served("me"),
        served("fresh", { at: NOW - 14 * DAY }),
      ],
    );
    assert.deepEqual(ids(result.carousels.map((carousel) => carousel.orbit)), ["fresh"]);
  });

  test("lists in Edit every served orbit, the chosen first in order, those gone as unavailable", () => {
    const result = shown(
      ["stale", "gone", "b"],
      [
        served("a"),
        served("b"),
        served("me"),
        served("stale", { at: NOW - 20 * DAY }),
        served("c"),
      ],
    );
    assert.deepEqual(
      result.edit.map((entry) => [entry.accountId, entry.chosen, entry.available]),
      [
        ["stale", true, false],
        ["gone", true, false],
        ["b", true, true],
        ["a", false, true],
        ["c", false, true],
      ],
    );
    assert.equal(result.edit[1]?.served, null);
    assert.equal(result.edit[2]?.served?.name, "Name b");
  });

  test("invites the owner only while nobody chosen shows and someone's orbit is served", () => {
    assert.equal(shown([], [served("a")]).invitation, true);
    assert.equal(shown(["gone"], [served("a")]).invitation, true);
    assert.equal(shown(["a"], [served("a")]).invitation, false);
    assert.equal(shown([], []).invitation, false);
    assert.equal(shown([], [served("me")]).invitation, false);
    assert.equal(shown([], [served("a", { at: NOW - 30 * DAY })]).invitation, false);
  });
});

describe("the people chosen for Other orbits, as stored and synced", () => {
  test("reads back in the chosen order, and nobody chosen stores nothing", () => {
    const stored = storedOtherOrbitsChoice(["c", "a", "b"]);
    assert.deepEqual(readOtherOrbitsChoice(stored), ["c", "a", "b"]);
    assert.equal(storedOtherOrbitsChoice([]), null);
    assert.deepEqual(readOtherOrbitsChoice(null), []);
  });

  test("reads anything unreadable as nobody chosen, and a repeated id once", () => {
    assert.deepEqual(readOtherOrbitsChoice("not json"), []);
    assert.deepEqual(readOtherOrbitsChoice('{"a":1}'), []);
    assert.deepEqual(readOtherOrbitsChoice('["a", 3, "b", "a", ""]'), ["a", "b"]);
  });

  test("is the same choice only with the same people in the same order", () => {
    assert.equal(sameOtherOrbitsChoice(["a", "b"], ["a", "b"]), true);
    assert.equal(sameOtherOrbitsChoice([], []), true);
    assert.equal(sameOtherOrbitsChoice(["a", "b"], ["b", "a"]), false);
    assert.equal(sameOtherOrbitsChoice(["a", "b"], ["a"]), false);
  });
});

describe("editing who Other orbits shows", () => {
  test("adds a person at the end, removes one, and moves one to where it's dropped", () => {
    assert.deepEqual(editOtherOrbitsChoice(["a", "b"], { add: "c" }), ["a", "b", "c"]);
    assert.deepEqual(editOtherOrbitsChoice(["a", "b", "c"], { remove: "b" }), ["a", "c"]);
    assert.deepEqual(editOtherOrbitsChoice(["a", "b", "c"], { move: { from: 2, to: 0 } }), [
      "c",
      "a",
      "b",
    ]);
  });

  test("adding someone already chosen leaves the choice as it is", () => {
    assert.deepEqual(editOtherOrbitsChoice(["a", "b"], { add: "a" }), ["a", "b"]);
  });
});

describe("the served orbits kept on the phone", () => {
  test("read back as they were kept, with when they were read", () => {
    const kept = { readAt: NOW, orbits: [served("a"), { ...served("b"), photo: "https://p/b" }] };
    assert.deepEqual(parseKeptOtherOrbits(storedKeptOtherOrbits(kept)), kept);
  });

  test("nothing kept, or anything unreadable, reads as nothing kept", () => {
    assert.equal(storedKeptOtherOrbits(null), null);
    assert.equal(parseKeptOtherOrbits(null), null);
    assert.equal(parseKeptOtherOrbits("not json"), null);
    assert.equal(parseKeptOtherOrbits('{"version":1,"orbits":[]}'), null);
  });

  test("an orbit kept unreadable is left out, the others kept", () => {
    const stored = JSON.parse(storedKeptOtherOrbits({ readAt: NOW, orbits: [served("a")] })!);
    stored.orbits.push({ accountId: "b", name: "B", photo: null, summary: { at: NOW } });
    stored.orbits.push({ accountId: 3, name: "C", photo: null, summary: SUMMARY });
    assert.deepEqual(ids(parseKeptOtherOrbits(JSON.stringify(stored))!.orbits), ["a"]);
  });
});

const MINUTE = 60_000;

/** Whether a read is due with the summaries read at [readAt] (null: none kept). */
const due = (
  readAt: number | null,
  at: { now?: number; reading?: boolean; retryAt?: number | null } = {},
) =>
  otherOrbitsReadDue(readAt === null ? null : { readAt, orbits: [] }, {
    now: at.now ?? NOW,
    reading: at.reading ?? false,
    retryAt: at.retryAt ?? null,
  });

describe("when Home reads the served orbits again", () => {
  test("with nothing kept, at once", () => {
    assert.equal(due(null), true);
  });

  test("at most every 10 minutes", () => {
    assert.equal(due(NOW - 9 * MINUTE), false);
    assert.equal(due(NOW - 10 * MINUTE), true);
  });

  test("when the clock went back since the last read", () => {
    assert.equal(due(NOW + MINUTE), true);
  });

  test("never while a read goes on, nor before a failed read's retry time", () => {
    assert.equal(due(null, { reading: true }), false);
    assert.equal(due(null, { retryAt: NOW + MINUTE }), false);
    assert.equal(due(null, { retryAt: NOW }), true);
  });
});

describe("an orbit song card's cover", () => {
  const streamed = { ...SUMMARY.orbit[0]!, videoId: "dQw4w9WgXcQ" };
  const unstreamed = { ...SUMMARY.orbit[0]!, videoId: null };

  test("is the owner's own cover when the Library has the song", () => {
    assert.equal(
      orbitSongCover(streamed, { library: "file:///covers/1.jpg", lookedUp: "https://d/1.jpg" }),
      "file:///covers/1.jpg",
    );
  });

  test("else the song's YouTube thumbnail, else the shared artwork lookup's", () => {
    assert.equal(
      orbitSongCover(streamed, { lookedUp: "https://d/1.jpg" }),
      "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
    );
    assert.equal(orbitSongCover(unstreamed, { lookedUp: "https://d/1.jpg" }), "https://d/1.jpg");
    assert.equal(orbitSongCover(unstreamed, {}), undefined);
  });
});

describe("the orbit songs' covers kept on the phone", () => {
  test("read back by recording key, the Library's and the lookup's", () => {
    const covers = new Map([
      ["mine", { library: "file:///covers/1.jpg" }],
      ["found", { lookedUp: "https://d/2.jpg" }],
      ["both", { library: "file:///covers/3.jpg", lookedUp: "https://d/3.jpg" }],
    ]);
    assert.deepEqual(readOrbitCovers(storedOrbitCovers(covers)), covers);
  });

  test("none kept stores nothing, and anything unreadable reads as none", () => {
    assert.equal(storedOrbitCovers(new Map()), null);
    assert.deepEqual(readOrbitCovers(null), new Map());
    assert.deepEqual(readOrbitCovers("not json"), new Map());
    assert.deepEqual(
      readOrbitCovers('{"version":1,"covers":[["a",3,null],["b",null,null],["c","file:///c"]]}'),
      new Map([["c", { library: "file:///c" }]]),
    );
  });
});
