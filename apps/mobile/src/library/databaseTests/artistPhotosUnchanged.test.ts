/** #3453: the lookups after a scan read and announce nothing until an artist comes or a retry is due. */
import assert from "node:assert/strict";
import { after, beforeEach, mock, test } from "node:test";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { addTrack, closeTestDatabase, openTestDatabase } from "@wave/client/testing";

import { loadLibraryStore } from "../../../bench/fastAgain/store.ts";
import { loadWithStubs, stubImports } from "../../perf/renderHarness.ts";

const DAY = 24 * 60 * 60 * 1000;
const root = fileURLToPath(new URL("../../../../../", import.meta.url));

const db = await openTestDatabase();
const real = await loadLibraryStore(root, db);
const reads = { list: 0, lookups: 0 };
const phone = {
  enabled: true,
  asked: [] as string[],
  answer: (_name: string): { thumbUrl: string; largeUrl: string } | null => null,
  store: {
    ...real,
    listArtistPhotos: Effect.tap(real.listArtistPhotos, () => Effect.sync(() => reads.list++)),
    artistPhotoLookups: Effect.tap(real.artistPhotoLookups, () =>
      Effect.sync(() => reads.lookups++),
    ),
  },
};
Object.assign(globalThis, { __photoPhone: phone });

const modules = [import.meta.resolve("../artistPhotos.ts")] as const;
const [photos] = await loadWithStubs<[typeof import("../artistPhotos.ts")]>(
  [...modules],
  stubImports(
    modules,
    /^(?:react|effect\/.*|@wave\/core|@wave\/client\/externalStore|\.\/artistPhotoBatch)$/,
    {
      "@wave/client/artworkLookup": {
        findArtistPhoto: `async (name) => {
          const phone = globalThis.__photoPhone;
          phone.asked.push(name);
          return phone.answer(name);
        }`,
      },
      "@/native/waveNative": {
        WaveNative: `{
          saveArtistPhoto: async (key) => ({ path: key + ".jpg", thumbPath: key + ".t.jpg" }),
          clearArtistPhotos: async () => {},
        }`,
      },
      "@/settings/artistPhotos": {
        artistPhotosEnabled: "() => globalThis.__photoPhone.enabled",
        useArtistPhotosEnabled: "() => globalThis.__photoPhone.enabled",
      },
      "./portraitCache": { forgetPortraits: "async () => {}" },
      "./LibraryStore": { LibraryStore: "Effect.sync(() => globalThis.__photoPhone.store)" },
    },
  ),
);

/** Runs [effect]; the stub above already gives it its store. */
const run = (effect: Effect.Effect<void, unknown, unknown>) =>
  Effect.runPromise(effect as Effect.Effect<void, unknown>);

/** What a scan's end runs; the reads, requests and photo changes it cost. */
const scanEnds = async () => {
  Object.assign(reads, { list: 0, lookups: 0 });
  phone.asked = [];
  await run(photos.downloadArtistPhotos);
  return { ...reads, asked: phone.asked };
};
const QUIET = { list: 0, lookups: 0, asked: [] };
const found = () => ({ thumbUrl: "thumb", largeUrl: "large" });
let song = 0;
const addArtist = (artist: string) => addTrack(db, { title: `Song ${song++}`, artist });

beforeEach(async () => {
  mock.timers.reset();
  mock.timers.enable({ apis: ["Date"], now: 1_000 * DAY });
  phone.enabled = true;
  phone.answer = found;
  await run(photos.clearArtistPhotos);
  db.run(sql`DELETE FROM tracks`);
  db.run(sql`DELETE FROM albums`);
  db.run(sql`DELETE FROM artists`);
});
after(() => {
  mock.timers.reset();
  closeTestDatabase(db);
});

test("a second run with nothing new reads, asks and announces nothing, nor after a play", async () => {
  const trackId = addArtist("Sol");
  assert.deepEqual(await scanEnds(), { list: 1, lookups: 1, asked: ["Sol"] });
  const photo = photos.artistPhotoNow("Sol");
  assert.equal(photo?.path, "sol.jpg");
  assert.deepEqual(await scanEnds(), QUIET);
  db.run(sql`INSERT INTO play_events
      (track_id, started_at, listened_ms, duration_ms, end_reason, counted, source)
    VALUES (${trackId}, 1, 180000, 180000, 'completed', 1, 'phone')`);
  assert.deepEqual(await scanEnds(), QUIET);
  assert.equal(photos.artistPhotoNow("Sol"), photo);
});

test("an artist added by any writer is looked up once, and the photos that stay keep their object", async () => {
  addArtist("Sol");
  await scanEnds();
  const photo = photos.artistPhotoNow("Sol");
  addArtist("Lua");
  assert.deepEqual(await scanEnds(), { list: 1, lookups: 1, asked: ["Lua"] });
  assert.equal(photos.artistPhotoNow("Sol"), photo);
  assert.equal(photos.artistPhotoNow("Lua")?.path, "lua.jpg");
  assert.deepEqual(await scanEnds(), QUIET);
});

test("reading the saved photos again changes only the one saved again", async () => {
  addArtist("Sol");
  addArtist("Lua");
  await scanEnds();
  const [sol, lua] = [photos.artistPhotoNow("Sol"), photos.artistPhotoNow("Lua")];
  await run(photos.loadArtistPhotos);
  assert.equal(photos.artistPhotoNow("Sol"), sol);
  db.run(sql`UPDATE artist_photos SET checked_at = checked_at + 1 WHERE artist_key = 'lua'`);
  await run(photos.loadArtistPhotos);
  assert.equal(photos.artistPhotoNow("Sol"), sol);
  assert.notEqual(photos.artistPhotoNow("Lua"), lua);
});

test("a miss is looked up again after a week and a failure after a day, each once", async () => {
  addArtist("Nobody");
  phone.answer = () => null;
  await scanEnds();
  mock.timers.tick(7 * DAY - 1);
  assert.deepEqual(await scanEnds(), QUIET);
  mock.timers.tick(1);
  phone.answer = () => {
    throw new Error("offline");
  };
  assert.deepEqual((await scanEnds()).asked, ["Nobody"]);
  mock.timers.tick(DAY - 1);
  assert.deepEqual(await scanEnds(), QUIET);
  mock.timers.tick(1);
  phone.answer = found;
  assert.deepEqual((await scanEnds()).asked, ["Nobody"]);
  assert.deepEqual(await scanEnds(), QUIET);
});

test("artists left when the service can't be reached are looked up by the next run", async () => {
  for (let i = 0; i < 12; i++) addArtist(`Artist ${i}`);
  phone.answer = () => {
    throw new Error("offline");
  };
  const first = (await scanEnds()).asked;
  assert.ok(first.length < 12);
  phone.answer = found;
  assert.equal((await scanEnds()).asked.length, 12 - first.length);
  assert.deepEqual(await scanEnds(), QUIET);
});

test("a run stopped half way, downloads turned on and photos cleared each start again", async () => {
  addArtist("Sol");
  phone.enabled = false;
  assert.deepEqual(await scanEnds(), QUIET);
  phone.enabled = true;
  const stop = new AbortController();
  phone.answer = () => {
    stop.abort();
    return found();
  };
  await Effect.runPromiseExit(photos.downloadArtistPhotos as Effect.Effect<void, unknown>, {
    signal: stop.signal,
  });
  phone.answer = found;
  assert.deepEqual((await scanEnds()).asked, ["Sol"]);
  await run(photos.clearArtistPhotos);
  assert.equal(photos.artistPhotoNow("Sol"), null);
  assert.deepEqual((await scanEnds()).asked, ["Sol"]);
});

test("photos that expired leave the phone's memory on the next run", async () => {
  addArtist("Sol");
  await scanEnds();
  db.run(sql`DELETE FROM tracks`);
  db.run(sql`DELETE FROM albums`);
  db.run(sql`DELETE FROM artists`);
  await Effect.runPromise(real.forgetArtwork([], Date.now() + 1));
  photos.artistPhotosExpired();
  assert.equal((await scanEnds()).list, 1);
  assert.equal(photos.hasArtistPhoto("Sol"), false);
  assert.deepEqual(await scanEnds(), QUIET);
});
