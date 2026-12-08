import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  orbitSummary,
  otherOrbitsShown,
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
    assert.deepEqual(ids(result.carousels), ["c", "a"]);
    assert.equal(result.carousels[0]?.name, "Name c");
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
    assert.deepEqual(ids(result.carousels), ["fresh"]);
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
