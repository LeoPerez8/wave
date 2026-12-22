import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { setImmediate } from "node:timers/promises";

import {
  magicArtistKey,
  recordedPlayContext,
  startMagicQueue,
  type MagicSession,
  type PlayEnd,
  type PlayEvent,
} from "@wave/core";

import { recordPlay, songPlayedBefore, updatePlay } from "@wave/client/db/playHistory";
import { addTrack, closeTestDatabase, openTestDatabase } from "@wave/client/testing";

import { createMagicPlayLog } from "./magicPlayLog.ts";

const sessionOf = (id: string, startedFrom: MagicSession["startedFrom"]): MagicSession =>
  startMagicQueue(
    { kind: "track", id: "1", title: "Invented" },
    [{ trackId: "1", artists: [magicArtistKey("Someone")], genre: null, style: null }],
    { id, random: () => 0, startedFrom: startedFrom! },
  )!.session;

const HOME = sessionOf("a", "home");
const SEARCH = sessionOf("b", "search");

let session: MagicSession | null = HOME;
let playedBefore: (play: PlayEvent) => Promise<boolean> = async () => false;
let lines: string[] = [];
const log = createMagicPlayLog({
  session: () => session,
  playedBefore: (play) => playedBefore(play),
  log: (level, message) => lines.push(`${level} ${message}`),
});

beforeEach(() => {
  session = HOME;
  playedBefore = async () => false;
  lines = [];
});

const playOf = (from: MagicSession, over: Partial<PlayEvent> = {}): PlayEvent => ({
  trackId: "1",
  context: recordedPlayContext({ kind: "magic", id: from.id }, from),
  startedAt: 1_000,
  listenedMs: 0,
  durationMs: 200_000,
  endReason: "interrupted",
  counted: false,
  source: "phone",
  ...over,
});

const completed = (play: PlayEvent): PlayEnd => ({
  byNext: false,
  play: { ...play, listenedMs: 200_000, endReason: "completed", counted: true },
});

const line = (start: string, isNew: "yes" | "no") =>
  `info Magic Queue play: start=${start} place=first source=file new=${isNew} genre=unknown end=completed heard=200s`;

test("a play writes one line, once it ends", async () => {
  log.started(playOf(HOME));
  await setImmediate();
  assert.deepEqual(lines, []);
  log.ended(completed(playOf(HOME)));
  await setImmediate();
  assert.deepEqual(lines, [line("home", "yes")]);
});

test("a song played before isn't new", async () => {
  playedBefore = async () => true;
  log.started(playOf(HOME));
  log.ended(completed(playOf(HOME)));
  await setImmediate();
  assert.deepEqual(lines, [line("home", "no")]);
});

test("a play keeps the queue it started in when another replaces it", async () => {
  log.started(playOf(HOME));
  session = SEARCH;
  log.ended(completed(playOf(HOME)));
  await setImmediate();
  assert.deepEqual(lines, [line("home", "yes")]);
});

test("a slow read of the song's plays holds nothing back, and its line comes after", async () => {
  let answer = (_played: boolean): void => {};
  playedBefore = () => new Promise((resolve) => (answer = resolve));
  log.started(playOf(HOME));
  log.ended(completed(playOf(HOME)));
  await setImmediate();
  assert.deepEqual(lines, []);
  answer(false);
  await setImmediate();
  assert.deepEqual(lines, [line("home", "yes")]);
});

test("a failed read never throws, and says only that the play has no line", async () => {
  playedBefore = () => Promise.reject(new Error("no such song: Invented"));
  log.started(playOf(HOME));
  await setImmediate();
  log.ended(completed(playOf(HOME)));
  await setImmediate();
  assert.deepEqual(lines, ["warn Magic Queue play not logged: its earlier plays couldn't be read"]);
});

test("a play that went on through a restart logs at its end", async () => {
  log.ended(completed(playOf(HOME)));
  await setImmediate();
  assert.deepEqual(lines, [line("home", "yes")]);
});

test("a song lined up by hand, from another queue or already playing writes no line", async () => {
  const byHand = playOf(HOME, { context: null });
  log.started(byHand);
  log.ended(completed(byHand));
  session = null;
  const before = playOf(HOME, { context: { kind: "album", id: "1" }, startedAt: 2_000 });
  log.started(before);
  // A Magic Queue started from the song playing keeps it playing.
  session = HOME;
  log.ended(completed(before));
  await setImmediate();
  assert.deepEqual(lines, []);
});

for (const late of [false, true])
  test(`a song's earlier plays, read ${late ? "once this one counted" : "as this one starts"}, leave it out`, async () => {
    const db = await openTestDatabase();
    try {
      const trackId = String(addTrack(db, { title: "Invented" }));
      for (const isNew of ["yes", "no"] as const) {
        lines = [];
        let read = (): void => {};
        const turn = new Promise<void>((resolve) => (read = resolve));
        playedBefore = async (play) => {
          await turn;
          return songPlayedBefore(db, play);
        };
        const play = playOf(HOME, { trackId, startedAt: isNew === "yes" ? 1_000 : 900_000 });
        // The history holds a play before anyone hears it started.
        const row = recordPlay(db, play);
        log.started(play);
        if (!late) read();
        await setImmediate();
        updatePlay(db, row, completed(play).play);
        log.ended(completed(play));
        read();
        await setImmediate();
        assert.deepEqual(lines, [line("home", isNew)]);
      }
    } finally {
      closeTestDatabase(db);
    }
  });
