import { test } from "node:test";
import assert from "node:assert/strict";
import { openTestDatabase, reopenTestDatabase, closeTestDatabase } from "./testDatabase.ts";
import { sql } from "drizzle-orm";
import {
  readFollowReleases,
  saveFollowReleases,
  hideFollowRelease,
  unhideFollowRelease,
} from "./followReleases.ts";
import { selectUnpushed } from "./syncRows.ts";
test("a release cache and Hide survive restarting the database", async () => {
  const db = await openTestDatabase();
  saveFollowReleases(db, "abba", [], 123);
  hideFollowRelease(db, "deezer:12", 1);
  const reopened = await reopenTestDatabase(db);
  assert.deepEqual(readFollowReleases(reopened), {
    artists: [{ key: "abba", releases: [], checkedAt: 123 }],
    hidden: ["deezer:12"],
  });
  closeTestDatabase(reopened);
});
test("Undo of a Hide goes up as a change just after it; one hidden since, here or elsewhere, stays", async () => {
  const db = await openTestDatabase();
  const hidden = () => readFollowReleases(db).hidden;
  const hiddenAt = hideFollowRelease(db, "deezer:12", 100)!;
  assert.equal(hiddenAt, 100);
  assert.equal(hideFollowRelease(db, "deezer:12", 150), null);
  assert.equal(unhideFollowRelease(db, "deezer:12", hiddenAt), true);
  assert.deepEqual(hidden(), []);
  const [row] = selectUnpushed(db, 100, () => null).rows.hiddenReleases;
  // Another phone's Hide at 102 or later is newer than this, though pulled after it.
  assert.deepEqual([row?.changedAt, row?.deleted], [101, true]);
  assert.equal(unhideFollowRelease(db, "deezer:12", hiddenAt), false);

  const again = hideFollowRelease(db, "deezer:12", 200)!;
  db.run(sql`UPDATE hidden_follow_releases SET changed_at = 300, phone_id = 'other', pushed = 1`);
  assert.equal(unhideFollowRelease(db, "deezer:12", again), false);
  assert.deepEqual(hidden(), ["deezer:12"]);
  closeTestDatabase(db);
});

import { addTrack } from "./testDatabase.ts";
import { recordPlay } from "./playHistory.ts";
import { followReleaseListening } from "./followReleases.ts";
import { followFeed, type FollowRelease } from "@wave/core";
test("owned releases open the Library album and a counted song clears the feed after restart", async () => {
  const db = await openTestDatabase();
  const trackId = addTrack(db, { title: "One", album: "New (Deluxe Edition)", artist: "ABBA" });
  const release: FollowRelease = {
    key: "deezer:1",
    artistKey: "abba",
    title: "New",
    type: "album",
    releaseDate: "2026-10-29",
    artworkUrl: null,
    explicit: false,
    browseId: null,
    videoIds: [],
    recordingKeys: [],
  };
  const input = () => followReleaseListening(db, [release]);
  assert.equal(typeof input().releases[0]?.libraryAlbumId, "number");
  recordPlay(db, {
    trackId: String(trackId),
    context: { kind: "album", id: "1" },
    startedAt: 1,
    listenedMs: 16000,
    durationMs: 180000,
    endReason: "skipped",
    counted: true,
    source: "phone",
  });
  const reopened = await reopenTestDatabase(db);
  const listening = followReleaseListening(reopened, [release]);
  const follows = [
    {
      key: "abba",
      name: "ABBA",
      level: "releases" as const,
      followedAt: Date.UTC(2026, 9, 29),
      deezerId: 1,
      ytBrowseId: null,
    },
  ];
  assert.equal(
    followFeed({ follows, ...listening, now: Date.UTC(2026, 9, 29), hidden: [] }).releaseCards
      .length,
    0,
  );
  closeTestDatabase(reopened);
});
test("streamed counted video ids clear releases without any Library files", async () => {
  const db = await openTestDatabase();
  const release: FollowRelease = {
    key: "deezer:2",
    artistKey: "abba",
    title: "Stream",
    type: "single",
    releaseDate: "2026-10-29",
    artworkUrl: null,
    explicit: false,
    browseId: "MPRE1",
    videoIds: ["abc"],
    recordingKeys: [],
  };
  recordPlay(
    db,
    {
      trackId: "yt:abc",
      context: { kind: "ytAlbum", id: "MPRE1" },
      startedAt: 1,
      listenedMs: 16000,
      durationMs: 180000,
      endReason: "skipped",
      counted: true,
      source: "phone",
    },
    false,
    {
      explicit: false,
      videoId: "abc",
      title: "Song",
      artists: ["ABBA"],
      album: "Stream",
      albumId: "MPRE1",
      artworkUrl: null,
      durationMs: 180000,
    },
  );
  assert.deepEqual(followReleaseListening(db, [release]).countedPlays, ["abc"]);
  closeTestDatabase(db);
});

import { addLibrary, traceQueries } from "./testDatabase.ts";
import { keyFollowArtists } from "./followReleases.ts";
const newAlbum = (artistKey: string, title: string): FollowRelease => ({
  key: `deezer:${artistKey}`,
  artistKey,
  title,
  type: "album",
  releaseDate: "2026-10-29",
  artworkUrl: null,
  explicit: false,
  browseId: null,
  videoIds: [],
  recordingKeys: [],
});
const readsEveryArtist = (db: Awaited<ReturnType<typeof openTestDatabase>>) => {
  const traced = traceQueries(db, () => followReleaseListening(db, [newAlbum("abba", "New")]));
  const artistReads = traced.queries.filter((q) => /\bartists\b/u.test(q.sql));
  return {
    result: traced.result,
    rows: artistReads.reduce((sum, q) => sum + q.rows, 0),
    scans: artistReads.some((q) => q.plan.some((step) => /^SCAN artists\b/u.test(step))),
  };
};
test("a followed artist's albums are found without reading the Library's thousands of artists (#1552)", async () => {
  const db = await openTestDatabase();
  addLibrary(db, { tracks: 6_000, artists: 5_000, albums: 3_000 });
  addTrack(db, { title: "One", album: "New (Deluxe Edition)", artist: "ÁBBA" });
  await keyFollowArtists(db, async () => {});
  const read = readsEveryArtist(db);
  assert.equal(typeof read.result.releases[0]?.libraryAlbumId, "number");
  assert.equal(read.scans, false, "the read scans the artists table");
  assert.ok(read.rows <= 2, `the read stepped through ${read.rows} artists`);
  closeTestDatabase(db);
});
import { migrateTestDatabase } from "./testDatabase.ts";
test("after the update, the follow cards are the same before and after the artists are keyed (#1552)", async () => {
  const db = await openTestDatabase({ through: "0071_quiet_kept_triggers" });
  addTrack(db, { title: "One", album: "Arrival (Remastered)", artist: "The Beatlés" });
  addTrack(db, { title: "Two", album: "Voyage", artist: "ABBA & Friends" });
  addTrack(db, { title: "Three", album: "Other", artist: "Someone else" });
  await migrateTestDatabase(db);
  const releases = [
    newAlbum("beatles", "Arrival"),
    newAlbum("abba and friends", "Voyage"),
    newAlbum("abba and friends", "Not owned"),
  ];
  const owned = (read: ReturnType<typeof followReleaseListening>) =>
    read.releases.map((r) => r.libraryAlbumId !== null);
  const before = followReleaseListening(db, releases);
  assert.deepEqual(owned(before), [true, true, false]);
  await keyFollowArtists(db, async () => {});
  const after = traceQueries(db, () => followReleaseListening(db, releases));
  assert.deepEqual(after.result, before);
  const artistRows = after.queries
    .filter((q) => /\bartists\b/u.test(q.sql))
    .reduce((sum, q) => sum + q.rows, 0);
  assert.equal(artistRows, 2, "only the followed artists are read once keyed");
  closeTestDatabase(db);
});
import { followArtistKey } from "@wave/core";
import { REFERENCE_SIZE, referenceCatalogue, seedReferenceLibrary } from "./referenceSeed.ts";
test("a scanned Library's artists are found by their follow keys with no upkeep (#1552)", async () => {
  const catalogue = referenceCatalogue({
    ...REFERENCE_SIZE,
    songs: 600,
    artists: 200,
    albums: 300,
    plays: 200,
    playlists: 2,
  });
  const db = await openTestDatabase();
  seedReferenceLibrary(db, catalogue, {
    root: "/storage/emulated/0/Music",
    facts: () => ({ sizeBytes: 4_000, modifiedAt: 1_700_000_000_000 }),
    now: Date.UTC(2026, 10, 28),
  });
  const releases = catalogue.follows.map((artist) => ({
    ...newAlbum(followArtistKey(artist), catalogue.songs.find((s) => s.artist === artist)!.album),
    key: `deezer:${artist}`,
  }));
  const read = traceQueries(db, () => followReleaseListening(db, releases));
  assert.deepEqual(
    read.result.releases.map((r) => r.libraryAlbumId !== null),
    releases.map(() => true),
  );
  const artistRows = read.queries
    .filter((q) => /\bartists\b/u.test(q.sql))
    .reduce((sum, q) => sum + q.rows, 0);
  assert.equal(artistRows, catalogue.follows.length);
  closeTestDatabase(db);
});
test("the follow cards' plays are read in the same few statements however many releases (#1589)", async () => {
  const db = await openTestDatabase();
  const albumsOwned = ["Arrival", "Voyage", "Gold", "Visitors", "Waterloo"];
  for (const [at, album] of albumsOwned.entries()) {
    const id = addTrack(db, { title: `Song ${at}`, album, artist: "ABBA" });
    if (at % 2 === 0)
      recordPlay(db, {
        trackId: String(id),
        context: { kind: "album", id: String(at) },
        startedAt: 1 + at,
        listenedMs: 16000,
        durationMs: 180000,
        endReason: "skipped",
        counted: true,
        source: "phone",
      });
  }
  await keyFollowArtists(db, async () => {});
  const releases = [
    ...albumsOwned.map((title) => newAlbum("abba", title)),
    { ...newAlbum("abba", "Not owned"), videoIds: ["v1", "v2"], recordingKeys: ["r1"] },
    newAlbum("someone", "Elsewhere"),
  ];
  const read = traceQueries(db, () => followReleaseListening(db, releases));
  // Each release on its own, as the read checked them one by one before.
  const alone = releases.map((r) => followReleaseListening(db, [r]));
  assert.deepEqual(
    read.result.releases,
    alone.map((one) => one.releases[0]),
  );
  assert.deepEqual(
    new Set(read.result.countedPlays),
    new Set(alone.flatMap((one) => one.countedPlays)),
  );
  assert.ok(read.result.countedPlays.length >= 3, "the played albums' songs count");
  const few = traceQueries(db, () => followReleaseListening(db, [releases[0]!, releases[5]!]));
  assert.equal(read.queries.length, few.queries.length, "statements grow with the releases");
  closeTestDatabase(db);
});
