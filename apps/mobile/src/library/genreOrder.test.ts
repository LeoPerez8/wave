import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  SONG_SORTS,
  selectAll,
  selectedInOrder,
  skipMissingSongs,
  songSpineEntries,
  sortSongs,
} from "@wave/core";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { runTestPromise, runTestSync } from "../lib/steppedTesting.ts";

import { loadLibraryStore } from "../../bench/fastAgain/store.ts";
import { createFastAgainFixture } from "@wave/client/testing/fastAgainFixture";
import { selectGenreFindTexts, selectGenreOrderSlice } from "@wave/client/db/genrePages";
import { traceQueries } from "@wave/client/testing";
import {
  createGenreOrderActions,
  createGenreOrderLoad,
  readGenreFindTexts,
  readGenreOrder,
  type GenreSongOrder,
} from "./genreOrder.ts";

const root = fileURLToPath(new URL("../../../../", import.meta.url));

test("a genre's whole order arrives a slice a turn, with every song for Play, Shuffle, Select All and the spine", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const { db, genreId } = fixture;
    const store = await loadLibraryStore(root, db);
    const full = runTestSync(store.getGenre(genreId))!.songs;
    // Slices of 40 rather than the store's 500, so 334 songs take several.
    const slices = {
      genreOrderSlice: (
        id: number,
        sort: Parameters<typeof selectGenreOrderSlice>[2],
        cursor: Parameters<typeof selectGenreOrderSlice>[3],
      ) => Effect.sync(() => selectGenreOrderSlice(db, id, sort, cursor, 40)),
    };
    for (const sort of SONG_SORTS) {
      const opening = runTestSync(store.openGenre(genreId, sort))!;
      let turns = 0;
      const read = traceQueries(db, () =>
        runTestSync(
          readGenreOrder(
            slices,
            genreId,
            sort,
            opening.order,
            Effect.sync(() => void turns++),
          ),
        ),
      );
      const order = read.result;
      const expected = sortSongs(full, sort);
      const label = JSON.stringify(sort);
      assert.deepEqual(
        order.ids,
        expected.map((song) => song.id),
        label,
      );
      assert.deepEqual(order.spine, songSpineEntries(expected, sort), label);
      assert.equal(turns, Math.ceil((334 - 50) / 40), label);
      assert.ok(read.queries.every((query) => query.rows <= 40));

      // Play and Shuffle skip the missing songs of the whole genre, not of a page.
      const missing = new Set(order.missing);
      assert.deepEqual(
        skipMissingSongs(order.ids, undefined, (id) => !missing.has(id))!.songs,
        expected.filter((song) => song.path !== null).map((song) => song.id),
      );
      // A row past the first page plays the whole genre from its own place.
      const tapped = order.ids.findIndex((id, index) => index >= 300 && !missing.has(id));
      const play = skipMissingSongs(order.ids, tapped, (id) => !missing.has(id))!;
      assert.equal(play.songs[play.startIndex!], order.ids[tapped]);
      assert.equal(play.songs.length, 334 - missing.size);
      // Select All checks every song; the actions read every one of them.
      const selected = selectedInOrder(selectAll(order.ids, String), order.ids, String);
      assert.deepEqual(
        selected,
        expected.map((song) => song.id),
      );
      assert.equal(runTestSync(store.songsWithIds(selected)).length, 334);
    }
  } finally {
    fixture.close();
  }
});

test("a change to the genre mid-read starts its order again, never mixing two orders", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const { db, genreId } = fixture;
    const store = await loadLibraryStore(root, db);
    const sort = SONG_SORTS[0]!;
    const opening = runTestSync(store.openGenre(genreId, sort))!;
    const moved = opening.songs[0]!.id;
    let turns = 0;
    const order = runTestSync(
      readGenreOrder(
        store,
        genreId,
        sort,
        opening.order,
        Effect.sync(() => {
          // A scan retitles the first song after the opening was read.
          if (turns++ === 0) db.run(sql`UPDATE tracks SET title_sort = 'zzz' WHERE id = ${moved}`);
        }),
      ),
    );
    const expected = sortSongs(runTestSync(store.getGenre(genreId))!.songs, sort);
    assert.deepEqual(
      order.ids,
      expected.map((song) => song.id),
    );
    assert.equal(order.ids.at(-1), moved);
    assert.equal(new Set(order.ids).size, 334);
  } finally {
    fixture.close();
  }
});

test("the whole order waits for the screen to settle, unless an action needs it first", async () => {
  const whole: GenreSongOrder = { ids: [1, 2], missing: [], probable: [], spine: [] };
  let reads = 0;
  let settle!: () => void;
  const settled = Effect.callback<void>((resume) => {
    settle = () => resume(Effect.void);
  });
  const make = () =>
    createGenreOrderLoad({
      read: Effect.sync(() => {
        reads++;
        return whole;
      }),
      settled,
      run: (effect, signal) => runTestPromise(effect, { signal }),
    });

  // In the background: nothing until the screen settles.
  const background = make();
  let arrived = 0;
  background.subscribe(() => arrived++);
  background.inBackground();
  background.inBackground();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(reads, 0);
  assert.equal(background.current(), null);
  settle();
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(reads, 1);
  assert.equal(arrived, 1);
  assert.equal(background.current(), whole);
  assert.equal(await background.whole(), whole);
  assert.equal(reads, 1);

  // Play pressed first: read at once, once, without waiting for the screen.
  reads = 0;
  const pressed = make();
  pressed.inBackground();
  const [a, b] = await Promise.all([pressed.whole(), pressed.whole()]);
  assert.equal(a, whole);
  assert.equal(b, whole);
  assert.equal(reads, 1);

  // Left before it arrived: what waited gets nothing, and nothing more is read.
  const never = createGenreOrderLoad({
    read: Effect.never,
    settled: Effect.void,
    run: (effect, signal) => runTestPromise(effect, { signal }),
  });
  const waiting = never.whole();
  never.dispose();
  assert.equal(await waiting, null);
  assert.equal(await never.whole(), null);
});

test("leaving a genre invalidates even an already cached order", async () => {
  const load = createGenreOrderLoad({
    read: Effect.succeed({ ids: [1], missing: [], probable: [], spine: [] }),
    settled: Effect.void,
    run: (effect, signal) => runTestPromise(effect, { signal }),
  });
  assert.deepEqual((await load.whole())?.ids, [1]);
  load.dispose();
  assert.equal(load.current(), null);
  assert.equal(await load.whole(), null);
});

test("Select All reads complete action rows a page a turn, skipping deleted songs", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const store = await loadLibraryStore(root, fixture.db);
    const detail = runTestSync(store.getGenre(fixture.genreId))!;
    const ids = detail.songs.map((song) => song.id);
    let turns = 0;
    const { readGenreSongs } = await import("./genreOrder.ts");
    const read = traceQueries(fixture.db, () =>
      runTestSync(
        readGenreSongs(
          store,
          ids,
          Effect.sync(() => void turns++),
        ),
      ),
    );
    assert.deepEqual(read.result, detail.songs);
    assert.equal(turns, Math.ceil(ids.length / 50));
    assert.ok(read.queries.every((query) => query.rows <= 50));
    assert.deepEqual(runTestSync(readGenreSongs(store, [-1], Effect.void)), []);
  } finally {
    fixture.close();
  }
});

test("a late order from a closed genre never publishes, even if its runner ignores abort", async () => {
  const oldOrder: GenreSongOrder = { ids: [99], missing: [], probable: [], spine: [] };
  let resolve!: (order: GenreSongOrder) => void;
  const load = createGenreOrderLoad({
    read: Effect.succeed(oldOrder),
    settled: Effect.void,
    run: () =>
      new Promise<GenreSongOrder>((answer) => {
        resolve = answer;
      }),
  });
  let published = 0;
  load.subscribe(() => published++);
  const action = load.whole();
  load.dispose();
  resolve(oldOrder);
  assert.equal(await action, null);
  assert.equal(load.current(), null);
  assert.equal(published, 0);
});

const run = <A, E>(effect: Effect.Effect<A, E>, signal: AbortSignal) =>
  runTestPromise(effect, { signal });

/** A large genre's order takes a few turns to read: here it arrives when the test says. */
const heldLoad = () => {
  let arrive!: (order: GenreSongOrder) => void;
  const read = new Promise<GenreSongOrder>((resolve) => (arrive = resolve));
  const load = createGenreOrderLoad({
    read: Effect.promise(() => read),
    settled: Effect.void,
    run,
  });
  return { load, arrive };
};

test("Play, Shuffle or a tap pressed before the whole order arrives plays the genre's order after a change", async () => {
  const oldOrder: GenreSongOrder = { ids: [3, 2, 1], missing: [], probable: [], spine: [] };
  const newOrder: GenreSongOrder = { ids: [1, 2, 3], missing: [], probable: [], spine: [] };
  // The new load shows in the commit that lets the old one go, or after the opening
  // is read again (a sort change shows no load in between).
  for (const between of ["same commit", "opening read again"] as const) {
    const actions = createGenreOrderActions();
    const revision1 = heldLoad();
    actions.show(revision1.load);
    revision1.load.inBackground();
    const pressed = actions.whole();
    await new Promise((resolve) => setTimeout(resolve, 5));
    // A scan batch writes a song of the genre: useWholeOrder lets revision 1's load go. Its
    // read still lands afterwards, and the press must not take it (#1744: a 20 ms timer here
    // let it land first on a slow runner).
    revision1.load.dispose();
    revision1.arrive(oldOrder);
    const revision2 = heldLoad();
    if (between === "opening read again") {
      actions.show(null);
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    actions.show(revision2.load);
    revision2.load.inBackground();
    revision2.arrive(newOrder);
    assert.deepEqual((await pressed)?.ids, newOrder.ids, between);
  }
});

test("a press on a let-go order ends when the screen closes, and a failed read isn't retried later", async () => {
  const actions = createGenreOrderActions();
  const first = createGenreOrderLoad({ read: Effect.never, settled: Effect.void, run });
  actions.show(first);
  const pressed = actions.whole();
  first.dispose();
  await new Promise((resolve) => setTimeout(resolve, 0));
  actions.open(false);
  assert.equal(await pressed, null);

  const failing = createGenreOrderActions();
  failing.show(
    createGenreOrderLoad({
      read: Effect.fail(new Error("disk") as never),
      settled: Effect.void,
      run,
    }),
  );
  let answered: GenreSongOrder | null | undefined;
  void failing.whole().then((order) => (answered = order));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(answered, null, "the press ends with the failed read");
  failing.show(
    createGenreOrderLoad({
      read: Effect.succeed({ ids: [1], missing: [], probable: [], spine: [] }),
      settled: Effect.void,
      run,
    }),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(answered, null, "a later order doesn't start a press made long ago");
});

test("what finds a genre's songs is read a slice a turn, by a seek, for every song and no other genre's", async () => {
  const fixture = await createFastAgainFixture();
  try {
    const { db, genreId } = fixture;
    const store = await loadLibraryStore(root, db);
    const detail = runTestSync(store.getGenre(genreId))!;
    let turns = 0;
    const read = traceQueries(db, () =>
      runTestSync(
        readGenreFindTexts(
          // Slices of 40 rather than the store's 500, so 334 songs take several.
          {
            genreFindTexts: (id: number, after: number | null) =>
              Effect.sync(() => selectGenreFindTexts(db, id, after, 40)),
          },
          genreId,
          Effect.sync(() => void turns++),
        ),
      ),
    );
    assert.equal(turns, Math.ceil(334 / 40) - 1);
    assert.ok(read.queries.every((query) => query.rows <= 40));
    for (const [index, { plan }] of read.queries.entries()) {
      // Each slice after the first seeks past the last song read.
      const seek = `INDEX genre_order_song (genre_id=?${index === 0 ? "" : " AND id>?"})`;
      assert.ok(plan[0]?.includes(seek), plan.join(" | "));
      assert.ok(
        plan.every((step) => !step.includes("TEMP B-TREE")),
        plan.join(" | "),
      );
    }
    assert.deepEqual(
      [...read.result].sort(([a], [b]) => a - b),
      detail.songs
        .map(({ id, title, artist, album }) => [id, { title, artist, album }] as const)
        .sort(([a], [b]) => a - b),
    );
    // The store's own slices give the same.
    assert.deepEqual(runTestSync(readGenreFindTexts(store, genreId, Effect.void)), read.result);
    assert.equal(runTestSync(readGenreFindTexts(store, -1, Effect.void)).size, 0);
  } finally {
    fixture.close();
  }
});
