import assert from "node:assert/strict";
import { test } from "node:test";
import * as Effect from "effect/Effect";
import { runTestSync } from "../../lib/steppedTesting.ts";
import { fileURLToPath } from "node:url";
import { mixKnownSongs, artistPlayTotals, rankPlays, statsWindow } from "@wave/core";
import { loadLibraryStore } from "../../../bench/fastAgain/store.ts";
import { readMixInputs } from "../../home/mixInputs.ts";
import { createFastAgainFixture } from "@wave/client/testing/fastAgainFixture";
import { sql } from "drizzle-orm";
import { deleteTracksById } from "@wave/client/db/tracks";
import { addTrack, openTestDatabase, traceQueries } from "@wave/client/testing";
import { creditSplits, relinkCredits } from "@wave/client/db/credits";
import { recordPlay } from "@wave/client/db/playHistory";
import { linkFileSongs } from "@wave/client/db/songs";
import { playedEntityTotals } from "@wave/client/db/playedEntities";
import type { PlayEvent, YtAlbumSong } from "@wave/core";
const collect = <A>(
  read: (
    after: number,
  ) => Effect.Effect<import("@wave/client/db/artistGraph").GraphPage<A, number>, unknown>,
) => {
  const rows: A[] = [];
  let after = 0;
  for (;;) {
    const page = runTestSync(read(after));
    rows.push(...page.rows);
    if (page.next === null) return rows;
    after = page.next;
  }
};
const root = fileURLToPath(new URL("../../../../../", import.meta.url));
test("mix, graph and taste pages seek past a cursor with indexed projection lookups", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    const pages = [
      ["mixSongsPage", 128, "tracks"],
      ["mixArtistsPage", 128, "a"],
      ["mixCreditPage", 128, "t"],
      ["mixHistoryPage", 128, "play_events"],
      ["mixStreamedPlaysPage", 128, "t"],
      ["mixCreditNamesPage", 128, "t"],
      ["mixPlaylistedPage", 128, "pi"],
      ["mixCatalogPage", 128, "candidate_songs"],
      ["graphCatalogPage", 128, "candidate_songs"],
      ["graphRadioPage", 128, "candidate_radios"],
      ["tasteFavoritesPage", 128, "song_stars"],
      ["tasteDownloadsPage", 128, "tracks"],
      ["tasteArtistsPage", 128, "a"],
    ] as const;
    for (const [name, cursor, table] of pages) {
      const page: Effect.Effect<unknown, unknown> = store[name](cursor);
      const { queries } = traceQueries(fixture.db, () => runTestSync(page));
      assert.ok(queries.length > 0, `${name} ran no SQL`);
      for (const [index, query] of queries.entries()) {
        assert.ok(query.rows <= 128, `${name} returned ${query.rows} rows`);
        // The favorites page then reads its live stars' files by song, by index.
        const driving =
          name === "tasteFavoritesPage" && index > 0
            ? /^SEARCH f USING COVERING INDEX song_files_song_idx \(song_id=\?\)/
            : new RegExp(`^SEARCH ${table} USING INTEGER PRIMARY KEY \\(rowid>\\?`);
        assert.match(
          query.plan[0]!,
          driving,
          `${name} must seek the driving source, including the genres range query`,
        );
        assert.doesNotMatch(query.sql, /OFFSET/i);
        // Aggregate co-routines and json_each may scan their local input; joined tables must seek.
        assert.ok(
          query.plan.every(
            (step) =>
              !/^SCAN (?:tracks|artists|albums|track_artists|album_artists|play_events|song_totals|song_files|song_aliases|songs|playlist_items|playlists)\b/.test(
                step,
              ),
          ),
          `${name}: ${query.plan.join("; ")}`,
        );
      }
      if (name === "mixSongsPage") {
        assert.equal(queries.length, 2);
        assert.match(queries[1]!.plan[0]!, /\(rowid>\? AND rowid<\?\)/);
      }
      if (name === "mixArtistsPage") {
        const plan = queries[0]!.plan.join("; ");
        assert.match(plan, /track_artists.*INDEX track_artists_artist_idx \(artist_id=\?\)/);
        assert.match(plan, /albums.*INDEX albums_album_artist_idx \(album_artist_id=\?\)/);
        assert.match(plan, /aa.*INDEX album_artists_artist_idx \(artist_id=\?\)/);
        assert.match(plan, /t.*INDEX tracks_album_idx \(album_id=\?\)/);
      }
      if (name === "tasteArtistsPage") {
        assert.equal(queries.length, 1);
        assert.doesNotMatch(queries[0]!.sql, /count\(|JOIN|EXISTS|artwork/i);
        for (const artist of runTestSync(store.tasteArtistsPage(0)))
          assert.deepEqual(Object.keys(artist), ["id", "name"]);
      }
    }
    const similar = traceQueries(fixture.db, () => runTestSync(store.graphSimilarPage("a")));
    assert.equal(similar.queries.length, 1);
    assert.ok(similar.queries[0]!.rows <= 128);
    assert.match(similar.queries[0]!.plan[0]!, /^SEARCH yt_artists.*\(artist_key>\?\)/);
    for (const name of ["graphPlayPage", "tastePlaysPage"] as const) {
      const page: Effect.Effect<unknown, unknown> = store[name]([100, 128]);
      const { queries } = traceQueries(fixture.db, () => runTestSync(page));
      assert.equal(queries.length, 2);
      assert.ok(queries.reduce((rows, query) => rows + query.rows, 0) <= 128);
      assert.match(
        queries[0]!.plan[0]!,
        /play_events_started_at_idx \(started_at=\? AND rowid>\?\)/,
      );
      assert.match(queries[1]!.plan[0]!, /play_events_started_at_idx \(started_at>\?\)/);
      assert.ok(queries.every((query) => !/OFFSET/i.test(query.sql)));
    }
  } finally {
    fixture.close();
  }
});

test("daily mix reads preserve complete Library order/credits/genres and all-time play totals", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    fixture.db.run(
      sql`INSERT INTO track_artists (track_id,artist_id,position) VALUES (${fixture.songIds[1]!},${fixture.targets.large.artistId},1)`,
    );
    fixture.db.run(
      sql`UPDATE tracks SET genres = '["Rock","Alternative Metal"]' WHERE id = ${fixture.songIds[1]!}`,
    );
    fixture.db.run(sql`UPDATE play_events SET started_at = ${fixture.now + 1000} WHERE id = 2`);
    deleteTracksById(fixture.db, [fixture.songIds[3]!]);
    const genres = new Map(runTestSync(store.listSongGenres).map((row) => [row.id, row.genres]));
    const expected = {
      songs: runTestSync(store.listSongs).map((song) => {
        const values = genres.get(song.id);
        return values === undefined ? song : { ...song, genres: values };
      }),
      artists: runTestSync(store.listArtists),
      // By file id, as the mix reads them.
      plays: runTestSync(store.trackPlayTotals(statsWindow("all", fixture.now))).toSorted(
        (a, b) => a.id - b.id,
      ),
    };
    const ranks = rankPlays(
      artistPlayTotals(runTestSync(store.creditedPlayTotals(statsWindow("all", fixture.now)))),
      20,
    );
    const artistRows = new Map(expected.artists.map((artist) => [artist.id, artist]));
    const top = ranks.flatMap((rank) => {
      const artist = artistRows.get(rank.id);
      return artist === undefined
        ? []
        : [{ id: artist.id, name: artist.name, countedPlays: rank.countedPlays }];
    });
    let turns = 0;
    const traced = traceQueries(fixture.db, () =>
      runTestSync(
        readMixInputs(
          store,
          Effect.sync(() => {
            turns++;
          }),
          fixture.now,
        ),
      ),
    );
    assert.deepEqual(traced.result.songs, expected.songs);
    assert.deepEqual(traced.result.artists, expected.artists);
    assert.deepEqual(traced.result.plays, expected.plays);
    assert.deepEqual(traced.result.topArtists, top);
    const known = mixKnownSongs({
      library: expected.songs,
      playedRecordingKeys: runTestSync(store.playedRecordingKeys),
      playlisted: runTestSync(store.playlistedSongs),
    });
    assert.deepEqual(traced.result.known.nonD, known.nonD);
    for (const song of expected.songs) {
      const online = {
        videoId: `v${song.id}`,
        artworkUrl: null,
        explicit: false,
        title: song.title,
        artists: [song.artist],
        durationMs: song.durationMs,
        album: song.album,
      };
      assert.equal(traced.result.known.known(online), known.known(online));
      assert.deepEqual(traced.result.known.inLibrary(online), known.inLibrary(online));
    }
    // Each source whole, one read off the JS thread (#1351); its JS steps still take turns.
    assert.ok(turns > 10);
    assert.ok(traced.queries.length <= 16, `${traced.queries.length} statements`);
    assert.ok(traced.queries.every((q) => !/OFFSET/.test(q.sql)));
  } finally {
    fixture.close();
  }
});

test("taste paging preserves ti history order, end reasons, favorites/downloads and primary genre inputs", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    fixture.db.run(sql`UPDATE play_events SET started_at = 100 WHERE id <= 300`);
    fixture.db.run(
      sql`UPDATE tracks SET genres = '["Rock","Metal"]' WHERE id = ${fixture.songIds[1]!}`,
    );
    const expected = runTestSync(store.tasteHistory);
    const traced = traceQueries(fixture.db, () => {
      const plays: import("@wave/core").TasteHistory["plays"][number][] = [];
      let cursor: readonly [number, number] = [-Number.MAX_VALUE, 0];
      for (;;) {
        const page = runTestSync(store.tastePlaysPage(cursor));
        plays.push(...page.rows);
        if (page.next === null) break;
        cursor = page.next;
      }
      const favorites = collect(store.tasteFavoritesPage),
        downloads = collect(store.tasteDownloadsPage);
      return { plays, favorites, downloads };
    });
    // Dislikes are read whole (the owner's own marks, few): none in this fixture.
    assert.deepEqual({ ...traced.result, dislikes: [] }, expected);
    assert.ok(traced.queries.every((query) => query.rows <= 128 && !/OFFSET/.test(query.sql)));
    assert.ok(
      traced.queries.some((query) =>
        query.plan.some((step) => /started_at=\? AND rowid>\?/.test(step)),
      ),
    );
    const page = runTestSync(store.mixSongsPage(0, { genres: false }));
    const original = new Map(runTestSync(store.listSongs).map((song) => [song.id, song]));
    for (const song of page) assert.deepEqual(song, original.get(song.id));
  } finally {
    fixture.close();
  }
});

const counted = (trackId: string, startedAt: number, isCounted = true): PlayEvent => ({
  trackId,
  context: null,
  startedAt,
  listenedMs: 180_000,
  durationMs: 180_000,
  endReason: "completed",
  counted: isCounted,
  source: "phone",
});
const online = (videoId: string, title: string, artists: string[], album: string): YtAlbumSong => ({
  videoId,
  title,
  artists,
  album,
  albumId: null,
  durationMs: 200_000,
  artworkUrl: null,
  explicit: false,
});

test("streamed plays seed the mixes as Stats ranks them and make their songs known", async () => {
  const db = await openTestDatabase();
  const library = addTrack(db, { title: "Local", artist: "Polaris", album: "The Death of Me" });
  const downloaded = addTrack(db, { title: "Granite", artist: "Sleep Token", album: "Sundowning" });
  db.run(sql`UPDATE tracks SET video_id = 'v-granite' WHERE id = ${downloaded}`);
  relinkCredits(db, creditSplits());
  // As the scans that saved them linked them to their songs.
  linkFileSongs(db, [library, downloaded]);
  const store = await loadLibraryStore(root, db);
  const granite = online("v-granite", "Granite", ["Sleep Token"], "Sundowning");
  const circle = online("v-circle", "Circle With Me", ["Spiritbox"], "Eternal Blue");
  const duet = online("v-duet", "Duet", ["Spiritbox & Polaris"], "Split");
  recordPlay(db, counted(String(library), 1_000), false, undefined);
  for (const at of [2_000, 3_000]) recordPlay(db, counted("yt:v-granite", at), false, granite);
  for (const at of [4_000, 5_000, 6_000]) recordPlay(db, counted("yt:v-circle", at), false, circle);
  recordPlay(db, counted("yt:v-circle", 7_000, false), false, circle);
  recordPlay(db, counted("yt:v-duet", 8_000), false, duet);
  const now = 10_000;

  const inputs = runTestSync(readMixInputs(store, Effect.void, now));

  const stats = playedEntityTotals(db, { from: null, to: now }).artists.slice(0, 20);
  assert.deepEqual(
    inputs.topArtists,
    stats.map(({ item, countedPlays }) => ({ id: item.id, name: item.name, countedPlays })),
  );
  assert.deepEqual(
    inputs.topArtists.map(({ name, countedPlays }) => [name, countedPlays]),
    [
      ["Spiritbox", 4],
      ["Polaris", 2],
      ["Sleep Token", 2],
    ],
  );
  assert.deepEqual(
    inputs.plays.map(({ id, countedPlays }) => [id, countedPlays]),
    [
      [library, 1],
      [downloaded, 2],
    ],
  );
  // A cold build reads the same song plays from the song's totals, its streams' included.
  assert.deepEqual(runTestSync(store.countedPlays([downloaded])), new Map([[downloaded, 2]]));
  assert.equal(inputs.known.known(circle), true);
  // Another video of a streamed recording, which the Library finder can't match by length.
  assert.equal(
    inputs.known.known({ ...circle, videoId: "v-circle-live", durationMs: 400_000 }),
    true,
  );
  assert.equal(inputs.known.known(online("v-new", "Holy", ["Spiritbox"], "Eternal Blue")), false);
  assert.deepEqual(
    inputs.known.nonD.map(({ song, plays }) => [song.videoId, plays]),
    [
      ["v-circle", 4],
      ["v-duet", 1],
    ],
  );
});
