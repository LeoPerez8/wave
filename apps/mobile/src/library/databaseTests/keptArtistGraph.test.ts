/**
 * The artist graph takes in each write instead of being rebuilt from every row
 * (#1587): after a play (going on, then ended), a catalog add and its prune, a
 * saved page, a song leaving the Library or a play written back in time, the
 * kept graph and the kept catalog equal a read from scratch. A play reads only
 * the plays after the ones taken in.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";
import { runTestSync } from "../../lib/steppedTesting.ts";
import {
  CATALOG_UNSEEN_MS,
  snapshotVersionsAfter,
  type ArtistGraph,
  type PlayEvent,
  type SnapshotSource,
  type SnapshotVersions,
  type YtAlbumSong,
} from "@wave/core";
import { sql } from "drizzle-orm";
import { addCandidates } from "@wave/client/db/candidateCatalog";
import { endPlay, recordPlay, updatePlay } from "@wave/client/db/playHistory";
import { removePlays, restorePlays } from "@wave/client/db/playRemovals";
import { deleteTracksById } from "@wave/client/db/tracks";
import { withSettlingHeld } from "@wave/client/testing";
import {
  createFastAgainFixture,
  type FastAgainFixture,
} from "@wave/client/testing/fastAgainFixture";
import { loadLibraryStore } from "../../../bench/fastAgain/store.ts";
import { createKeptArtistGraph, readArtistGraph } from "../../home/artistGraph.ts";
import { createKeptMixCatalog, readMixCatalog } from "../../home/readMixCatalog.ts";

const root = fileURLToPath(new URL("../../../../../", import.meta.url));
const DAY = 24 * 60 * 60 * 1000;

const online = (i: number): YtAlbumSong => ({
  videoId: `yt-${String(i).padStart(8, "0")}`,
  title: `Streamed ${i}`,
  artists: [`Online Artist ${i % 30} & Guest ${i % 7}`],
  album: `Online Album ${i % 50}`,
  albumId: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});
const play = (trackId: string, startedAt: number, listenedMs = 180_000): PlayEvent => ({
  trackId,
  context: null,
  startedAt,
  listenedMs,
  durationMs: 200_000,
  endReason: listenedMs < 30_000 ? "skipped" : "completed",
  counted: listenedMs >= 30_000,
  source: "phone",
});

/** Streamed plays, catalog songs and saved artist pages. */
const seed = (fixture: FastAgainFixture) => {
  const extra = fixture.size / 10;
  const songs = Array.from({ length: extra }, (_, i) => online(i));
  // Its reads take the history, not the credits each play's write would settle.
  withSettlingHeld(fixture.db, () =>
    songs.forEach((song, i) =>
      recordPlay(fixture.db, play(`yt:${song.videoId}`, fixture.now - 1000 * (i + 1)), false, song),
    ),
  );
  for (let at = 0; at < extra; at += 25)
    addCandidates(
      fixture.db,
      { seeds: [`Online Artist ${at % 30}`], songs: songs.slice(at, at + 25) },
      fixture.now - 30 * DAY + at,
    );
  return songs;
};

const page = (fixture: FastAgainFixture, key: string, name: string, similar: string[]) =>
  fixture.db.run(
    sql`INSERT OR REPLACE INTO yt_artists (artist_key,outcome,checked_at,page) VALUES (${key},'found',0,${JSON.stringify(
      { name, similar: similar.map((other) => ({ name: other, browseId: other, audience: null })) },
    )})`,
  );

/** Every artist each graph knows, with its name and its neighbours in key order. */
const flat = (graph: ArtistGraph) =>
  [...graph.names.keys()]
    .sort()
    .map((key) => [
      key,
      graph.names.get(key),
      [...(graph.edges.get(key) ?? [])].sort(([a], [b]) => (a < b ? -1 : 1)),
    ]);

test("after each write, the kept artist graph and catalog equal a read from scratch", async () => {
  const fixture = await createFastAgainFixture(1000);
  try {
    const songs = seed(fixture);
    const store = await loadLibraryStore(root, fixture.db);
    const graph = createKeptArtistGraph();
    const catalog = createKeptMixCatalog();
    let versions: SnapshotVersions = {};
    const reads: string[] = [];
    const counted = new Proxy(store, {
      get(target, key) {
        const value = Reflect.get(target, key);
        if (typeof value === "function")
          return (...args: unknown[]) => {
            reads.push(String(key));
            return value.apply(target, args);
          };
        if (Effect.isEffect(value)) reads.push(String(key));
        return value;
      },
    });
    const check = (at: string) => {
      reads.length = 0;
      const keptCatalog = runTestSync(catalog.read(counted, Effect.void));
      const scratchCatalog = runTestSync(readMixCatalog(store, Effect.void));
      assert.deepEqual(keptCatalog, scratchCatalog, `${at}: the catalog`);
      const kept = runTestSync(graph.read(counted, Effect.void, keptCatalog, versions));
      const scratch = runTestSync(readArtistGraph(store, Effect.void, scratchCatalog));
      assert.deepEqual(flat(kept), flat(scratch), `${at}: the graph`);
      return [...reads];
    };
    const wrote = (...sources: SnapshotSource[]) => {
      for (const source of sources) versions = snapshotVersionsAfter(versions, source);
    };
    check("first read");
    page(fixture, "k-a", "Online Artist 1 & Guest 1", ["Online Artist 2", "Somebody"]);
    wrote("similar");
    check("a saved page");

    const now = fixture.now;
    const [first, second] = fixture.songIds;
    const id = recordPlay(fixture.db, play(String(first), now + 1000, 1000));
    wrote("plays");
    const started = check("a play starts");
    assert.ok(!started.includes("mixCatalog"), `a play reads no catalog: ${started.join(", ")}`);
    assert.ok(!started.includes("ytArtistSimilar"), `a play reads no pages: ${started.join(", ")}`);
    updatePlay(fixture.db, id, play(String(first), now + 1000, 120_000));
    wrote("plays");
    check("the play goes on");
    endPlay(fixture.db, id, play(String(first), now + 1000, 180_000));
    recordPlay(fixture.db, play(String(second), now + 200_000));
    wrote("plays");
    check("it ends and the next starts");
    recordPlay(fixture.db, play(`yt:${songs[3]!.videoId}`, now + 400_000), false, songs[3]);
    recordPlay(fixture.db, play(String(first), now + 600_000, 5_000));
    wrote("plays");
    check("a streamed play, and a skip");

    const radio = [songs[1]!, songs[40]!, online(9_001), online(9_002)];
    const added = addCandidates(fixture.db, { seeds: ["Online Artist 7"], songs: radio }, now);
    catalog.added(added);
    wrote("catalog");
    const fromAdd = check("a catalog add");
    assert.ok(!fromAdd.includes("mixCatalog"), `an add reads its songs: ${fromAdd.join(", ")}`);
    assert.ok(!fromAdd.includes("graphPlaysAfter"), `an add reads no plays: ${fromAdd.join(", ")}`);
    // Past 60 days the old songs and radios leave; a song that left comes back.
    const later = now + CATALOG_UNSEEN_MS - 10 * DAY;
    catalog.added(
      addCandidates(fixture.db, { seeds: ["Online Artist 9"], songs: [online(9_003)] }, later),
    );
    catalog.added(
      addCandidates(
        fixture.db,
        { seeds: ["Online Artist 8"], songs: [songs[0]!, songs[60]!] },
        later,
      ),
    );
    wrote("catalog");
    check("the prune, and a song coming back");

    deleteTracksById(fixture.db, [second!]);
    wrote("tracks");
    check("a song leaves the Library");
    recordPlay(fixture.db, play(String(first), now - 5 * DAY));
    wrote("plays");
    check("a play written back in time");
    removePlays(fixture.db, [id], later);
    wrote("plays");
    check("a play removed");
    restorePlays(fixture.db, [id], later);
    wrote("plays");
    check("a removed play brought back");
  } finally {
    fixture.close();
  }
});
