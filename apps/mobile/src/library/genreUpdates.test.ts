/** #2929: genres a batch replaces on its own, and their Undo, with fake files over a real Library. */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AUTO_FIX_SONGS,
  AUTO_FIX_WEEK_MS,
  FIX_AGAIN_MS,
  FIX_FAILED_AGAIN_MS,
  healthMark,
  identityKey,
  libraryHealth,
  storedGenres,
  type AutoFixBlock,
} from "@wave/core";
import {
  countAutoFixed,
  keepFailedFix,
  keepFixAttempts,
  selectAutoFixSongs,
} from "@wave/client/db/fixAttempts";
import {
  endGenreChange,
  failGenreChange,
  selectUpdatedGenres,
  startGenreChange,
  startGenreUndo,
  unsettledGenreChanges,
} from "@wave/client/db/genreChanges";
import { keepTaggedTrackDecision } from "@wave/client/db/genreClassifications";
import { recordPlay } from "@wave/client/db/playHistory";
import { tracks } from "@wave/client/db/schema";
import { selectLibraryHealthSongs } from "@wave/client/db/tracks";
import { addTrack, openTestDatabase, type TestDatabase } from "@wave/client/testing";
import { eq, sql } from "drizzle-orm";

import { runAutoFix } from "./autoFixRun.ts";
import { createGenreUpdates, type GenreWrite } from "./genreUpdatesRun.ts";

type Song = ReturnType<typeof selectAutoFixSongs>[number];

/** The index as a scan leaves it once the song's file has [genres]. */
const index = (db: TestDatabase, id: number, genres: readonly string[]): void => {
  const [first] = genres as [string];
  db.run(sql`INSERT INTO genres (key, name, sort) VALUES (${identityKey(first)}, ${first}, ${first})
    ON CONFLICT (key) DO NOTHING`);
  db.run(sql`UPDATE tracks SET genres = ${storedGenres([...genres])},
    genre_id = (SELECT id FROM genres WHERE key = ${identityKey(first)}) WHERE id = ${id}`);
};

/** The genre pass decides [id]'s genre: [offer] in the place of the one it has. */
const offer = (db: TestDatabase, id: number, genre: string): void => {
  const decision = { recording: `recording ${id}`, rules: "1", beside: null, offer: genre };
  keepTaggedTrackDecision(db, id, decision);
};

const phone = async () => {
  const db = await openTestDatabase();
  const files = new Map<string, readonly string[]>();
  const state = {
    now: 1_000 * FIX_AGAIN_MS,
    block: null as AutoFixBlock | null,
    marks: new Set<string>() as ReadonlySet<string>,
    /** How a write of a file goes, when not well. */
    writes: null as GenreWrite | null,
    /** Runs between a write being asked and the file changing. */
    during: (_path: string) => {},
    looked: [] as string[],
    /** Files that can't be read now. */
    unreadable: new Set<string>(),
    wrote: [] as [string, readonly string[]][],
  };
  const pathOf = (id: number) =>
    db.select({ path: tracks.path }).from(tracks).where(eq(tracks.id, id)).get()!.path!;

  const add = (
    title: string,
    { genres = ["Rock"], to = "Nu Metal" as string | null, plays = 0, lyrics = true } = {},
  ): number => {
    const id = addTrack(db, {
      title,
      artist: "Radiohead",
      album: "OK Computer",
      genre: genres[0]!,
      year: 1997,
      trackNumber: 1,
      artworkHash: "ok",
      hasLyrics: lyrics,
      explicit: "clean",
    });
    index(db, id, genres);
    files.set(pathOf(id), genres);
    if (to !== null) offer(db, id, to);
    for (let at = 1; at <= plays; at += 1)
      recordPlay(db, {
        trackId: String(id),
        startedAt: id * 1000 + at,
        durationMs: 180_000,
        listenedMs: 180_000,
        counted: true,
        endReason: "completed",
        source: "phone",
        context: { kind: "allSongs", id: null },
      });
    return id;
  };

  /** Wave's process: a killed one's service is dropped and another made. */
  const start = () =>
    createGenreUpdates({
      changes: {
        start: async (change) => startGenreChange(db, change),
        end: async (id, ended) => endGenreChange(db, id, ended),
        fail: async (id, at, why) => failGenreChange(db, id, at, why),
        startUndo: async (id) => startGenreUndo(db, id),
        unsettled: async () => unsettledGenreChanges(db),
      },
      read: async (path) => (state.unreadable.has(path) ? null : (files.get(path) ?? null)),
      write: async (path, genres, expected) => {
        state.during(path);
        if (state.writes !== null) return state.writes;
        const has = files.get(path);
        if (has === undefined) return "failed";
        if (String(has) === String(genres) || String(has) !== String(expected)) return "kept";
        files.set(path, genres);
        state.wrote.push([path, genres]);
        const { id } = db.select().from(tracks).where(eq(tracks.path, path)).get()!;
        index(db, id, genres);
        return "written";
      },
      now: () => state.now,
    });
  const updates = start();
  const batch = () =>
    runAutoFix<Song>({
      blocked: () => state.block,
      songs: async (ids) => selectAutoFixSongs(db, ids),
      marks: { get: () => state.marks, set: () => true },
      fix: async ({ song, problems }) => {
        state.looked.push(song.title);
        return song.title.startsWith("Down")
          ? { outcome: { kind: "failed", reason: "lookup" }, answered: [] }
          : { outcome: { kind: "notFound" }, answered: problems };
      },
      replace: updates.replace,
      keep: async (lookedUp) => keepFixAttempts(db, lookedUp),
      keepFailed: async (failed) => keepFailedFix(db, failed),
      filled: () => {},
      turn: async () => {},
      now: () => state.now,
      broke: (cause) => assert.fail(String(cause)),
    });
  const list = () => selectUpdatedGenres(db).map((it) => [it.title, it.before.join("|"), it.after]);
  return { db, files, state, add, pathOf, start, updates, batch, list };
};

const NONE = { filled: 0, replaced: 0, notFound: 0, failed: 0 };

test("no genre is replaced while something missing is still due", async () => {
  const { state, add, batch, files, pathOf, list } = await phone();
  add("Kept", { to: null });
  const few = add("Few", { plays: 1 });
  add("Many", { plays: 3 });
  for (const n of [1, 2, 3]) add(`Down ${n}`, { to: null, lyrics: false });
  assert.deepEqual(await batch(), { ...NONE, failed: 3, ended: "unreachable" });
  assert.deepEqual(state.wrote, [], "the songs no service answered for are still due");
  assert.deepEqual(files.get(pathOf(few)), ["Rock"]);
  assert.deepEqual(list(), []);
});

test("a song that failed rests, and genres don't wait for it", async () => {
  const { add, batch } = await phone();
  add("Down", { to: null, lyrics: false });
  add("Outdated");
  assert.deepEqual(await batch(), { ...NONE, failed: 1, replaced: 1, ended: "done" });
});

test("a batch goes on to genres after the last missing thing, and lists them newest first", async () => {
  const { db, state, add, batch, list } = await phone();
  add("Missing", { to: null, lyrics: false });
  add("Few", { plays: 1 });
  const many = add("Many", { plays: 3 });
  state.during = () => {
    state.now += 1;
  };
  assert.deepEqual(await batch(), { ...NONE, notFound: 1, replaced: 2, ended: "done" });
  assert.deepEqual(state.looked, ["Missing"]);
  assert.deepEqual(list(), [
    ["Few", "Rock", "Nu Metal"],
    ["Many", "Rock", "Nu Metal"],
  ]);
  assert.equal(countAutoFixed(db, state.now - AUTO_FIX_WEEK_MS), 2);
  // Replaced once: another offer is for a tap in Library Health.
  offer(db, many, "Metalcore");
  assert.deepEqual(await batch(), { ...NONE, ended: "done" });
  assert.equal(selectLibraryHealthSongs(db, [many])[0]?.genreReplacement, "Metalcore");
});

test("a batch takes as many genres as songs, and stops as it does for them", async () => {
  const { state, add, batch } = await phone();
  for (let n = 0; n < AUTO_FIX_SONGS + 1; n += 1) add(`Song ${n}`);
  state.during = () => {
    if (state.wrote.length === 1) state.block = "unplugged";
  };
  assert.deepEqual(await batch(), { ...NONE, replaced: 2, ended: "unplugged" });
  state.block = null;
  state.during = () => {};
  assert.deepEqual(await batch(), { ...NONE, replaced: AUTO_FIX_SONGS - 1, ended: "done" });
});

test("a song left as is for genre keeps its own", async () => {
  const { db, state, add, batch } = await phone();
  const id = add("Left");
  state.marks = new Set([healthMark("genre", selectLibraryHealthSongs(db, [id])[0]!)]);
  assert.deepEqual(await batch(), { ...NONE, ended: "done" });
});

test("a genre changed since the offer stays, whether before the write or during it", async () => {
  const { state, files, add, batch, pathOf, list } = await phone();
  const typed = pathOf(add("Typed", { plays: 2 }));
  const racing = pathOf(add("Racing", { plays: 1 }));
  files.set(typed, ["Jazz"]);
  state.during = (path) => {
    if (path === racing) files.set(racing, ["Blues"]);
  };
  assert.deepEqual(await batch(), { ...NONE, failed: 2, ended: "done" });
  assert.deepEqual([files.get(typed), files.get(racing)], [["Jazz"], ["Blues"]]);
  assert.deepEqual(list(), []);
  // The files have the old genres again: Wave still leaves them for 90 days.
  state.during = () => {};
  for (const path of [typed, racing]) files.set(path, ["Rock"]);
  state.now += FIX_AGAIN_MS - 1;
  assert.deepEqual(await batch(), { ...NONE, ended: "done" });
  state.now += 1;
  assert.deepEqual(await batch(), { ...NONE, replaced: 2, ended: "done" });
});

test("a song that can't be read or written now, or has no room for its copy, rests a day", async () => {
  for (const [why, ended] of [
    ["noRoom", "storage"],
    ["failed", "done"],
    ["unreadable", "done"],
  ] as const) {
    const { state, add, batch, pathOf } = await phone();
    const path = pathOf(add("Airbag", { plays: 1 }));
    if (why === "unreadable") state.unreadable.add(path);
    else state.writes = why;
    assert.deepEqual(await batch(), { ...NONE, failed: 1, ended }, why);
    state.writes = null;
    state.unreadable.clear();
    add("Next");
    assert.deepEqual(await batch(), { ...NONE, replaced: 1, ended: "done" }, why);
    state.now += FIX_FAILED_AGAIN_MS - 1;
    assert.deepEqual(await batch(), { ...NONE, ended: "done" }, why);
    state.now += 1;
    assert.deepEqual(await batch(), { ...NONE, replaced: 1, ended: "done" }, why);
  }
});

test("Undo leaves a genre something else wrote since, and the song leaves the list for good", async () => {
  const { db, state, files, add, batch, updates, pathOf, list } = await phone();
  const before = add("Before", { plays: 2 });
  const racing = add("Racing", { plays: 1 });
  await batch();
  files.set(pathOf(before), ["Jazz"]);
  state.during = (path) => files.set(path, ["Blues"]);
  assert.equal(await updates.undo(before), true);
  assert.equal(await updates.undo(racing), true);
  assert.deepEqual([files.get(pathOf(before)), files.get(pathOf(racing))], [["Jazz"], ["Blues"]]);
  assert.deepEqual(list(), []);
  state.during = () => {};
  offer(db, before, "Metalcore");
  assert.equal(selectLibraryHealthSongs(db, [before])[0]?.genreReplacement, null);
});

test("Undo of a file that can't be read now leaves the change listed", async () => {
  const { state, add, batch, updates, pathOf, list } = await phone();
  const id = add("Airbag");
  await batch();
  state.unreadable.add(pathOf(id));
  assert.equal(await updates.undo(id), false);
  assert.deepEqual(list(), [["Airbag", "Rock", "Nu Metal"]]);
});

test("Undo brings every old genre back, and none is offered again, whatever the pass decides", async () => {
  const { db, state, files, add, batch, updates, pathOf, list } = await phone();
  const old = ["rock", "Trip-Hop; Dub", "Eletrônica"];
  const id = add("Airbag", { genres: old });
  await batch();
  assert.deepEqual(files.get(pathOf(id)), ["Nu Metal"]);
  assert.equal(await updates.undo(id), true);
  assert.deepEqual(files.get(pathOf(id)), old);
  assert.deepEqual(list(), []);
  assert.equal(countAutoFixed(db, 0), 0);
  for (const genre of ["Nu Metal", "Metalcore"]) {
    offer(db, id, genre);
    const songs = selectLibraryHealthSongs(db);
    assert.equal(songs[0]?.genreReplacement, null);
    assert.deepEqual(libraryHealth(songs).counts.genre.ids, []);
    state.now += FIX_AGAIN_MS;
    assert.deepEqual(await batch(), { ...NONE, ended: "done" });
  }
});

test("an Undo that couldn't write the file leaves the change listed, to undo later", async () => {
  const { state, add, batch, updates, list } = await phone();
  const id = add("Airbag");
  await batch();
  state.writes = "failed";
  assert.equal(await updates.undo(id), false);
  assert.deepEqual(list(), [["Airbag", "Rock", "Nu Metal"]]);
  state.writes = null;
  assert.equal(await updates.undo(id), true);
  assert.deepEqual(list(), []);
});

test("a process killed around a write leaves what the next start settles", async () => {
  const { db, state, files, add, pathOf, start, list, batch } = await phone();
  const replacement = (id: number) =>
    startGenreChange(db, { trackId: id, before: ["Rock"], after: "Nu Metal", at: state.now });
  const written = add("Written", { plays: 2 });
  const before = add("Before");
  assert.ok(replacement(written) && replacement(before));
  files.set(pathOf(written), ["Nu Metal"]);
  assert.deepEqual(list(), []);
  await start().settle();
  assert.deepEqual(list(), [["Written", "Rock", "Nu Metal"]]);
  assert.deepEqual(files.get(pathOf(before)), ["Rock"]);
  state.now += FIX_AGAIN_MS - 1;
  assert.deepEqual(await batch(), { ...NONE, ended: "done" }, "the other rests 90 days");
  // Killed as Undo began: it is finished.
  assert.ok(startGenreUndo(db, written));
  await start().settle();
  assert.deepEqual(files.get(pathOf(written)), ["Rock"]);
  assert.deepEqual(list(), []);
  // Killed once the Undo had written the file: there is nothing left to write.
  endGenreChange(db, written, "replaced");
  assert.ok(startGenreUndo(db, written));
  await start().settle();
  assert.deepEqual(files.get(pathOf(written)), ["Rock"]);
  assert.deepEqual(list(), []);
  assert.deepEqual(unsettledGenreChanges(db), []);
});

test("a change follows its file to a new path, and goes with it", async () => {
  const { db, files, add, batch, updates, list } = await phone();
  const moved = add("Moved");
  const gone = add("Gone");
  await batch();
  db.update(tracks).set({ path: "/Music/Elsewhere.mp3" }).where(eq(tracks.id, moved)).run();
  files.set("/Music/Elsewhere.mp3", ["Nu Metal"]);
  db.delete(tracks).where(eq(tracks.id, gone)).run();
  assert.deepEqual(list(), [["Moved", "Rock", "Nu Metal"]]);
  assert.equal(await updates.undo(moved), true);
  assert.deepEqual(files.get("/Music/Elsewhere.mp3"), ["Rock"]);
});

test("a genre a Fix run replaced isn't listed", async () => {
  const { db, add, batch, list } = await phone();
  const id = add("Airbag");
  index(db, id, ["Nu Metal"]);
  assert.deepEqual(await batch(), { ...NONE, ended: "done" });
  assert.deepEqual(list(), []);
});
