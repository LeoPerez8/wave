/// <reference types="node" />
import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";
import { normalizeTrack, ytTrackId, type FavoriteSource } from "@wave/core";
import { closeTestDatabase, openTestDatabase, type TestDatabase } from "@wave/client/testing";

import { loadLibraryStore } from "../../bench/fastAgain/store.ts";
import type { NativeYtSong } from "../native/waveYtMusic.ts";
import { iconStubs, loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import type { LibraryStore } from "./LibraryStore.ts";

const harness: { store: LibraryStore["Service"] | null; errors: number } = {
  store: null,
  errors: 0,
};
Object.assign(globalThis, { __starSongsTest: harness });

const effect = JSON.stringify(import.meta.resolve("effect/Effect"));
const core = JSON.stringify(import.meta.resolve("@wave/core"));
const [{ starSongs }, favorites, changes, { currentToast, runToastAction }] = await loadWithStubs<
  [
    typeof import("./starSongs.ts"),
    typeof import("./favorites.ts"),
    typeof import("./libraryChanges.ts"),
    typeof import("../overlay/toast.ts"),
  ]
>(
  ["./starSongs.ts", "./favorites.ts", "./libraryChanges.ts", "../overlay/toast.ts"].map((url) =>
    import.meta.resolve(url),
  ) as [string, string, string, string],
  {
    ...nativeStubs(),
    ...iconStubs({ IconStarFilled: "star" }),
    "./LibraryStore": stubModule(
      `export const LibraryStore = { use: (f) => f(globalThis.__starSongsTest.store) };`,
    ),
    "./runtime": stubModule(
      `import * as Effect from ${effect};
       export const appRuntime = { runPromise: (work) => Effect.runPromise(work) };`,
    ),
    "@/lib/screenSight": stubModule(`export const useSightedStore = () => undefined;`),
    "@/localisation/localisation": stubModule(
      `import { catalogueOf } from ${core};
       export const currentLocalisation = () => ({ language: "en", strings: catalogueOf("en") });`,
    ),
    "@/overlay/alert": stubModule(
      `export const showError = async () => { globalThis.__starSongsTest.errors++; };`,
    ),
    "@/theme/useThemeColor": stubModule(`export const useThemeColor = () => "#ffffff";`),
  },
);

const streamed: NativeYtSong = {
  videoId: "stream",
  title: "Low Lamp",
  artists: ["Night Ferry"],
  album: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
  albumId: null,
};

let db: TestDatabase;
const store = () => harness.store!;
const track = () => Effect.runSync(store().listSongs)[0]!;
const listed = () =>
  Effect.runSync(store().listFavoriteEntries).map((entry) => [
    entry.source === "library" ? entry.track.title : entry.song.title,
    entry.source === "library" ? entry.track.starredAt : entry.starredAt,
  ]);
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn++) await new Promise((resolve) => setImmediate(resolve));
};
const undo = async (): Promise<void> => {
  runToastAction(currentToast.get()!.id);
  await settle();
};
const star = (on: boolean, source: FavoriteSource) =>
  starSongs({ tracks: [track()], ytSongs: [streamed] }, on, () => null, source);

beforeEach(async () => {
  db = await openTestDatabase();
  harness.errors = 0;
  harness.store = await loadLibraryStore(
    fileURLToPath(new URL("../../../../", import.meta.url)),
    db,
  );
  Effect.runSync(
    store().saveBatch(
      [
        {
          ...normalizeTrack({
            path: "/Music/One.m4a",
            title: "Glass Tide",
            artist: "Night Ferry",
            album: "Harbor Lights",
            durationMs: 180_000,
          }),
          sizeBytes: 1_000,
          modifiedAt: 0,
          sampleRate: null,
          bitrateKbps: null,
          artworkHash: null,
          hasLyrics: false,
          explicit: "unknown",
        },
      ],
      [],
    ),
  );
  currentToast.set(null);
});
afterEach(() => closeTestDatabase(db));

test("Undo after unstarring from any screen puts the stars back at their dates", async () => {
  await star(true, "nowPlaying");
  await favorites.loadStars();
  const before = listed();
  assert.equal(before.length, 2);
  assert.equal(currentToast.get(), null, "starring in Now Playing stays quiet");

  for (const source of ["nowPlaying", "menu", "swipe", "selection", "recognize"] as const) {
    await star(false, source);
    assert.deepEqual(listed(), []);
    assert.equal(currentToast.get()?.text, "2 songs removed from Favorites");
    assert.equal(currentToast.get()?.action?.label, "Undo");
    await undo();
    assert.deepEqual(listed(), before);
    assert.equal(favorites.favoriteIdsNow().has(track().id), true);
    assert.equal(favorites.ytSongStarredNow("stream", null), true);
  }
  assert.equal(harness.errors, 0);
});

test("Undo tapped before the unstar is saved still puts the star back", async () => {
  await star(true, "menu");
  const before = listed();
  const saving = star(false, "nowPlaying");
  await undo();
  await saving;
  await settle();
  assert.deepEqual(listed(), before);
});

test("what learns from stars hears of the Undo once it's saved, and of no new star", async () => {
  await star(true, "menu");
  const heard: string[] = [];
  const stops = [
    changes.onStarred(() => heard.push("starred")),
    changes.onYtSongSignal(() => heard.push("streamed star")),
    changes.onUnstarred((ids) => heard.push(`unstarred ${ids.join(" ")}`)),
    changes.onStarsRestored(() => heard.push(`restored ${listed().length}`)),
  ];
  let saves = 0;
  stops.push(favorites.onFavoritesSaved(() => saves++));
  await star(false, "menu");
  const unstarSaves = saves;
  await undo();
  for (const stop of stops) stop();
  assert.deepEqual(heard, [
    `unstarred ${ytTrackId("stream")}`,
    `unstarred ${track().id}`,
    "restored 2",
  ]);
  assert.ok(saves > unstarSaves, "sync follows the restored stars");
});

test("an unstar that couldn't be saved leaves Undo nothing to do", async () => {
  await star(true, "menu");
  const before = listed();
  const working = store();
  harness.store = {
    ...working,
    setFavorites: () => Effect.die("disk full"),
    removeFavoritesWithoutFile: () => Effect.die("disk full"),
  };
  await star(false, "menu");
  harness.store = working;
  await undo();
  assert.deepEqual(listed(), before);
  assert.equal(harness.errors, 0);
});

test("a favorite without a file unstarred by its id, as Favorites' menu does, has Undo too", async () => {
  await star(true, "menu");
  const before = listed();
  const id = Effect.runSync(store().listFavoritesWithoutFile)[0]!.id;
  await starSongs({ tracks: [], ytSongs: [], withoutFile: [id] }, false, () => null, "menu");
  assert.equal(currentToast.get()?.text, "Removed from Favorites");
  await undo();
  assert.deepEqual(listed(), before);
});
