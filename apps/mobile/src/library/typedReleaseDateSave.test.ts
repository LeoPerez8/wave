/** Clear on the Release date screen and its Undo (docs/spec/playlists.md, "Playlist song sorting"). */
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { releaseAnswerKey, type ReleaseAnswer } from "@wave/core";
import * as Effect from "effect/Effect";
import {
  addTrack,
  closeTestDatabase,
  openTestDatabase,
  type TestDatabase,
} from "@wave/client/testing";

import { loadLibraryStore } from "../../bench/fastAgain/store.ts";
import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import type { LibraryStore } from "./LibraryStore.ts";
import type { ReleaseDateSong } from "./releaseSong.ts";

const harness = {
  store: null as LibraryStore["Service"] | null,
  answers: new Map<string, ReleaseAnswer>(),
  /** The file's original date, and the writes it was asked for. */
  tag: null as string | null,
  writes: [] as (string | null)[],
  takesTags: true,
  indexFails: false,
  /** What the next tag write waits for. */
  held: Promise.resolve(),
  async write(date: string | null) {
    const { held } = harness;
    harness.held = Promise.resolve();
    await held;
    harness.writes.push(date);
    if (!harness.takesTags) return { originalDate: "notWritten" };
    harness.tag = date;
    return { originalDate: "tags" };
  },
};
Object.assign(globalThis, { __typedDateTest: harness });

const effect = JSON.stringify(import.meta.resolve("effect/Effect"));
const core = JSON.stringify(import.meta.resolve("@wave/core"));
const [{ saveTypedDate }, { typedReleaseDates, setTypedReleaseDate }, toast] = await loadWithStubs<
  [
    typeof import("./typedReleaseDateSave.ts"),
    typeof import("./typedReleaseDates.ts"),
    typeof import("../overlay/toast.ts"),
  ]
>(
  ["./typedReleaseDateSave.ts", "./typedReleaseDates.ts", "../overlay/toast.ts"].map((url) =>
    import.meta.resolve(url),
  ) as never,
  {
    ...nativeStubs(),
    "./LibraryStore": stubModule(
      `export const LibraryStore = { use: (f) => f(globalThis.__typedDateTest.store) };`,
    ),
    "./runtime": stubModule(
      `import * as Effect from ${effect};
       export const appRuntime = { runPromise: (work) => globalThis.__typedDateTest.indexFails
         ? Promise.reject(new Error("full")) : Effect.runPromise(work) };`,
    ),
    "./releaseAnswers": stubModule(
      `const { answers } = globalThis.__typedDateTest;
       export const releaseAnswers = {
         read: (key) => answers.get(key), readOne: (key) => answers.get(key),
         put: (key, answer) => answers.set(key, answer), remove: (key) => answers.delete(key),
       };`,
    ),
    "@/localisation/localisation": stubModule(
      `import { catalogueOf } from ${core};
       export const currentLocalisation = () => ({ strings: catalogueOf("en") });`,
    ),
    "@/overlay/alert": stubModule(`export const showError = async () => {};`),
    "@/native/waveNative": stubModule(
      `export const WaveNative = {
         replaceOriginalDate: (path, date) => globalThis.__typedDateTest.write(date),
       };`,
    ),
  },
);

const NOT_IN_FILE = "Saved in Wave, but the song's file couldn't take the date.";
const FOUND: ReleaseAnswer = { date: "1990", source: "first-release", retryAt: null };
let db: TestDatabase;
let song: ReleaseDateSong;
const key = () => releaseAnswerKey(song);
const typed = () => Object.values(typedReleaseDates.get());
const indexed = () =>
  Effect.runSync(harness.store!.songsByIds([song.trackId!]) as Effect.Effect<never>)[0]![
    "releaseDate"
  ] as string | null;
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn++) await new Promise((resolve) => setImmediate(resolve));
};
const shown = () => [toast.currentToast.get()?.text, toast.currentToast.get()?.action?.label];
const undo = async (): Promise<void> => {
  toast.runToastAction(toast.currentToast.get()!.id);
  await settle();
};

beforeEach(async () => {
  db = await openTestDatabase();
  harness.store = await loadLibraryStore(
    fileURLToPath(new URL("../../../../", import.meta.url)),
    db,
  );
  song = {
    title: "Song",
    artist: "Artist",
    album: "Album",
    trackId: addTrack(db, { title: "Song", artist: "Artist", album: "Album" }),
    original: null,
    year: null,
    discNumber: null,
    trackNumber: null,
    durationMs: null,
  };
  await saveTypedDate(song, "1985-06");
  harness.answers.set(key(), FOUND);
  harness.writes = [];
  toast.currentToast.set(null);
});
afterEach(() => {
  harness.takesTags = true;
  harness.indexFails = false;
  harness.answers.clear();
  setTypedReleaseDate(song, null);
  setTypedReleaseDate({ ...song, album: null }, null);
  closeTestDatabase(db);
});

test("Undo brings a cleared date back typed, indexed, in the file and with the found answer", async () => {
  await saveTypedDate(song, null);
  assert.deepEqual(shown(), ["Date cleared", "Undo"]);
  assert.deepEqual([typed(), indexed(), harness.tag, harness.answers.size], [[], null, null, 0]);
  await undo();
  assert.deepEqual([typed(), indexed(), harness.tag], [["1985-06"], "1985-06", "1985-06"]);
  assert.equal(harness.answers.get(key()), FOUND);
});

test("Undo tapped while the file is still being cleared writes its date after", async () => {
  let release = () => {};
  harness.held = new Promise((resolve) => (release = resolve));
  const cleared = saveTypedDate(song, null);
  await settle();
  await undo();
  assert.deepEqual(harness.writes, []);
  release();
  await cleared;
  await settle();
  assert.deepEqual(harness.writes, [null, "1985-06"]);
});

test("a date typed since the clear stays, and so does an answer found since", async () => {
  await saveTypedDate(song, null);
  await saveTypedDate(song, "1999");
  await undo();
  assert.deepEqual([typed(), indexed(), harness.tag], [["1999"], "1999", "1999"]);

  await saveTypedDate(song, null);
  const newer = { ...FOUND, date: "1984" };
  harness.answers.set(key(), newer);
  await undo();
  assert.deepEqual(typed(), ["1999"]);
  assert.equal(harness.answers.get(key()), newer);
});

test("a date typed with no album comes back as it was, for every album's song", async () => {
  setTypedReleaseDate(song, null);
  setTypedReleaseDate({ ...song, album: null }, "1971");
  const before = typedReleaseDates.get();
  await saveTypedDate(song, null);
  assert.deepEqual(typed(), []);
  await undo();
  assert.deepEqual(typedReleaseDates.get(), before);
});

test("a file that takes no tag says so with Undo, and Undo says it again", async () => {
  harness.takesTags = false;
  await saveTypedDate(song, null);
  assert.deepEqual(shown(), [NOT_IN_FILE, "Undo"]);
  await undo();
  assert.deepEqual([typed(), indexed()], [["1985-06"], "1985-06"]);
  assert.deepEqual(shown(), [NOT_IN_FILE, undefined]);
});

for (const date of [null, "1999"])
  test(`a file that refuses a ${date === null ? "clear" : "typed date"} late waits for another action's Undo`, async () => {
    harness.takesTags = false;
    let release = () => {};
    harness.held = new Promise((resolve) => (release = resolve));
    const saved = saveTypedDate(song, date);
    await settle();
    void toast.showToast("Playlist deleted", { label: "Undo", run: () => {} });
    release();
    await saved;
    await settle();
    assert.deepEqual(shown(), ["Playlist deleted", "Undo"]);
    toast.removeToast(toast.currentToast.get()!.id);
    await settle();
    assert.deepEqual(shown(), [NOT_IN_FILE, date === null ? "Undo" : undefined]);
  });

test("a clear or an Undo the index can't keep leaves the date as it was, and says so", async () => {
  harness.indexFails = true;
  await saveTypedDate(song, null);
  assert.deepEqual(shown(), ["Couldn't save the release date.", undefined]);
  assert.deepEqual([typed(), indexed()], [["1985-06"], "1985-06"]);
  assert.equal(harness.answers.get(key()), FOUND);

  harness.indexFails = false;
  await saveTypedDate(song, null);
  harness.indexFails = true;
  await undo();
  assert.deepEqual(shown(), ["Couldn't save the release date.", undefined]);
  assert.deepEqual([typed(), indexed()], [[], null]);
});

test("a streamed song's date comes back with no index or file to write", async () => {
  await saveTypedDate({ ...song, trackId: null }, null);
  assert.deepEqual(shown(), ["Date cleared", "Undo"]);
  await undo();
  assert.deepEqual(typed(), ["1985-06"]);
  assert.deepEqual(harness.writes, []);
});
