import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { setImmediate } from "node:timers/promises";

import {
  magicArtistKey,
  recordedPlayContext,
  startMagicQueue,
  type MagicDiscovery,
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
let artist: () => Promise<{ key: string; played: boolean } | null> = async () => null;
let disliked: ReadonlySet<string> = new Set();
let found: MagicDiscovery[] = [];
let chosen: number[] = [];
let stored: string | null = null;
let lines: string[] = [];
const log = createMagicPlayLog({
  session: () => session,
  playedBefore: (play) => playedBefore(play),
  artistPlayedBefore: () => artist(),
  disliked: () => disliked,
  discovered: (discovery) => found.push(discovery),
  chosen: (at) => chosen.push(at),
  storage: {
    getItemSync: () => stored,
    setItemSync: (_key, value) => {
      stored = value;
    },
  },
  random: () => 0,
  log: (level, message) => lines.push(`${level} ${message}`),
});

beforeEach(() => {
  session = HOME;
  playedBefore = async () => false;
  artist = async () => null;
  disliked = new Set();
  found = [];
  chosen = [];
  stored = null;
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
  `info Magic Queue play: start=${start} place=first source=file new=${isNew} genre=unknown end=completed heard=200s queue=00000000`;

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

/** HOME's session with "2" recommended by its first batch. */
const RECOMMENDING: MagicSession = {
  ...HOME,
  picks: { "2": { at: { batch: 1, place: 1 }, fit: "fits" } },
};

test("a line says whether its artist is new and its song was disliked meanwhile", async () => {
  artist = async () => ({ key: "someone", played: false });
  log.started(playOf(HOME));
  disliked = new Set(["1"]);
  log.ended(completed(playOf(HOME)));
  await setImmediate();
  assert.deepEqual(lines, [`${line("home", "yes")} artist=1 newartist=yes disliked=yes`]);
});

test("an artist that can't be read leaves the line without one", async () => {
  artist = () => Promise.reject(new Error("no"));
  log.ended(completed(playOf(HOME)));
  await setImmediate();
  assert.deepEqual(lines, [line("home", "yes")]);
});

test("only a new recommendation heard to the end is a discovery", async () => {
  session = RECOMMENDING;
  const recommended = playOf(RECOMMENDING, { trackId: "2" });
  log.ended(completed(playOf(RECOMMENDING)));
  log.ended({ byNext: true, play: { ...recommended, listenedMs: 50_000, endReason: "skipped" } });
  log.ended(completed(recommended));
  playedBefore = async () => true;
  log.ended(completed(recommended));
  await setImmediate();
  assert.equal(lines.length, 4);
  assert.deepEqual(found, [
    { trackId: "2", startedAt: 1_000, start: "home", source: "file", fit: "fits" },
  ]);
});

test("a recommendation turned down says how, and a song it didn't pick says nothing", () => {
  log.turnedDown(RECOMMENDING, ["2", "9"], "removed");
  log.turnedDown(RECOMMENDING, ["2"], "disliked");
  const said =
    "info Magic Queue turned down: start=home batch=1 place=1 source=file genre=fits by=";
  assert.deepEqual(lines, [`${said}removed`, `${said}disliked`]);
});

test("a play is chosen when it opens the queue started from its song", () => {
  session = RECOMMENDING;
  log.started(playOf(RECOMMENDING));
  log.started(playOf(RECOMMENDING, { trackId: "2", startedAt: 2_000 }));
  log.started(playOf(HOME, { context: { kind: "album", id: "1" }, startedAt: 3_000 }));
  assert.deepEqual(chosen, [1_000]);
});

test("a session's artists keep their numbers in the lines after a restart", async () => {
  stored = JSON.stringify({ session: HOME.id, queue: "00c0ffee", artists: ["other", "someone"] });
  artist = async () => ({ key: "someone", played: true });
  const again = createMagicPlayLog({
    session: () => session,
    playedBefore: async () => true,
    artistPlayedBefore: () => artist(),
    disliked: () => disliked,
    discovered: () => {},
    chosen: () => {},
    storage: { getItemSync: () => stored, setItemSync: () => {} },
    random: () => 0,
    log: (_level, message) => lines.push(message),
  });
  again.ended(completed(playOf(HOME)));
  await setImmediate();
  assert.match(lines[0]!, /queue=00c0ffee artist=2 newartist=no$/);
});
