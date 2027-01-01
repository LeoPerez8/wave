import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";
import { sql } from "drizzle-orm";
import { readConnections, type ReadConnection } from "@wave/client/db/offThreadReads";
import { selectPlaylist } from "@wave/client/db/playlists";
import { playlists } from "@wave/client/db/schema";
import {
  addTrack,
  asyncReadClient,
  closeTestDatabase,
  openTestDatabase,
} from "@wave/client/testing";
import { createLibraryQueries, writePlaylistYtSong } from "@wave/core";
import { loadWorktreeModule } from "../../../bench/fastAgain/store.ts";

const root = fileURLToPath(new URL("../../../../../", import.meta.url));

const fixture = async (t: TestContext, size: number, mixed: boolean) => {
  const { playlistStore } = await loadWorktreeModule<typeof import("../playlistStore.ts")>(
    root,
    "apps/mobile/src/library/playlistStore.ts",
  );
  const { libraryStoreAccess } = await loadWorktreeModule<
    typeof import("../libraryStoreAccess.ts")
  >(root, "apps/mobile/src/library/libraryStoreAccess.ts");
  const db = await openTestDatabase();
  t.after(() => closeTestDatabase(db));
  const track = addTrack(db, { title: "Local", durationMs: 15, artworkHash: "cover" });
  const { id } = db
    .insert(playlists)
    .values({
      name: "Mix",
      createdAt: 0,
      updatedAt: 0,
      changedAt: 0,
    })
    .returning()
    .get();
  const song = writePlaylistYtSong({
    title: "Saved",
    artists: ["Band"],
    album: null,
    artworkUrl: null,
    videoId: "saved",
    albumId: null,
    explicit: true,
    durationMs: 30,
  });
  db.run(sql`WITH RECURSIVE entries(n) AS (
    SELECT 1 UNION ALL SELECT n+1 FROM entries WHERE n < ${size}
  ) INSERT INTO playlist_items(phone_id,sync_id,playlist_id,order_key,added_at,changed_at,track_id,yt_song)
    SELECT 'phone', n, ${id}, printf('%06d',n), n, n,
      CASE WHEN n % 2 OR ${Number(!mixed)} THEN ${track} END,
      CASE WHEN n % 2 = 0 AND ${Number(mixed)} THEN ${song} END FROM entries`);

  // sql.js ignores transaction control. Count commands requested by the actual mobile pool.
  const client = asyncReadClient(db);
  const commands: string[] = [];
  const queries: number[] = [];
  let acquisitions = 0;
  const pool = readConnections(
    async () => ({
      execAsync(command) {
        commands.push(command);
        if (command === "BEGIN") queries.push(0);
        return client.execAsync(command);
      },
      async prepareAsync(statement) {
        const prepared = await client.prepareAsync(statement);
        return {
          ...prepared,
          executeAsync(params) {
            queries[queries.length - 1]!++;
            return prepared.executeAsync(params);
          },
          executeForRawResultAsync(params) {
            queries[queries.length - 1]!++;
            return prepared.executeForRawResultAsync(params);
          },
        };
      },
    }),
    1,
  );
  const hooks: { afterSnapshot?: () => Promise<void>; acquired?: () => void } = {};
  const reads: ReadConnection = {
    ...pool,
    async snapshot(run, waits) {
      acquisitions++;
      hooks.acquired?.();
      const value = await pool.snapshot(run, waits);
      await hooks.afterSnapshot?.();
      return value;
    },
  };
  const access = libraryStoreAccess(db as never, reads);
  const store = playlistStore(access);
  const open = (scope?: "files") => Effect.runPromise(store.getPlaylist(id, scope));
  const work = () => {
    const result = { acquisitions, commands: commands.splice(0), queries: queries.splice(0) };
    acquisitions = 0;
    return result;
  };
  return { db, id, open, work, pool, store, hooks, song, access };
};

for (const size of [30, 10_000]) {
  for (const mixed of [false, true]) {
    test(`opening ${size} ${mixed ? "mixed" : "local"} entries only acquires readers for SQL`, async (t) => {
      const { db, id, open, work } = await fixture(t, size, mixed);
      const expected = selectPlaylist(db, id);
      assert.deepEqual(await open(), expected);
      const cold = work();
      assert.deepEqual(await open(), expected);
      const warm = work();
      db.run(sql`UPDATE tracks SET duration_ms = 22`);
      assert.deepEqual(await open(), selectPlaylist(db, id));
      const library = work();
      db.run(sql`UPDATE playlist_items SET deleted = 1 WHERE added_at = 1`);
      assert.deepEqual(await open(), selectPlaylist(db, id));
      const edited = work();
      assert.deepEqual(await open("files"), {
        ...selectPlaylist(db, id, "files"),
        incomplete: true,
      });
      const files = work();
      db.run(sql`UPDATE playlists SET deleted = 1`);
      assert.equal(await open(), null);
      const absent = work();
      for (const checked of [cold, library, edited]) {
        assert.deepEqual(checked, {
          acquisitions: 2,
          commands: ["BEGIN", "COMMIT", "BEGIN", "COMMIT"],
          queries: [4, 2],
        });
      }
      // Replay can fetch ahead a fourth statement learned on the previous cold open.
      for (const complete of [warm, files, absent]) {
        assert.equal(complete.acquisitions, 1);
        assert.deepEqual(complete.commands, ["BEGIN", "COMMIT"]);
      }
      assert.deepEqual(warm.queries, [4]);
      assert.deepEqual(files.queries, [5]);
      assert.deepEqual(absent.queries, [4]);
    });
  }
}

test("a kept playlist query serves the next screen without even the opening read", async (t) => {
  const { id, open, work } = await fixture(t, 30, true);
  const key = `playlist:${id}`;
  const reads = { playlists: [id], tracks: true } as const;
  const ready = Promise.withResolvers<void>();
  const registry = createLibraryQueries<Awaited<ReturnType<typeof open>>>({
    now: Date.now,
    schedule: () => () => {},
    read: (_, settle) => {
      void open().then((value) => {
        settle({ ok: true, value });
        ready.resolve();
      }, ready.reject);
    },
  });
  const release = registry.keep(key, reads);
  await ready.promise;
  const first = registry.current(key);
  assert.equal(first?.value?.items.length, 30);
  assert.equal(work().acquisitions, 2);
  const next = registry.keep(key, reads);
  assert.equal(registry.current(key), first);
  assert.deepEqual(work(), { acquisitions: 0, commands: [], queries: [] });
  next();
  release();
});

test("shared warm opens finish with the only reader occupied and keep the original rows", async (t) => {
  const { db, open, work, hooks, pool } = await fixture(t, 30, true);
  const expected = await open();
  work();
  const release = Promise.withResolvers<void>();
  const queued = Promise.withResolvers<void>();
  let busy: Promise<void> | undefined;
  hooks.afterSnapshot = async () => {
    const held = Promise.withResolvers<void>();
    busy = pool.snapshot(async () => {
      held.resolve();
      await release.promise;
    });
    await held.promise;
    hooks.acquired = queued.resolve;
    db.run(sql`UPDATE tracks SET duration_ms = 42`);
  };
  try {
    const openings = Promise.all([open(), open()]);
    assert.deepEqual(await Promise.race([openings, queued.promise]), [expected, expected]);
    assert.equal(work().acquisitions, 1);
  } finally {
    release.resolve();
    await busy;
  }
});

test("a stale cold opening resolves ambiguous dates without replacing newer totals", async (t) => {
  const { db, id, open, hooks, song } = await fixture(t, 30, true);
  const malformed = song.replace('"artists":["Band"]', '"artists":["Band"],"artists":[2]');
  db.run(sql`UPDATE playlist_items SET yt_song = ${malformed} WHERE added_at = 30`);
  const expected = selectPlaylist(db, id);
  const captured = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  hooks.afterSnapshot = () => {
    delete hooks.afterSnapshot;
    captured.resolve();
    return release.promise;
  };
  const first = open();
  await captured.promise;
  try {
    db.run(sql`UPDATE playlist_items SET deleted = 1 WHERE added_at >= 29`);
    db.run(sql`UPDATE tracks SET duration_ms = 70`);
    assert.deepEqual(await open(), selectPlaylist(db, id));
  } finally {
    release.resolve();
  }
  const stale = await first;
  assert.ok(stale?.omittedKeys?.length === 1);
  assert.deepEqual(stale, { ...expected, omittedKeys: ["30"] });
  assert.deepEqual(await open(), selectPlaylist(db, id));
});

test("a background finish waits for the menu, records its read and attributes failures", async (t) => {
  const { store, id, open, access } = await fixture(t, 30, true);
  const expected = await open();
  const { asBackgroundReads, waitBackgroundReadsWith } = await loadWorktreeModule<
    typeof import("../backgroundReads.ts")
  >(root, "apps/mobile/src/library/backgroundReads.ts");
  const { libraryReadTotals } = await loadWorktreeModule<
    typeof import("../../log/slowLibraryReads.ts")
  >(root, "apps/mobile/src/log/slowLibraryReads.ts");
  const read = asBackgroundReads(store.getPlaylist(id));
  const calls = libraryReadTotals().calls;
  const waiting = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  try {
    waitBackgroundReadsWith(() => {
      if (libraryReadTotals().calls === calls) return null;
      waiting.resolve();
      return release.promise;
    });
    const result = Effect.runPromise(read);
    assert.equal(await Promise.race([waiting.promise, result]), undefined);
    assert.equal(libraryReadTotals().calls, calls + 1);
    release.resolve();
    assert.deepEqual(await result, expected);
    assert.equal(libraryReadTotals().calls, calls + 2);
    // As for database replays, a failed wait falls back to the local calculation.
    waitBackgroundReadsWith(() =>
      libraryReadTotals().calls === calls + 3
        ? Promise.reject(new Error("menu wait failed"))
        : null,
    );
    assert.deepEqual(await Effect.runPromise(read), expected);
    assert.equal(libraryReadTotals().calls, calls + 4);

    const cause = new Error("invalid snapshot");
    const failed = access.finishSnapshot(
      "open the playlist",
      () => {
        throw cause;
      },
      () => 0,
    );
    const error = await Effect.runPromise(Effect.flip(failed));
    assert.equal(error._tag, "LibraryStoreError");
    assert.equal(error.operation, "open the playlist");
    assert.equal(error.cause, cause);
  } finally {
    release.resolve();
    waitBackgroundReadsWith(() => null);
  }
});
