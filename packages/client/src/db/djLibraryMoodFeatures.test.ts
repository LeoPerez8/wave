/// <reference types="node" />
import assert from "node:assert/strict";
import { test } from "node:test";

import { djMoodFeaturesSteps, finishSteps, normalizeTrack } from "@wave/core";
import { eq } from "drizzle-orm";

import type { IndexedTrack } from "../types.ts";
import { addCandidates } from "./candidateCatalog.ts";
import { creditSplits } from "./credits.ts";
import {
  DJ_LIBRARY_MOOD_MISS_TTL_MS,
  menuSoundGaps,
  missingMenuSound,
  librarySoundPage,
  djLibraryMoodFeatureRows,
  transitionFeatureSteps,
  keepDjLibraryMoodFeatures,
  pendingDjLibraryMoodSongs,
  selectDjLibraryMoodFeatures,
} from "./djLibraryMoodFeatures.ts";
import { keepDjMoodFeatures, selectDjMoodFeatures, pendingDjMoodSongs } from "./djMoodFeatures.ts";
import { readConnections, replayRead } from "./offThreadReads.ts";
import { saveBatch } from "./save.ts";
import { tracks } from "./schema.ts";
import { asyncReadClient, openTestDatabase } from "./testDatabase.ts";
import { trackQuery } from "./tracks.ts";

type Db = Awaited<ReturnType<typeof openTestDatabase>>;

/** A file as the scanner reads it, with the ISRC tag [isrc]. */
const scanned = (title: string, isrc: string | null): IndexedTrack => ({
  ...normalizeTrack({ path: `/Music/${title}.mp3`, title, artist: "Artist", durationMs: 1 }),
  sizeBytes: 1_000,
  modifiedAt: 1,
  sampleRate: null,
  bitrateKbps: null,
  artworkHash: null,
  hasLyrics: false,
  explicit: "unknown",
  isrc,
});

const save = (db: Db, tracks: readonly IndexedTrack[]) =>
  saveBatch(db, creditSplits(), tracks, [], [], 1_000);

const idOf = (db: Db, title: string): number => {
  const row = trackQuery(db)
    .all()
    .find((song) => song.title === title);
  assert.ok(row, title);
  return row.id;
};

const loud = { energy: 0.9, valence: 0.8, acousticness: 0.1, mode: 1 as const };

test("Fix Song asks for missing profiles independently of tags and stops after a match", async () => {
  const db = await openTestDatabase();
  save(db, [scanned("Song", "USRC17607839")]);
  const trackId = idOf(db, "Song");
  assert.deepEqual(missingMenuSound(db, [trackId], ["saved"]), true);
  keepDjLibraryMoodFeatures(db, [{ trackId, isrc: "USRC17607839", features: loud, checkedAt: 10 }]);
  assert.equal(missingMenuSound(db, [trackId], []), false);
  assert.equal(missingMenuSound(db, [], ["saved"]), true);
});

test("one read says which of a list's songs lack sound, as each song's menu would", async () => {
  const db = await openTestDatabase();
  save(db, [scanned("Lacking", "USRC17607839"), scanned("Heard", "GBAYE0601498")]);
  const lacking = idOf(db, "Lacking");
  const heard = idOf(db, "Heard");
  keepDjLibraryMoodFeatures(db, [
    { trackId: heard, isrc: "GBAYE0601498", features: loud, checkedAt: 10 },
  ]);
  const heardVideo = {
    videoId: "v1",
    title: "Heard",
    artists: ["Artist"],
    album: null,
    albumId: null,
    durationMs: 1,
    artworkUrl: null,
    explicit: false,
  };
  addCandidates(db, { songs: [heardVideo], seeds: ["Artist"] }, 10);
  keepDjMoodFeatures(db, [{ videoId: "v1", isrc: null, features: loud, checkedAt: 10 }]);
  const gaps = menuSoundGaps(db, [lacking, heard, 999], ["v1", "v2", ""]);
  assert.deepEqual(gaps, { ids: [lacking], videos: ["v2"] });
  // Each agrees with the one-song read its React menu makes as it opens.
  for (const id of [lacking, heard])
    assert.equal(missingMenuSound(db, [id], []), gaps.ids.includes(id));
  for (const video of ["v1", "v2"])
    assert.equal(missingMenuSound(db, [], [video]), gaps.videos.includes(video));
  assert.deepEqual(menuSoundGaps(db, [], []), { ids: [], videos: [] });
});

test("a tag qualifies a song while an unlinked file stays unknown", async () => {
  const db = await openTestDatabase();
  save(db, [scanned("Tagged", "USRC17607839"), scanned("Untagged", null)]);
  assert.deepEqual(
    pendingDjLibraryMoodSongs(db, 0, 10).map(({ trackId, isrc }) => ({ trackId, isrc })),
    [{ trackId: idOf(db, "Tagged"), isrc: "USRC17607839" }],
  );
});

test("a match is kept against the Library track for good, a miss for 30 days", async () => {
  const db = await openTestDatabase();
  save(db, [scanned("Found", "USRC17607839"), scanned("Missed", "GBAYE0601498")]);
  const found = idOf(db, "Found");
  const missed = idOf(db, "Missed");
  keepDjLibraryMoodFeatures(db, [
    { trackId: found, isrc: "USRC17607839", features: loud, checkedAt: 10 },
    { trackId: missed, isrc: "GBAYE0601498", features: null, checkedAt: 10 },
  ]);
  assert.deepEqual(selectDjLibraryMoodFeatures(db), new Map([[String(found), loud]]));
  assert.deepEqual(pendingDjLibraryMoodSongs(db, 0, 11), []);
  assert.deepEqual(
    pendingDjLibraryMoodSongs(db, 0, 10 + DJ_LIBRARY_MOOD_MISS_TTL_MS).map((s) => s.trackId),
    [missed],
  );
  keepDjLibraryMoodFeatures(db, [
    { trackId: found, isrc: "USRC17607839", features: null, checkedAt: 20 },
  ]);
  assert.equal(selectDjLibraryMoodFeatures(db).get(String(found))?.energy, 0.9);
});

test("a file whose ISRC tag changes is looked up again and its old features stop counting", async () => {
  const db = await openTestDatabase();
  save(db, [scanned("Song", "USRC17607839")]);
  const id = idOf(db, "Song");
  keepDjLibraryMoodFeatures(db, [
    { trackId: id, isrc: "USRC17607839", features: loud, checkedAt: 10 },
  ]);
  save(db, [{ ...scanned("Song", "GBAYE0601498"), modifiedAt: 2 }]);
  assert.deepEqual(selectDjLibraryMoodFeatures(db), new Map());
  assert.deepEqual(
    pendingDjLibraryMoodSongs(db, 0, 11).map(({ trackId, isrc }) => ({ trackId, isrc })),
    [{ trackId: id, isrc: "GBAYE0601498" }],
  );
  keepDjLibraryMoodFeatures(db, [
    { trackId: id, isrc: "GBAYE0601498", features: { ...loud, energy: 0.2 }, checkedAt: 12 },
  ]);
  assert.equal(selectDjLibraryMoodFeatures(db).get(String(id))?.energy, 0.2);
});

test("pages follow track ids after the last one", async () => {
  const db = await openTestDatabase();
  save(db, [scanned("A", "USRC17607831"), scanned("B", "USRC17607832")]);
  const [first, second] = pendingDjLibraryMoodSongs(db, 0, 10, 1).concat(
    pendingDjLibraryMoodSongs(db, idOf(db, "A"), 10, 1),
  );
  assert.equal(first?.trackId, idOf(db, "A"));
  assert.equal(second?.trackId, idOf(db, "B"));
});

test("a song downloaded from a video goes by that video's stream features before its ISRC tag's", async () => {
  const db = await openTestDatabase();
  save(db, [scanned("Downloaded", "USRC17607839"), scanned("Streamless", null)]);
  const downloaded = idOf(db, "Downloaded");
  db.update(tracks).set({ videoId: "v1" }).where(eq(tracks.id, downloaded)).run();
  keepDjLibraryMoodFeatures(db, [
    { trackId: downloaded, isrc: "USRC17607839", features: loud, checkedAt: 10 },
  ]);
  const calm = { energy: 0.2, valence: 0.6, acousticness: 0.8, mode: 1 as const };
  addCandidates(
    db,
    {
      songs: [
        {
          videoId: "v1",
          title: "Downloaded",
          artists: ["Artist"],
          album: null,
          albumId: null,
          durationMs: 1,
          artworkUrl: null,
          explicit: false,
        },
      ],
      seeds: ["Artist"],
    },
    10,
  );
  keepDjMoodFeatures(db, [{ videoId: "v1", isrc: null, features: calm, checkedAt: 10 }]);
  assert.deepEqual(selectDjLibraryMoodFeatures(db), new Map([[String(downloaded), calm]]));
});

test("the Library's features read in one statement, off the thread as on it (#1532)", async () => {
  const db = await openTestDatabase();
  save(db, [scanned("Downloaded", "USRC17607839"), scanned("Tagged", "GBAYE0601498")]);
  const downloaded = idOf(db, "Downloaded");
  const tagged = idOf(db, "Tagged");
  db.update(tracks).set({ videoId: "v1" }).where(eq(tracks.id, downloaded)).run();
  const calm = { energy: 0.2, valence: 0.6, acousticness: 0.8, mode: 1 as const };
  keepDjLibraryMoodFeatures(db, [
    { trackId: downloaded, isrc: "USRC17607839", features: loud, checkedAt: 10 },
    { trackId: tagged, isrc: "GBAYE0601498", features: loud, checkedAt: 10 },
  ]);
  addCandidates(
    db,
    {
      songs: [
        {
          videoId: "v1",
          title: "Downloaded",
          artists: ["Artist"],
          album: null,
          albumId: null,
          durationMs: 1,
          artworkUrl: null,
          explicit: false,
        },
      ],
      seeds: ["Artist"],
    },
    10,
  );
  keepDjMoodFeatures(db, [{ videoId: "v1", isrc: null, features: calm, checkedAt: 10 }]);
  const reads = readConnections(async () => asyncReadClient(db));
  const replayed = await replayRead(reads, djLibraryMoodFeatureRows, () => 0);
  assert.equal(replayed.statements, 1);
  assert.deepEqual(
    finishSteps(djMoodFeaturesSteps(replayed.value)),
    new Map([
      [String(downloaded), calm],
      [String(tagged), loud],
    ]),
  );
  assert.deepEqual(
    finishSteps(djMoodFeaturesSteps(replayed.value)),
    selectDjLibraryMoodFeatures(db),
  );
});

test("upgrade shares current ISRC evidence with a saved copy of the same video only", async () => {
  const { sql } = await import("drizzle-orm");
  const { migrateTestDatabase } = await import("./testDatabase.ts");
  const db = await openTestDatabase({ through: "0078_genre_classifications" });
  save(db, [
    scanned("Song", "USRC17607839"),
    scanned("Stream", null),
    scanned("Song (Live)", null),
  ]);
  const file = idOf(db, "Song");
  const stream = idOf(db, "Stream");
  db.update(tracks).set({ videoId: "video" }).run();
  db.update(tracks).set({ path: null, title: "Song" }).where(eq(tracks.id, stream)).run();
  db.run(sql`INSERT INTO dj_library_mood_features(track_id,isrc,energy,valence,acousticness,mode,checked_at)
    VALUES (${file},'USRC17607839',0.9,0.8,0.1,1,10)`);
  await migrateTestDatabase(db);
  assert.deepEqual(
    selectDjLibraryMoodFeatures(db),
    new Map([
      [String(file), loud],
      [String(stream), loud],
    ]),
  );
  assert.deepEqual(pendingDjLibraryMoodSongs(db, 0, 11), []);
  db.update(tracks).set({ videoId: "changed" }).where(eq(tracks.id, stream)).run();
  assert.equal(selectDjLibraryMoodFeatures(db).has(String(stream)), false);
});

test("a resumed scan keeps field dates, retries partial answers and rejects an earlier edition's response", async () => {
  const { librarySoundProfiles } = await import("./djLibraryMoodFeatures.ts");
  const db = await openTestDatabase();
  save(db, [scanned("Song", "USRC17607839")]);
  const [song] = pendingDjLibraryMoodSongs(db, 0, 10);
  assert.ok(song);
  keepDjLibraryMoodFeatures(db, [{ ...song, features: { energy: 0, tempo: 110 }, checkedAt: 10 }]);
  assert.deepEqual(pendingDjLibraryMoodSongs(db, 0, 11), []);
  const now = DJ_LIBRARY_MOOD_MISS_TTL_MS + 10;
  assert.equal(pendingDjLibraryMoodSongs(db, 0, now).length, 1);
  keepDjLibraryMoodFeatures(db, [
    { ...song, features: { acousticness: 0.3, valence: 0.4 }, checkedAt: now },
  ]);
  const profile = librarySoundProfiles(db).get(song.trackId)!;
  assert.deepEqual(profile.energy, {
    value: 0,
    at: 10,
    source: "reccobeats",
    confidence: "isrc",
    version: 1,
  });
  assert.equal(profile.tempo?.value, 110);
  assert.equal(profile.valence?.at, now);
  assert.deepEqual(pendingDjLibraryMoodSongs(db, 0, now * 2), []);
  db.update(tracks).set({ title: "Song (Live)" }).run();
  keepDjLibraryMoodFeatures(db, [{ ...song, features: loud, checkedAt: now + 1 }]);
  assert.equal(librarySoundProfiles(db).size, 0);
});

test("a page sends only unique ISRCs, checks consent after pacing and discards interrupted answers", async () => {
  const { librarySoundPage } = await import("./djLibraryMoodFeatures.ts");
  const song = { trackId: 1, isrc: "USRC17607839", recording: "one" };
  let on = true;
  const calls: string[][] = [];
  const ports = {
    enabled: () => on,
    pace: async () => {},
    now: () => 42,
    request: async (ids: readonly string[]) => {
      calls.push([...ids]);
      return [{ isrc: song.isrc, energy: 0 }];
    },
  };
  assert.equal(
    await librarySoundPage([song], {
      ...ports,
      pace: async () => {
        on = false;
      },
    }),
    null,
  );
  assert.deepEqual(calls, []);
  on = true;
  const writes = await librarySoundPage([song, { ...song, trackId: 2 }], ports);
  assert.deepEqual(calls, [[song.isrc]]);
  assert.deepEqual(writes?.[0]?.features, { energy: 0 });
  assert.equal(
    await librarySoundPage([song], {
      ...ports,
      request: async () => {
        on = false;
        return [];
      },
    }),
    null,
  );
});

test("recent candidates run first without starving older tracks, and failed pages back off", async () => {
  const db = await openTestDatabase();
  const { DJ_MOOD_RETRY_MS } = await import("./djMoodFeatures.ts");
  const { librarySoundPage } = await import("./djLibraryMoodFeatures.ts");
  save(
    db,
    Array.from({ length: 7 }, (_, n) => scanned("Song" + n, "USRC1760783" + n)),
  );
  for (let n = 1; n <= 6; n++) {
    const videoId = "v" + n;
    db.update(tracks)
      .set({ videoId })
      .where(eq(tracks.id, idOf(db, "Song" + n)))
      .run();
    addCandidates(
      db,
      {
        songs: [
          {
            videoId,
            title: "Song" + n,
            artists: ["Artist"],
            durationMs: 1,
            album: null,
            albumId: null,
            artworkUrl: null,
            explicit: false,
          },
        ],
        seeds: ["Artist"],
      },
      n,
    );
  }
  const page = pendingDjLibraryMoodSongs(db, 0, 100, 4);
  assert.deepEqual(
    page.map((s) => s.isrc),
    ["USRC17607836", "USRC17607835", "USRC17607834", "USRC17607830"],
  );
  const writes = await librarySoundPage(page, {
    enabled: () => true,
    pace: async () => {},
    now: () => 100,
    request: async () => {
      throw Error("offline");
    },
  });
  assert.ok(writes);
  keepDjLibraryMoodFeatures(db, writes);
  assert.equal(pendingDjLibraryMoodSongs(db, 0, 99 + DJ_MOOD_RETRY_MS).length, 3);
  assert.equal(pendingDjLibraryMoodSongs(db, 0, 100 + DJ_MOOD_RETRY_MS).length, 7);
});

test("one untagged saved copy can lead the lookup, while conflicting or unrelated tags cannot qualify it", async () => {
  const db = await openTestDatabase();
  save(db, [
    scanned("Stream", null),
    scanned("Song", "USRC17607839"),
    scanned("Other", "USRC17607838"),
  ]);
  const stream = idOf(db, "Stream");
  db.update(tracks).set({ videoId: "video" }).run();
  db.update(tracks).set({ title: "Song", path: null }).where(eq(tracks.id, stream)).run();
  const page = pendingDjLibraryMoodSongs(db, 0, 10);
  assert.equal(page.length, 2);
  assert.equal(page.find((song) => song.trackId === stream)?.isrc, "USRC17607839");
  db.update(tracks)
    .set({ title: "Song" })
    .where(eq(tracks.id, idOf(db, "Other")))
    .run();
  assert.equal(
    pendingDjLibraryMoodSongs(db, 0, 10).some((song) => song.trackId === stream),
    false,
  );
});

test("a Library response is also the stream's DJ answer, without another catalog request", async () => {
  const db = await openTestDatabase();
  save(db, [scanned("Song", "USRC17607839")]);
  db.update(tracks).set({ videoId: "video" }).run();
  addCandidates(
    db,
    {
      songs: [
        {
          videoId: "video",
          title: "Song",
          artists: ["Artist"],
          durationMs: 1,
          album: null,
          albumId: null,
          artworkUrl: null,
          explicit: false,
        },
      ],
      seeds: ["Artist"],
    },
    10,
  );
  const [song] = pendingDjLibraryMoodSongs(db, 0, 10);
  // The concurrent catalog worker cannot race a pending trusted lookup with a search.
  assert.equal(pendingDjMoodSongs(db, "", 10, 40, ["video"]).songs.length, 0);
  keepDjLibraryMoodFeatures(db, [{ ...song!, features: loud, checkedAt: 10 }]);
  assert.deepEqual(selectDjMoodFeatures(db, ["video"]).get("video"), loud);
  assert.equal(pendingDjMoodSongs(db, "", 11).songs.length, 0);
  db.update(tracks).set({ title: "Song (Live)" }).run();
  assert.equal(selectDjMoodFeatures(db, ["video"]).size, 0);
});

test("two continuous fields can guide Magic Queue while manual DJ still requires mode", async () => {
  const db = await openTestDatabase();
  save(db, [scanned("Partial", "USRC17607839")]);
  const [song] = pendingDjLibraryMoodSongs(db, 0, 10);
  keepDjLibraryMoodFeatures(db, [
    { ...song!, features: { energy: 0, valence: 0.4 }, checkedAt: 10 },
  ]);
  assert.equal(selectDjLibraryMoodFeatures(db).size, 0);
  const profiles = finishSteps(transitionFeatureSteps(djLibraryMoodFeatureRows(db, true)));
  assert.deepEqual(profiles.get(String(song!.trackId)), {
    energy: 0,
    valence: 0.4,
    acousticness: null,
  });
});

test("a rejected code does not turn the rest of a mobile Library page into misses", async () => {
  const db = await openTestDatabase();
  const good = "GBAYE0601498";
  save(db, [scanned("Good", good), scanned("Rejected", "USRC17607839")]);
  const writes = await librarySoundPage(pendingDjLibraryMoodSongs(db, 0, 10), {
    enabled: () => true,
    now: () => 10,
    pace: async () => {},
    request: async (codes) => {
      if (codes.some((code) => code !== good)) throw new RangeError("rejected");
      return [{ isrc: good, ...loud }];
    },
    rejected: (error) => error instanceof RangeError,
  });
  assert.equal(writes?.find((w) => w.isrc === good)?.features?.energy, 0.9);
  assert.equal(writes?.find((w) => w.isrc !== good)?.failed, true);
});
