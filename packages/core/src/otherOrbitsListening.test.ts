import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  collaborationAnswer,
  isCollaborationRequest,
  LISTENING_READ_MS,
  LISTENING_UNKNOWN_LENGTH_MS,
  listeningCall,
  listeningReadDue,
  orbitSummary,
  otherOrbitsShown,
  parseServedListening,
  type KeptListening,
  type ListeningRow,
  type ListeningStart,
  type OrbitSongSource,
  type OrbitSummary,
  type ServedOrbit,
} from "./index.ts";

const DAY = 86_400_000;
const MINUTE = 60_000;
const NOW = 1_800_000_000_000;

const source = (n: number): OrbitSongSource => ({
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
  orbit: Array.from({ length: 9 }, (_, n) => source(n)),
  taste: { at: NOW, songs: new Map(), artists: new Map(), genres: new Map() },
  dislikes: [],
  librarySong: () => undefined,
})!;

const served = (accountId: string): ServedOrbit => ({
  accountId,
  name: `Name ${accountId}`,
  photo: null,
  summary: SUMMARY,
});

const SONG: ListeningStart = {
  recordingKey: "civil war|guns n' roses",
  videoId: "4mWbwT4Dlvg",
  title: "Civil War",
  credit: "Guns N' Roses",
  album: "Use Your Illusion II",
  durationMs: 4 * MINUTE,
};

const row = (accountId: string, ago: number, song: ListeningStart = SONG): ListeningRow => ({
  accountId,
  song,
  startedAt: NOW - ago,
});

/** The service served [rows] at its time [NOW], read on the phone at [readAt]. */
const kept = (rows: readonly ListeningRow[], readAt = NOW): KeptListening => ({
  readAt,
  served: { now: NOW, listening: rows },
});

const shown = (
  chosen: readonly string[],
  listening: KeptListening | null,
  { orbits = chosen.map(served), now = NOW } = {},
) => otherOrbitsShown({ chosen, served: orbits, self: "me", now, listening });

/** Each carousel as its account and its line: the state, and the minutes once listened. */
const lines = (result: ReturnType<typeof shown>) =>
  result.carousels.map(({ orbit, line }) =>
    line === null
      ? [orbit.accountId, null]
      : line.kind === "listening"
        ? [orbit.accountId, "listening"]
        : [orbit.accountId, "listened", line.minutes],
  );

describe("the line under a person's name in Other orbits", () => {
  test("says listening from the song's start until its length has passed", () => {
    assert.deepEqual(lines(shown(["a"], kept([row("a", 0)]))), [["a", "listening"]]);
    assert.deepEqual(lines(shown(["a"], kept([row("a", 4 * MINUTE - 1)]))), [["a", "listening"]]);
  });

  test("says listened, in whole minutes since the start, once the length has passed", () => {
    assert.deepEqual(lines(shown(["a"], kept([row("a", 4 * MINUTE)]))), [["a", "listened", 4]]);
    assert.deepEqual(lines(shown(["a"], kept([row("a", 23 * MINUTE + 59_999)]))), [
      ["a", "listened", 23],
    ]);
    assert.deepEqual(lines(shown(["a"], kept([row("a", 59 * MINUTE)]))), [["a", "listened", 59]]);
  });

  test("the latest song stays after an hour and disappears when the service clears it", () => {
    assert.deepEqual(lines(shown(["a"], kept([row("a", 60 * MINUTE)]))), [["a", "listened", 60]]);
    assert.deepEqual(lines(shown(["a"], kept([row("a", 31 * DAY)]))), [
      ["a", "listened", 31 * 24 * 60],
    ]);
    assert.deepEqual(lines(shown(["a"], kept([]))), [["a", null]]);
    assert.deepEqual(lines(shown(["a"], kept([row("a", DAY)]), { orbits: [] })), []);
  });

  test("a long recording is live until its duration passes, even beyond an hour", () => {
    const concert = { ...SONG, durationMs: 90 * MINUTE };
    assert.deepEqual(lines(shown(["a"], kept([row("a", 70 * MINUTE, concert)]))), [
      ["a", "listening"],
    ]);
    assert.deepEqual(lines(shown(["a"], kept([row("a", 90 * MINUTE, concert)]))), [
      ["a", "listened", 90],
    ]);
  });

  test("counts from the service's time, gone on by as long as the phone waited since the read", () => {
    // Read a minute before the phone's now: the service's time is a minute on as well.
    const read = kept([row("a", 3 * MINUTE + 30_000)], NOW - MINUTE);
    assert.deepEqual(lines(shown(["a"], read)), [["a", "listened", 4]]);
    // The phone's clock far off the service's changes nothing.
    const off = kept([row("a", 2 * MINUTE)], NOW + 7 * DAY);
    assert.deepEqual(lines(shown(["a"], off, { now: NOW + 7 * DAY })), [["a", "listening"]]);
  });

  test("a song of unknown length counts as listening for a typical song's length", () => {
    const unknown = { ...SONG, durationMs: null };
    assert.deepEqual(
      lines(shown(["a"], kept([row("a", LISTENING_UNKNOWN_LENGTH_MS - 1, unknown)]))),
      [["a", "listening"]],
    );
    assert.deepEqual(lines(shown(["a"], kept([row("a", LISTENING_UNKNOWN_LENGTH_MS, unknown)]))), [
      ["a", "listened", LISTENING_UNKNOWN_LENGTH_MS / MINUTE],
    ]);
  });

  test("carries the song as an orbit song, to play it the way one is", () => {
    const [carousel] = shown(["a"], kept([row("a", 0)])).carousels;
    assert.deepEqual(carousel?.line, {
      kind: "listening",
      song: { ...SONG, albumArtist: SONG.credit },
    });
  });

  test("with nothing read, no carousel has a line, in the chosen order", () => {
    assert.deepEqual(lines(shown(["b", "a"], null)), [
      ["b", null],
      ["a", null],
    ]);
  });
});

describe("the order of Other orbits with Listening now", () => {
  test("the listening first, then those with a previous song, then the rest as chosen", () => {
    const result = shown(
      ["marina", "caio", "teo", "bia", "ana"],
      kept([
        row("caio", 2 * DAY),
        row("teo", MINUTE),
        row("ana", 2 * MINUTE),
        row("bia", 61 * MINUTE),
      ]),
    );
    assert.deepEqual(lines(result), [
      ["teo", "listening"],
      ["ana", "listening"],
      ["caio", "listened", 2880],
      ["bia", "listened", 61],
      ["marina", null],
    ]);
  });
});

describe("who Listening now shows", () => {
  test("only people whose carousel shows: a hidden, unserved or own account's row is ignored", () => {
    const result = shown(
      ["a", "unserved", "me"],
      kept([row("a", 0), row("hidden", 0), row("unserved", 0), row("me", 0)]),
      { orbits: [served("a"), served("hidden"), served("me")] },
    );
    assert.deepEqual(lines(result), [["a", "listening"]]);
    assert.deepEqual(
      result.edit.map((entry) => entry.accountId),
      ["a", "unserved", "hidden"],
    );
  });

  test("an account served twice goes by its latest start", () => {
    const result = shown(["a"], kept([row("a", 30 * MINUTE), row("a", 0), row("a", 10 * MINUTE)]));
    assert.deepEqual(lines(result), [["a", "listening"]]);
  });
});

/** `GET /v1/listening`'s answer holding [listening], at the service's time [now]. */
const body = (listening: readonly unknown[], now: unknown = NOW) =>
  parseServedListening({ now, listening });

describe("the starts the service serves", () => {
  test("read as served, with the service's time", () => {
    assert.deepEqual(body([row("a", MINUTE)]), { now: NOW, listening: [row("a", MINUTE)] });
  });

  test("drop a malformed row and keep the others", () => {
    const good = row("a", MINUTE);
    assert.deepEqual(
      body([
        good,
        null,
        "a",
        { ...good, accountId: "" },
        { ...good, accountId: 3 },
        { ...good, startedAt: "now" },
        { ...good, startedAt: Number.NaN },
        { ...good, song: { ...SONG, title: 4 } },
        { ...good, song: { ...SONG, recordingKey: "" } },
        { accountId: "b", startedAt: NOW },
      ]),
      { now: NOW, listening: [good] },
    );
  });

  test("are nothing without the service's time or a list", () => {
    assert.equal(body([], "later"), null);
    assert.equal(parseServedListening({ now: NOW }), null);
    assert.equal(parseServedListening([]), null);
    assert.equal(parseServedListening(null), null);
  });

  test("come from GET /v1/listening, which the phone may send", () => {
    const call = listeningCall();
    assert.deepEqual(call.request, { method: "GET", path: "/v1/listening", body: null });
    assert.equal(isCollaborationRequest(call.request.method, call.request.path), true);
    assert.deepEqual(
      collaborationAnswer(call, 200, JSON.stringify({ now: NOW, listening: [row("a", 0), 7] })),
      { type: "done", value: { now: NOW, listening: [row("a", 0)] } },
    );
    assert.equal(collaborationAnswer(call, 200, "{}").type, "failed");
  });
});

/** Whether a repeat read is due with the starts read at [readAt] (null: none kept). */
const due = (
  readAt: number | null,
  at: { now?: number; reading?: boolean; retryAt?: number | null; why?: "focus" | "repeat" } = {},
) =>
  listeningReadDue(readAt === null ? null : kept([], readAt), {
    now: at.now ?? NOW,
    reading: at.reading ?? false,
    retryAt: at.retryAt ?? null,
    why: at.why ?? "repeat",
  });

describe("when Home reads Listening now again", () => {
  test("with nothing kept, at once", () => {
    assert.equal(due(null), true);
  });

  test("every 60 seconds while Home stays focused", () => {
    assert.equal(LISTENING_READ_MS, MINUTE);
    assert.equal(due(NOW - MINUTE + 1), false);
    assert.equal(due(NOW - MINUTE), true);
  });

  test("when the clock went back since the last read", () => {
    assert.equal(due(NOW + 1), true);
  });

  test("never while a read goes on, nor before a failed read's next try", () => {
    assert.equal(due(null, { reading: true }), false);
    assert.equal(due(NOW - 2 * MINUTE, { reading: true }), false);
    assert.equal(due(null, { retryAt: NOW + 1 }), false);
    assert.equal(due(null, { retryAt: NOW }), true);
  });

  test("Home coming into focus always reads, unless a read goes on", () => {
    assert.equal(due(NOW - 1, { why: "focus" }), true, "a read a moment ago");
    assert.equal(due(null, { why: "focus", retryAt: NOW + MINUTE }), true, "a failed read's wait");
    assert.equal(due(NOW - 1, { why: "focus", reading: true }), false);
  });
});
