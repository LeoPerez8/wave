/**
 * Home's follow cards' read (`read release listening`, #1552) on the reference phone's Library
 * (`referenceSeed.ts`: 900 artists, 5 followed) and on one of 5,000 artists. "Before" is the
 * read with no follow keys written, as on the update's first launch: it reads every artist and
 * keys each name, as every read did before #1552. "After" finds the followed artists by the
 * follow keys' index. Each followed artist has two new releases, one in the Library and one not
 * (the first row reads one artist's two, as a return to Home often does). Checks both give the same answer, then prints each one's median time.
 *
 * Desktop numbers: Node with sql.js, not the phone's SQLite or Hermes. Run from the repo root:
 *
 *   node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON apps/mobile/bench/releaseListening.ts [--quick]
 */
import { followArtistKey, type FollowRelease } from "@wave/core";
import { sql } from "drizzle-orm";
import assert from "node:assert/strict";

import { followReleaseListening, keyFollowArtists } from "@wave/client/db/followReleases";
import { referenceCatalogue, seedReferenceLibrary } from "@wave/client/db/referenceSeed";
import {
  addLibrary,
  closeTestDatabase,
  openTestDatabase,
  type TestDatabase,
} from "@wave/client/testing";

import { printMeta, timeRuns } from "./measure.ts";

const quick = process.argv.includes("--quick");
const RUNS = quick ? 5 : 21;
const now = Date.UTC(2026, 10, 28);

const release = (artist: string, title: string, n: number): FollowRelease => ({
  key: `deezer:${n}`,
  artistKey: followArtistKey(artist),
  title,
  type: "album",
  releaseDate: "2026-11-20",
  artworkUrl: null,
  explicit: false,
  browseId: null,
  videoIds: [],
  recordingKeys: [],
});

const measure = async (label: string, db: TestDatabase, releases: readonly FollowRelease[]) => {
  await keyFollowArtists(db, async () => {});
  const read = () => followReleaseListening(db, releases);
  const keyed = read();
  // The rows as the update's first launch finds them, before the upkeep keys them.
  db.run(sql`UPDATE artists SET follow_key = NULL`);
  assert.deepEqual(read(), keyed);
  const before = timeRuns(read, RUNS);
  await keyFollowArtists(db, async () => {});
  const after = timeRuns(read, RUNS);
  const owned = keyed.releases.filter((r) => r.libraryAlbumId !== null);
  assert.equal(owned.length, releases.length / 2);
  const artists = db.get<{ n: number }>(sql`SELECT count(*) AS n FROM artists`)!.n;
  console.log(
    `${label.padEnd(40)} ${String(artists).padStart(6)} artists  before ${String(before.ms).padStart(7)} ms  after ${String(after.ms).padStart(6)} ms`,
  );
};

printMeta({ runs: RUNS });

const catalogue = referenceCatalogue();
const albumOf = (artist: string) => catalogue.songs.find((song) => song.artist === artist)!.album;
const releases = catalogue.follows.flatMap((artist, i) => [
  release(artist, albumOf(artist), i * 2),
  release(artist, `Not in the Library ${i}`, i * 2 + 1),
]);
const seed = (db: TestDatabase) =>
  seedReferenceLibrary(db, catalogue, {
    root: "/storage/emulated/0/Music/Wave Seed",
    facts: (song) => ({ sizeBytes: 1_000 + song.durationMs / 1_000, modifiedAt: now }),
    now,
  });

const reference = await openTestDatabase();
seed(reference);
await measure("reference seed, 1 release", reference, releases.slice(0, 2));
await measure("reference seed, 5 followed", reference, releases);
closeTestDatabase(reference);

const large = await openTestDatabase();
seed(large);
addLibrary(large, { tracks: 10_000, artists: 5_000, albums: 4_000 });
await measure("reference seed + 5,000 artists", large, releases);
closeTestDatabase(large);
