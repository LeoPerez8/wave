/** #596 characterizes current public work seams; follow-up tickets replace these counts. */
import assert from "node:assert/strict";
import { test } from "node:test";
import * as Effect from "effect/Effect";
import { runTestSync } from "../../lib/steppedTesting.ts";
import { capGentleSteps } from "../../lib/stepped.ts";

import { createPlaylistReplay } from "../../../bench/fastAgain/playlistReplay.ts";
import { fileURLToPath } from "node:url";
import { loadLibraryStore, loadWorktreeModule } from "../../../bench/fastAgain/store.ts";
import { createFastAgainFixture } from "@wave/client/testing/fastAgainFixture";
import { traceQueries } from "@wave/client/testing";

// These tests count turns; on a fast clock time alone wouldn't end a slice (#1579).
capGentleSteps(512);

const CURRENT_ROOT = fileURLToPath(new URL("../../../../../", import.meta.url));

test("shared Recap availability reads bounded pages once and no SQL on unchanged Home/Now Playing returns", async () => {
  const { createRecapReplay } = await import("../../../bench/fastAgain/recapReplay.ts");
  const fixture = await createFastAgainFixture();
  const replay = await createRecapReplay(CURRENT_ROOT, fixture);
  assert.ok(replay);
  try {
    replay.reset(true);
    const home = replay.attach(false);
    const peer = replay.attach(false);
    await replay.drain();
    assert.equal(replay.work.statements, 0);
    home.setActive(true);
    peer.setActive(true);
    await replay.drain();
    assert.ok(replay.get()!.length > 0);
    assert.equal(replay.work.reads, 1);
    assert.equal(replay.work.statements, Math.ceil(fixture.playEvents / 512));
    assert.ok(
      replay.work.rowsRead < 7300,
      "only quarter sums and bounded page cursors cross the SQL boundary",
    );
    assert.ok(replay.work.maxRows <= 513);
    assert.equal(replay.work.notifications, 2);
    const first = replay.get();
    replay.reset(true);
    for (let i = 0; i < 3; i++) {
      home.setActive(false);
      peer.setActive(false);
      home.setActive(true);
      peer.setActive(true);
      await replay.drain();
    }
    assert.equal(replay.get(), first);
    assert.deepEqual(replay.work, {
      reads: 0,
      rowsRead: 0,
      statements: 0,
      notifications: 0,
      maxRows: 0,
    });
    home.setActive(false);
    peer.setActive(false);
    for (let i = 0; i < 3; i++)
      runTestSync(
        replay.store.saveImportedPlays([
          { trackId: fixture.songIds[0]!, startedAt: fixture.now - i },
        ]),
      );
    await replay.drain();
    assert.equal(replay.work.reads, 0);
    home.setActive(true);
    peer.setActive(true);
    await replay.drain();
    assert.equal(replay.work.reads, 1);
    assert.equal(replay.work.notifications, 0, "unchanged periods keep their snapshot");
  } finally {
    replay.close();
    fixture.close();
  }
});

test("one/two retained hidden playlists do no recommendation work and catch up once after settlement", async () => {
  const fixture = await createFastAgainFixture();
  const replay = await createPlaylistReplay(CURRENT_ROOT, fixture);
  assert.ok(replay);
  try {
    for (const mounted of [1, 2]) {
      replay.begin();
      await replay.mount({ settled: false });
      await replay.end();
      assert.deepEqual(replay.work, {
        reads: 0,
        ranks: 0,
        rowsRead: 0,
        statements: 0,
        notifications: 0,
      });
      for (let i = 0; i < mounted; i++) replay.show(i, false);
      replay.begin();
      for (let i = 0; i < 12; i++) {
        replay.publish("tracks");
        replay.publish("favorites");
      }
      await replay.end();
      assert.deepEqual(replay.work, {
        reads: 0,
        ranks: 0,
        rowsRead: 0,
        statements: 0,
        notifications: 0,
      });
    }
    replay.begin();
    replay.show(0, true);
    await replay.end();
    assert.equal(replay.work.reads, 0, "still unsettled on return");
    replay.begin();
    replay.settle();
    await replay.end();
    assert.deepEqual([replay.work.reads, replay.work.ranks, replay.work.notifications], [1, 1, 3]);
    assert.equal(replay.sessions[0]!.get().slots.filter((x) => x !== null).length, 5);
    // One snapshot version: the Library as Home's mixes index it, the catalog and the stars.
    const versionRows = replay.work.rowsRead;
    // Each source is one read off the JS thread (#1351): a bounded number of tasks read rows.
    assert.ok(replay.taskRows.filter((rows) => rows > 0).length <= 24);
    replay.begin();
    replay.show(1, true);
    await replay.end();
    assert.deepEqual([replay.work.reads, replay.work.ranks, replay.work.notifications], [1, 1, 3]);
    assert.equal(
      replay.work.rowsRead,
      52,
      "second visit shares the source, reading only its membership and existence checks",
    );
    const offered = replay.identities();
    assert.deepEqual(offered[0], offered[1]);
    replay.begin();
    for (let i = 0; i < 12; i++) replay.publish("tracks");
    await replay.end();
    // Both renew behind their offers, which stay: nothing to notify.
    assert.deepEqual([replay.work.reads, replay.work.ranks, replay.work.notifications], [2, 2, 0]);
    assert.ok(replay.work.rowsRead < versionRows * 1.5, "one shared source version, not two");
    replay.begin();
    replay.publish("playlists", [fixture.playlistId + 1]);
    await replay.end();
    assert.deepEqual(replay.work, {
      reads: 0,
      ranks: 0,
      rowsRead: 0,
      statements: 0,
      notifications: 0,
    });
    replay.close();
    replay.begin();
    replay.publish("tracks");
    await replay.end();
    assert.deepEqual(replay.work, {
      reads: 0,
      ranks: 0,
      rowsRead: 0,
      statements: 0,
      notifications: 0,
    });
  } finally {
    replay.close();
    fixture.close();
  }
});

test("two requested artist rows seek only their indexed credits with complete metadata preserved", async () => {
  const { selectArtistsBefore600 } =
    await import("../../../bench/fastAgain/artistCountReference.ts");
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(CURRENT_ROOT, fixture.db);
    const ids = [fixture.targets.small.artistId, fixture.targets.large.artistId];
    const scoped = traceQueries(fixture.db, () => runTestSync(store.artistsByIds(ids)));
    assert.deepEqual(scoped.result, selectArtistsBefore600(fixture.db, { ids }));
    assert.deepEqual(
      scoped.result.map((row) => row.trackCount).toSorted((a, b) => a - b),
      [20, 300],
    );
    assert.equal(
      scoped.queries.reduce((sum, query) => sum + query.rows, 0),
      2,
    );
    assert.ok(
      scoped.queries[0]!.plan.some((step) =>
        /SEARCH track_artists.*track_artists_artist_idx/.test(step),
      ),
    );
    assert.ok(!scoped.queries[0]!.plan.some((step) => /SCAN track_artists/.test(step)));
  } finally {
    fixture.close();
  }
});

test("a genre opening replaces full hydration with a header and 50 indexed summaries", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(CURRENT_ROOT, fixture.db);
    const opening = traceQueries(fixture.db, () =>
      runTestSync(store.openGenre(fixture.genreId, { key: "title", descending: false })),
    );
    assert.equal(opening.result!.genre.trackCount, 334);
    assert.equal(opening.result!.songs.length, 50);
    assert.equal(
      opening.queries.reduce((sum, query) => sum + query.rows, 0),
      51,
    );
    assert.ok(
      opening.queries
        .flatMap((query) => query.plan)
        .some((step) => /SEARCH o USING (COVERING )?INDEX genre_order_title_asc/.test(step)),
    );
  } finally {
    fixture.close();
  }
});

test("the shared Artist graph reads each source once and yields through its CPU work", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(CURRENT_ROOT, fixture.db);
    const { readArtistGraph } = await loadWorktreeModule<
      typeof import("../../home/artistGraph.ts")
    >(CURRENT_ROOT, "apps/mobile/src/home/artistGraph.ts");
    let yields = 0;
    const traced = traceQueries(fixture.db, () =>
      runTestSync(
        readArtistGraph(
          store,
          Effect.sync(() => {
            yields++;
          }),
        ),
      ),
    );
    // The graph's maps are lazy (#1587), so compare what they hold, not their closures.
    type Graph = typeof traced.result;
    const flat = (graph: Graph) =>
      [...graph.names.keys()]
        .sort()
        .map((key) => [
          key,
          graph.names.get(key),
          [...(graph.edges.get(key) ?? [])].sort(([a], [b]) => (a < b ? -1 : 1)),
        ]);
    assert.deepEqual(flat(traced.result), flat(runTestSync(readArtistGraph(store))));
    assert.ok(yields > fixture.playEvents / 512, `only ${yields} yields`);
    // One read a source, whatever the Library's size (#1351); the build's steps still yield.
    assert.ok(traced.queries.every((query) => !/OFFSET/.test(query.sql)));
    // The history itself; #1587's one-row checks of whether it changed read it too.
    const history = traced.queries.filter((query) => query.sql.includes("FROM play_events pe"));
    assert.equal(history.length, 1);
    assert.equal(history[0]!.rows, fixture.playEvents);
  } finally {
    fixture.close();
  }
});

test("a real paged read overtaken by a playlist edit cannot republish the added offer", async () => {
  const { addToPlaylist } = await import("@wave/client/db/playlists");
  const fixture = await createFastAgainFixture();
  const replay = await createPlaylistReplay(CURRENT_ROOT, fixture);
  assert.ok(replay);
  try {
    const session = await replay.mount();
    const held = session.get().slots[0]!;
    const entered = Promise.withResolvers<void>(),
      release = Promise.withResolvers<void>();
    const read = replay.store.recommendationEntriesPage;
    let block = true;
    replay.store.recommendationEntriesPage = (id, after) =>
      Effect.gen(function* () {
        const rows = yield* read(id, after);
        if (block) {
          block = false;
          entered.resolve();
          yield* Effect.promise(() => release.promise);
        }
        return rows;
      });
    replay.publish("favorites", undefined, false);
    await entered.promise;
    addToPlaylist(
      fixture.db,
      fixture.playlistId,
      [{ source: "library", trackId: Number(held.track.id) }],
      fixture.now,
    );
    replay.publish("playlists", [fixture.playlistId], false);
    release.resolve();
    await replay.drain();
    assert.equal(
      session.get().slots.some((offer) => offer?.track.id === held.track.id),
      false,
    );
    assert.equal(session.get().loading, false);
    assert.equal(session.get().error, null);
    const offer = session.get().slots[0]!;
    assert.deepEqual(await Promise.all([session.dismiss(offer.key), session.dismiss(offer.key)]), [
      true,
      false,
    ]);
    assert.equal(
      session.get().slots.some((x) => x?.track.id === offer.track.id),
      false,
    );
    const feedback = runTestSync(
      replay.store.playlistRecommendationInput(fixture.playlistId),
    ).feedback;
    assert.equal(feedback.filter((signal) => signal.track.id === offer.track.id).length, 1);
  } finally {
    replay.close();
    fixture.close();
  }
});
