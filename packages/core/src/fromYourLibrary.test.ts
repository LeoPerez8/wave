import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  fromYourLibrary,
  playlistPlays,
  RECENT_WINDOW_DAYS,
  smartPlayContext,
  type PlaylistPlayEvent,
} from "./index.ts";

const DAY_MS = 86_400_000;
const NOW = Date.UTC(2026, 10, 20, 12);
const WINDOW_START = NOW - RECENT_WINDOW_DAYS * DAY_MS;
/** Well before the window. */
const LONG_AGO = NOW - 90 * DAY_MS;

const play = (
  playlistId: number | string,
  startedAt: number,
  more: Partial<PlaylistPlayEvent> = {},
): PlaylistPlayEvent => ({
  context: { kind: "playlist", id: String(playlistId) },
  startedAt,
  counted: true,
  ...more,
});

const times = (count: number, playlistId: number, startedAt: number): PlaylistPlayEvent[] =>
  Array.from({ length: count }, (_, index) => play(playlistId, startedAt + index));

const playlist = (id: number, name = `playlist ${id}`) => ({ id, name, sort: name });

/** The section's playlist ids for [events], over playlists 1 to [count]. */
const section = (events: readonly PlaylistPlayEvent[], count = 6): number[] =>
  fromYourLibrary(
    Array.from({ length: count }, (_, index) => playlist(index + 1)),
    playlistPlays(events, NOW),
  ).map(({ id }) => id);

describe("From your library", () => {
  test("the most played of all time come first, however recent the plays are", () => {
    assert.deepEqual(
      section(
        [
          ...times(9, 1, LONG_AGO),
          ...times(20, 2, LONG_AGO),
          ...times(1, 3, NOW - DAY_MS),
          ...times(12, 4, NOW - DAY_MS),
        ],
        4,
      ),
      [2, 4, 1, 3],
    );
  });

  test("playlists never played come last, by name", () => {
    assert.deepEqual(
      fromYourLibrary(
        [playlist(1, "b"), playlist(2, "a"), playlist(3, "c")],
        playlistPlays([play(3, NOW - DAY_MS)], NOW),
      ).map(({ id }) => id),
      [3, 2, 1],
    );
    assert.deepEqual(section([], 3), [1, 2, 3]);
  });

  test("every playlist is listed", () => {
    assert.equal(section([play(40, LONG_AGO)], 40).length, 40);
  });

  test("a play at the window's first instant is recent, one a millisecond older is not", () => {
    assert.deepEqual(
      playlistPlays([play(1, WINDOW_START), play(2, WINDOW_START - 1)], NOW).map(
        ({ id, recentPlays, plays }) => ({ id, recentPlays, plays }),
      ),
      [
        { id: 1, recentPlays: 1, plays: 1 },
        { id: 2, recentPlays: 0, plays: 1 },
      ],
    );
  });

  test("a play counts for a playlist only when its play context is that playlist", () => {
    assert.deepEqual(
      section([
        play(1, NOW - DAY_MS, { context: { kind: "album", id: "1" } }),
        play(2, NOW - DAY_MS, { context: { kind: "home", id: "most-played" } }),
        play(3, NOW - DAY_MS, { context: null }),
        play(4, NOW - DAY_MS, { context: { kind: "playlist", id: null } }),
        play(5, NOW - DAY_MS),
      ]),
      [5, 1, 2, 3, 4, 6],
    );
  });

  test("plays from a smart playlist count for none of the owner's playlists", () => {
    const smart = { context: smartPlayContext("just-arrived") };
    assert.deepEqual(
      playlistPlays(
        times(3, 1, NOW - DAY_MS).map((p) => ({ ...p, ...smart })),
        NOW,
      ),
      [],
    );
    assert.deepEqual(section([play(1, NOW - DAY_MS, smart), play(2, NOW - DAY_MS)], 2), [2, 1]);
  });

  test("a play that isn't counted adds nothing", () => {
    assert.deepEqual(section([play(2, NOW - DAY_MS, { counted: false })], 2), [1, 2]);
    assert.deepEqual(
      section(
        [
          ...times(2, 1, NOW - DAY_MS),
          play(2, NOW - DAY_MS),
          ...times(5, 2, NOW - DAY_MS).map((event) => ({ ...event, counted: false })),
        ],
        2,
      ),
      [1, 2],
    );
  });

  test("plays from a playlist the owner no longer has show nothing", () => {
    assert.deepEqual(section([...times(4, 99, NOW - DAY_MS), play(1, LONG_AGO)], 1), [1]);
  });

  test("equal plays fall back to the latest play, then the name", () => {
    assert.deepEqual(section([play(1, NOW - 2 * DAY_MS), play(2, NOW - DAY_MS)], 2), [2, 1]);
    assert.deepEqual(
      fromYourLibrary(
        [playlist(1, "b"), playlist(2, "a")],
        playlistPlays([play(1, LONG_AGO), play(2, LONG_AGO)], NOW),
      ).map(({ id }) => id),
      [2, 1],
    );
  });

  test("the order doesn't depend on the order plays or playlists arrive in", () => {
    const events = [
      ...times(2, 1, LONG_AGO),
      ...times(2, 2, NOW - DAY_MS),
      ...times(4, 3, LONG_AGO),
      play(4, NOW - DAY_MS),
    ];
    const playlists = [1, 2, 3, 4].map((id) => playlist(id));
    assert.deepEqual(
      fromYourLibrary(playlists.toReversed(), playlistPlays(events.toReversed(), NOW)),
      fromYourLibrary(playlists, playlistPlays(events, NOW)),
    );
  });
});
