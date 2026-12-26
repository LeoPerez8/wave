/** #2927: a batch of automatic fixes, with fake lookups, clock and phone over a real Library. */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AUTO_FIX_MS,
  AUTO_FIX_SONGS,
  AUTO_FIX_WEEK_MS,
  FIX_AGAIN_MS,
  FIX_FAILED_AGAIN_MS,
  fillingOnly,
  healthMark,
  missingProblems,
  type AutoFixBlock,
  type FixProblem,
  type HealthSong,
  type SongTagOutcome,
} from "@wave/core";
import {
  countAutoFixed,
  keepFailedFix,
  keepFixAttempts,
  selectAutoFixSongs,
} from "@wave/client/db/fixAttempts";
import { recordPlay } from "@wave/client/db/playHistory";
import { fixAttempts, tracks } from "@wave/client/db/schema";
import { addTrack, openTestDatabase, type TestDatabase } from "@wave/client/testing";
import { eq } from "drizzle-orm";

import { runAutoFix, type SongFix } from "./autoFixRun.ts";

type Song = ReturnType<typeof selectAutoFixSongs>[number];

const WRITTEN = {
  lyrics: "none",
  genre: "none",
  trackNumber: "none",
  year: "none",
  explicit: "none",
} as const;

const updated = (problems: readonly FixProblem[]): SongTagOutcome => ({
  kind: "updated",
  written: {
    ...WRITTEN,
    ...(problems.includes("lyrics") ? { lyrics: "tags" } : {}),
    ...(problems.includes("genre") ? { genre: "tags" } : {}),
    ...(problems.includes("cover") ? { cover: "tags" } : {}),
    ...(problems.includes("place") ? { trackNumber: "tags" } : {}),
  },
});

/** What the services have for a song: found, nothing, or no answer. */
type Answer = "found" | "nothing" | "down";

/** A song with nothing missing but what [over] takes away, with [plays] counted plays. */
const addSong = (
  db: TestDatabase,
  title: string,
  { plays = 0, ...over }: { plays?: number } & Partial<Parameters<typeof addTrack>[1]> = {},
): number => {
  const id = addTrack(db, {
    title,
    artist: "Radiohead",
    album: "OK Computer",
    genre: "Rock",
    year: 1997,
    trackNumber: 1,
    artworkHash: "ok",
    hasLyrics: true,
    explicit: "clean",
    ...over,
  });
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

/** A phone over [db]: charging on Wi-Fi, each song's services answering "nothing" unless told. */
const phone = (db: TestDatabase) => {
  const state = {
    now: 1_000 * FIX_AGAIN_MS,
    block: null as AutoFixBlock | "time" | null,
    /** What Fix Song gives instead of looking the song up. */
    gives: undefined as SongFix | null | undefined,
    marks: new Set<string>() as ReadonlySet<string>,
    answers: {} as Record<string, Answer | Partial<Record<FixProblem, Answer>>>,
    /** Runs as a song is looked up. */
    during: (_title: string) => {},
    asked: [] as [string, readonly FixProblem[]][],
    fixedHere: new Set<string>(),
    broke: [] as unknown[],
  };
  const answerOf = (title: string, problem: FixProblem): Answer => {
    const answer = state.answers[title] ?? "nothing";
    return typeof answer === "string" ? answer : (answer[problem] ?? "nothing");
  };
  /** Fix Song's stand-in: it fills what the services have into the index, as a real write does. */
  const fix = async (song: Song): Promise<SongFix> => {
    const missing = missingProblems(song);
    const found = missing.filter((problem) => answerOf(song.title, problem) === "found");
    const answered = missing.filter((problem) => answerOf(song.title, problem) !== "down");
    if (found.includes("lyrics"))
      db.update(tracks).set({ hasLyrics: true }).where(eq(tracks.id, song.id)).run();
    if (found.includes("place"))
      db.update(tracks)
        .set({ trackNumber: 7, year: 1997, recordingKey: `keyed 1.7 ${song.id}` })
        .where(eq(tracks.id, song.id))
        .run();
    if (found.length > 0) return { outcome: updated(found), answered };
    return answered.length === 0
      ? { outcome: { kind: "failed", reason: "lookup" }, answered }
      : { outcome: { kind: "notFound" }, answered };
  };
  const batch = () =>
    runAutoFix<Song>({
      blocked: () => state.block,
      songs: async (ids) => selectAutoFixSongs(db, ids),
      marks: {
        get: () => state.marks,
        set: (marks) => {
          state.marks = marks;
          return true;
        },
      },
      fix: async ({ song, problems }) => {
        state.asked.push([song.title, problems]);
        state.during(song.title);
        if (state.gives !== undefined) return state.gives;
        return fix(fillingOnly(song, problems));
      },
      replace: null,
      keep: async (lookedUp) => keepFixAttempts(db, lookedUp),
      keepFailed: async (failed) => keepFailedFix(db, failed),
      filled: ({ path }) => state.fixedHere.add(path),
      turn: async () => {},
      now: () => state.now,
      broke: (cause) => state.broke.push(cause),
    });
  const titles = () => state.asked.splice(0).map(([title]) => title);
  return { state, batch, titles };
};

const NONE = { filled: 0, replaced: 0, notFound: 0, failed: 0 };

test("a batch fills what songs lack, most played first, and says what it did", async () => {
  const db = await openTestDatabase();
  addSong(db, "Complete", { plays: 9 });
  addSong(db, "Airbag", { hasLyrics: false, plays: 1 });
  addSong(db, "Lucky", { hasLyrics: false, year: undefined, trackNumber: undefined, plays: 3 });
  const { state, batch } = phone(db);
  state.answers = { Lucky: "found" };
  assert.deepEqual(await batch(), { ...NONE, filled: 1, notFound: 1, ended: "done" });
  assert.deepEqual(state.asked, [
    ["Lucky", ["lyrics", "place"]],
    ["Airbag", ["lyrics"]],
  ]);
  assert.equal(state.fixedHere.size, 1);
});

test("nothing starts on battery, on mobile data or with lookups off, and each song asks again", async () => {
  const db = await openTestDatabase();
  for (const title of ["A", "B", "C"]) addSong(db, title, { hasLyrics: false });
  const { state, batch, titles } = phone(db);
  for (const block of ["unplugged", "network", "off", "fixSongs"] as const) {
    state.block = block;
    assert.deepEqual(await batch(), { ...NONE, ended: block });
  }
  assert.deepEqual(titles(), []);
  // Fix Songs starts while B is looked up: B is finished, C isn't started.
  state.block = null;
  state.during = (title) => {
    if (title === "B") state.block = "fixSongs";
  };
  assert.deepEqual(await batch(), { ...NONE, notFound: 2, ended: "fixSongs" });
  assert.deepEqual(titles(), ["A", "B"]);
  assert.equal(db.select().from(fixAttempts).all().length, 2, "B's lookup is kept");
});

test("a song not found rests 90 days; one whose service didn't answer rests one", async () => {
  const db = await openTestDatabase();
  addSong(db, "Missing", { hasLyrics: false });
  addSong(db, "Unanswered", { hasLyrics: false });
  const { state, batch, titles } = phone(db);
  state.answers = { Unanswered: "down" };
  assert.deepEqual(await batch(), { ...NONE, notFound: 1, failed: 1, ended: "done" });
  titles();
  state.answers = {};
  state.now += FIX_FAILED_AGAIN_MS - 1;
  await batch();
  assert.deepEqual(titles(), []);
  state.now += 1;
  await batch();
  assert.deepEqual(titles(), ["Unanswered"]);
  await batch();
  assert.deepEqual(titles(), []);
  state.now += FIX_AGAIN_MS;
  await batch();
  assert.deepEqual(titles(), ["Missing", "Unanswered"]);
});

test("songs that fail don't lead every batch: the rest of the Library gets its turn", async () => {
  const db = await openTestDatabase();
  // Every third one answers, so the services never count as unreachable.
  const down: string[] = [];
  for (let n = 0; n < AUTO_FIX_SONGS; n += 1) {
    addSong(db, `Song ${n}`, { hasLyrics: false, plays: AUTO_FIX_SONGS - n });
    if (n % 3 !== 2) down.push(`Song ${n}`);
  }
  addSong(db, "Last", { hasLyrics: false });
  const { state, batch, titles } = phone(db);
  state.answers = Object.fromEntries(down.map((title) => [title, "down" as const]));
  assert.equal((await batch()).ended, "full");
  titles();
  assert.deepEqual(await batch(), { ...NONE, notFound: 1, ended: "done" });
  assert.deepEqual(titles(), ["Last"]);
});

test("a write that failed rests one day too, though its services answered", async () => {
  const db = await openTestDatabase();
  addSong(db, "Airbag", { hasLyrics: false });
  const { state, batch, titles } = phone(db);
  state.gives = { outcome: { kind: "failed", reason: "write" }, answered: ["lyrics"] };
  assert.deepEqual(await batch(), { ...NONE, failed: 1, ended: "done" });
  await batch();
  assert.deepEqual(titles(), ["Airbag"]);
  state.now += FIX_FAILED_AGAIN_MS;
  await batch();
  assert.deepEqual(titles(), ["Airbag"]);
});

test("songs no service ever answers for rest a day, the third too, so the others get their turn", async () => {
  const db = await openTestDatabase();
  for (const title of ["A", "B", "C"]) addSong(db, title, { hasLyrics: false, plays: 1 });
  addSong(db, "D", { hasLyrics: false });
  const { state, batch, titles } = phone(db);
  state.answers = { A: "down", B: "down", C: "down" };
  assert.deepEqual(await batch(), { ...NONE, failed: 3, ended: "unreachable" });
  assert.deepEqual(titles(), ["A", "B", "C"]);
  assert.deepEqual(await batch(), { ...NONE, notFound: 1, ended: "done" });
  assert.deepEqual(titles(), ["D"]);
  state.now += FIX_FAILED_AGAIN_MS;
  await batch();
  assert.deepEqual(titles(), ["A", "B", "C"]);
});

test("nothing rests when a condition stops the batch", async () => {
  const db = await openTestDatabase();
  for (const title of ["A", "B", "C"]) addSong(db, title, { hasLyrics: false });
  const { state, batch, titles } = phone(db);
  // The network was gone all along, and Wave hears of it only with the third failure.
  state.answers = { A: "down", B: "down", C: "down" };
  state.during = (title) => {
    if (title === "C") state.block = "network";
  };
  assert.deepEqual(await batch(), { ...NONE, failed: 3, ended: "network" });
  assert.deepEqual(titles(), ["A", "B", "C"]);
  // The network goes while A is looked up, then while C, the last one, is.
  for (const [last, failed] of [
    ["A", 1],
    ["C", 1],
  ] as const) {
    state.answers = { [last]: "down" };
    state.block = null;
    state.during = (title) => {
      if (title === last) state.block = "network";
    };
    const { ended, failed: count } = await batch();
    assert.deepEqual([ended, count], ["network", failed]);
    titles();
  }
  state.block = null;
  state.during = () => {};
  state.answers = {};
  await batch();
  assert.deepEqual(titles(), ["C"], "A and B were answered meanwhile");
});

test("a batch out of its own time rests what failed, so a slow failure doesn't lead the next", async () => {
  const db = await openTestDatabase();
  addSong(db, "Slow", { hasLyrics: false, plays: 1 });
  addSong(db, "Next", { hasLyrics: false });
  const { state, batch, titles } = phone(db);
  state.answers = { Slow: "down" };
  state.during = () => {
    state.now += AUTO_FIX_MS;
  };
  assert.deepEqual(await batch(), { ...NONE, failed: 1, ended: "time" });
  titles();
  await batch();
  assert.deepEqual(titles(), ["Next"]);
});

test("older search rules make a song due again, a run started by hand counts as an attempt", async () => {
  const db = await openTestDatabase();
  const id = addSong(db, "Airbag", { hasLyrics: false });
  const { state, batch, titles } = phone(db);
  const path = selectAutoFixSongs(db, [id])[0]!.path;
  keepFixAttempts(db, { path, attempts: [{ problem: "lyrics", at: state.now, rules: 1 }] });
  await batch();
  assert.deepEqual(titles(), []);
  db.update(fixAttempts).set({ rules: 0 }).run();
  await batch();
  assert.deepEqual(titles(), ["Airbag"]);
});

test("what a run started by hand found but couldn't write is due after a day, however lately it was looked up", async () => {
  const db = await openTestDatabase();
  const id = addSong(db, "Airbag", { hasLyrics: false });
  const { state, batch, titles } = phone(db);
  const path = selectAutoFixSongs(db, [id])[0]!.path;
  await batch();
  titles();
  state.now += 1;
  keepFailedFix(db, { path, problems: ["lyrics"], at: state.now });
  await batch();
  assert.deepEqual(titles(), []);
  state.now += FIX_FAILED_AGAIN_MS;
  await batch();
  assert.deepEqual(titles(), ["Airbag"]);
});

test("only the service that didn't answer is asked again", async () => {
  const db = await openTestDatabase();
  addSong(db, "Airbag", { hasLyrics: false, year: undefined, trackNumber: undefined });
  const { state, batch } = phone(db);
  state.answers = { Airbag: { lyrics: "nothing", place: "down" } };
  assert.deepEqual(await batch(), { ...NONE, failed: 1, ended: "done" });
  state.now += FIX_FAILED_AGAIN_MS;
  await batch();
  assert.deepEqual(state.asked[1], ["Airbag", ["place"]]);
});

test("a song left as is stays so, even once a track number changes its recording key", async () => {
  const db = await openTestDatabase();
  const id = addSong(db, "Airbag", { hasLyrics: false, year: undefined, trackNumber: undefined });
  const [song] = selectAutoFixSongs(db, [id]) as [Song];
  const { state, batch } = phone(db);
  state.marks = new Set([healthMark("lyrics", song as HealthSong)]);
  state.answers = { Airbag: "found" };
  await batch();
  await batch();
  assert.deepEqual(state.asked, [["Airbag", ["place"]]]);
  assert.equal(selectAutoFixSongs(db, [id])[0]?.hasLyrics, false);
});

test("a song edited, left as is or gone since the batch was picked is seen as it is now", async () => {
  const db = await openTestDatabase();
  addSong(db, "First", { hasLyrics: false, plays: 4 });
  const typed = addSong(db, "Typed", { hasLyrics: false, plays: 3 });
  const left = addSong(db, "Left", { hasLyrics: false, plays: 2 });
  const gone = addSong(db, "Gone", { hasLyrics: false, plays: 1 });
  const { state, batch, titles } = phone(db);
  state.during = () => {
    db.update(tracks).set({ hasLyrics: true }).where(eq(tracks.id, typed)).run();
    state.marks = new Set([healthMark("lyrics", selectAutoFixSongs(db, [left])[0]!)]);
    db.delete(tracks).where(eq(tracks.id, gone)).run();
  };
  assert.deepEqual(await batch(), { ...NONE, notFound: 1, ended: "done" });
  assert.deepEqual(titles(), ["First"]);
});

test("a batch ends full, out of time, or when the services stop answering", async () => {
  const db = await openTestDatabase();
  for (let n = 0; n < AUTO_FIX_SONGS + 5; n += 1) addSong(db, `Song ${n}`, { hasLyrics: false });
  const { state, batch, titles } = phone(db);
  assert.deepEqual(await batch(), { ...NONE, notFound: AUTO_FIX_SONGS, ended: "full" });
  state.now += FIX_AGAIN_MS;
  titles();
  state.during = () => {
    state.now += AUTO_FIX_MS / 2;
  };
  assert.deepEqual(await batch(), { ...NONE, notFound: 2, ended: "time" });
  state.during = () => {};
  state.answers = Object.fromEntries(
    selectAutoFixSongs(db).map(({ title }) => [title, "down" as const]),
  );
  assert.deepEqual(await batch(), { ...NONE, failed: 3, ended: "unreachable" });
});

test("the week counts each song Wave fixed once, over seven days", async () => {
  const db = await openTestDatabase();
  addSong(db, "Airbag", { hasLyrics: false, year: undefined, trackNumber: undefined });
  const { state, batch } = phone(db);
  const week = () => countAutoFixed(db, state.now - AUTO_FIX_WEEK_MS);
  assert.equal(week(), 0);
  // A year or number found while another service was down still counts, and the rest is due.
  state.answers = { Airbag: { lyrics: "down", place: "found" } };
  await batch();
  assert.equal(week(), 1);
  state.answers = { Airbag: "found" };
  state.now += FIX_FAILED_AGAIN_MS;
  await batch();
  assert.equal(week(), 1);
  state.now += AUTO_FIX_WEEK_MS;
  assert.equal(week(), 0);
});

test("something breaking ends the batch and is heard", async () => {
  const db = await openTestDatabase();
  addSong(db, "Airbag", { hasLyrics: false });
  const { state, batch } = phone(db);
  state.during = () => {
    throw new Error("no runtime");
  };
  assert.deepEqual(await batch(), { ...NONE, ended: "error" });
  assert.equal(state.broke.length, 1);
});

test("a song given up when Android stops the job is due again, and what it already wrote counts", async () => {
  const db = await openTestDatabase();
  addSong(db, "Airbag", { hasLyrics: false });
  const { state, batch, titles } = phone(db);
  state.during = () => {
    state.block = "time";
  };
  state.gives = null;
  assert.deepEqual(await batch(), { ...NONE, ended: "time" });
  assert.equal(db.select().from(fixAttempts).all().length, 0);
  state.block = null;
  state.during = () => {};
  state.gives = { outcome: updated(["lyrics"]), answered: [] };
  assert.deepEqual(await batch(), { ...NONE, filled: 1, ended: "done" });
  assert.deepEqual(titles(), ["Airbag", "Airbag"]);
  assert.equal(countAutoFixed(db, 0), 1);
});

test("a song with no room to be written ends the batch and rests a day, so the next gets its turn", async () => {
  const db = await openTestDatabase();
  for (const title of ["A", "B"]) addSong(db, title, { hasLyrics: false });
  const { state, batch, titles } = phone(db);
  state.gives = { outcome: { kind: "failed", reason: "write", noRoom: true }, answered: [] };
  assert.deepEqual(await batch(), { ...NONE, failed: 1, ended: "storage" });
  state.gives = undefined;
  await batch();
  assert.deepEqual(titles(), ["A", "B"]);
  state.now += FIX_FAILED_AGAIN_MS;
  await batch();
  assert.deepEqual(titles(), ["A"]);
});
