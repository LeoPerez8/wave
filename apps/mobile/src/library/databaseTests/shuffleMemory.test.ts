/** #3458: Even Shuffle takes its songs from the Library's lists in memory and reads only the rest. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { createSearchCatalog, EMPTY_QUEUE, reduceQueue, type ShuffleSong } from "@wave/core";
import { shuffleSongs } from "@wave/client/db/shuffleSongs";
import {
  addTrack,
  closeTestDatabase,
  openTestDatabase,
  traceQueriesAsync,
  type TestDatabase,
} from "@wave/client/testing";

import { loadLibraryStore } from "../../../bench/fastAgain/store.ts";
import { evenShuffleSongs } from "../../playback/queueTracks.ts";
import { libraryRows, publishLibraryRows } from "../libraryRows.ts";

/** Writes the Library behind the store's back, as its other parts do. */
const exec = (db: TestDatabase, statement: string) => db.run(sql.raw(statement));

const root = fileURLToPath(new URL("../../../../../", import.meta.url));

type Store = Awaited<ReturnType<typeof loadLibraryStore>>;

/** Reads the songs and artists whole, as Search's index does, and shows them in memory. */
const readLists = async (store: Store) => {
  const [songs, artists] = await Promise.all([
    Effect.runPromise(store.listSongs),
    Effect.runPromise(store.listArtists),
  ]);
  publishLibraryRows({ songs, artists, albums: [], genres: [] });
};

/** Shows the songs in memory as patching some of them by id leaves them: a new list. */
const patchSongs = async (store: Store, ids: readonly number[]) => {
  const held = libraryRows()!;
  const fresh = await Effect.runPromise(store.songsWithIds(ids));
  const songs = held.songs.filter((song) => !ids.includes(song.id)).concat(fresh);
  publishLibraryRows({ ...held, songs });
};

const shuffled = async (store: Store, db: TestDatabase, trackIds: readonly string[]) => {
  const { result, queries } = await traceQueriesAsync(db, () =>
    Effect.runPromise(store.shuffleSongs(trackIds)),
  );
  return { songs: result, read: queries.filter((query) => /\btracks\b/.test(query.sql)) };
};

/** A deterministic random source (Park–Miller). */
const seeded = (seed: number): (() => number) => {
  let value = seed;
  return () => {
    value = (value * 16807) % 2147483647;
    return (value - 1) / 2147483646;
  };
};

const withLibrary = async (run: (db: TestDatabase, store: Store) => Promise<void>) => {
  const db = await openTestDatabase();
  try {
    await run(db, await loadLibraryStore(root, db));
  } finally {
    closeTestDatabase(db);
  }
};

const song = (title: string, artist: string, album: string, genre?: string) => ({
  title,
  artist,
  album,
  ...(genre === undefined ? {} : { genre }),
});

test("an Even Shuffle of songs in memory reads none of them", () =>
  withLibrary(async (db, store) => {
    const ids = [
      addTrack(db, song("Dive", "Sleep Token", "Eden", "Metal")),
      addTrack(db, song("Loose", "Unknown Artist", "Unknown Album")),
    ].map(String);
    await readLists(store);
    const { songs, read } = await shuffled(store, db, [...ids, "yt:v-1", ids[0]!]);
    assert.deepEqual(songs, shuffleSongs(db, ids));
    assert.equal(read.length, 0);
  }));

test("only the songs memory doesn't have, or has out of date, are read", () =>
  withLibrary(async (db, store) => {
    const ids = Array.from({ length: 30 }, (_, i) =>
      addTrack(db, song(`Song ${i}`, `Artist ${i % 6}`, `Album ${i % 9}`)),
    );
    await readLists(store);
    const added = addTrack(db, song("New", "Artist 1", "Album 1"));
    exec(db, `UPDATE tracks SET artist_id = 3 WHERE id = ${ids[0]}`);
    const { songs, read } = await shuffled(store, db, [...ids, added].map(String));
    assert.deepEqual(songs, shuffleSongs(db, [...ids, added].map(String)));
    assert.deepEqual(
      read.map((query) => query.rows),
      [2],
    );
  }));

test("lists patched since they were read still tell what changed", () =>
  withLibrary(async (db, store) => {
    const ids = Array.from({ length: 5 }, (_, i) => addTrack(db, song(`S${i}`, `A${i}`, "X")));
    await readLists(store);
    await patchSongs(store, [ids[0]!]);
    exec(db, "UPDATE artists SET name = 'RENAMED' WHERE name = 'A1'");
    const { songs, read } = await shuffled(store, db, ids.map(String));
    assert.equal(songs.get(String(ids[1]))?.artist, "RENAMED");
    assert.deepEqual(
      read.map((query) => query.rows),
      [1],
    );
  }));

test("another Library's lists, or lists read without a mark, aren't trusted", () =>
  withLibrary(async (other, otherStore) => {
    addTrack(other, song("Theirs", "Somebody", "Else"));
    await readLists(otherStore);
    await withLibrary(async (db, store) => {
      const ids = [String(addTrack(db, song("Ours", "Nobody", "Here")))];
      assert.equal((await shuffled(store, db, ids)).songs.get(ids[0]!)?.artist, "Nobody");
      const { songs, artists } = libraryRows()!;
      publishLibraryRows({ songs: [...songs], artists: [...artists], albums: [], genres: [] });
      assert.equal((await shuffled(store, db, ids)).songs.get(ids[0]!)?.artist, "Nobody");
    });
  }));

test("Search's index keeps the very list it was given", () => {
  const rows = [{ id: 1, name: "One" }];
  const catalog = createSearchCatalog<"songs", { kind: "song"; name: string }>(["songs"]);
  catalog.update(
    "songs",
    rows,
    (row) => ({ kind: "song", name: row.name }),
    (row) => row.id,
  );
  assert.equal(catalog.rows("songs"), rows);
  while (catalog.work(250));
  assert.equal(catalog.rows("songs"), rows);
});

test("memory and the database give the same order for the same seed, on random Libraries", async () => {
  const artists = ["Lana Del Rey", "Sleep Token", "Unknown Artist", "Ygor", "Duda"];
  const renamed = [...artists, "SLEEP TOKEN ", "lana del rey"];
  const albums = ["Eden", "eden", "Unknown Album", "Tape", "Ocean"];
  const genres = [undefined, "Metal", "metal", "Pop"];
  let fromMemory = 0;
  for (let seed = 1; seed <= 25; seed++) {
    const random = seeded(seed * 7919);
    const pick = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!;
    await withLibrary(async (db, store) => {
      const add = (i: number) => {
        const id = addTrack(
          db,
          song(`T${i % 20}`, pick(artists), `${pick(albums)}${i}`, pick(genres)),
        );
        // A collaboration: the credit shown isn't the primary artist's name.
        if (random() < 0.3)
          exec(db, `UPDATE tracks SET artist_credit = 'Ygor, Duda & friends' WHERE id = ${id}`);
        if (random() < 0.5)
          exec(
            db,
            `UPDATE tracks SET album_id = (SELECT min(album_id) FROM tracks
            WHERE id > ${id - 1 - Math.floor(random() * 5)}) WHERE id = ${id}`,
          );
        return id;
      };
      const ids = Array.from({ length: 40 }, (_, i) => add(i));
      await readLists(store);
      for (let round = 0; round < 6; round++) {
        for (let edit = Math.floor(random() * 4); edit > 0; edit--) {
          const id = pick(ids);
          const some = (table: string) =>
            `(SELECT id FROM ${table} ORDER BY id LIMIT 1 OFFSET ${Math.floor(random() * 4)})`;
          const run = pick([
            () =>
              exec(
                db,
                `UPDATE tracks SET artist_id = coalesce(${some("artists")}, artist_id) WHERE id = ${id}`,
              ),
            () =>
              exec(
                db,
                `UPDATE tracks SET album_id = coalesce(${some("albums")}, album_id) WHERE id = ${id}`,
              ),
            () => exec(db, `UPDATE tracks SET genre_id = NULL WHERE id = ${id}`),
            () => exec(db, `UPDATE tracks SET path = NULL WHERE id = ${id}`),
            () =>
              exec(
                db,
                `UPDATE artists SET name = '${pick(renamed)}', key = 'renamed ' || id WHERE id = ${some("artists")}`,
              ),
            () =>
              exec(db, `UPDATE albums SET title = '${pick(albums)}' WHERE id = ${some("albums")}`),
            () =>
              exec(
                db,
                `UPDATE genres SET name = upper(name), key = 'renamed ' || id WHERE id = ${some("genres")}`,
              ),
            () => {
              exec(db, `DELETE FROM track_artists WHERE track_id = ${id}`);
              exec(db, `DELETE FROM tracks WHERE id = ${id}`);
            },
            () => ids.push(add(100 + ids.length)),
          ]);
          run();
          if (random() < 0.3) await patchSongs(store, [id, pick(ids)]);
        }
        if (random() < 0.2) await readLists(store);
        const queue = Array.from({ length: 30 }, () =>
          random() < 0.1 ? `yt:v${Math.floor(random() * 5)}` : String(pick(ids)),
        );
        const { songs, read } = await shuffled(store, db, queue);
        const reference = shuffleSongs(db, queue);
        assert.deepEqual(songs, reference, `seed ${seed}, round ${round}`);
        if (read.length === 0) fromMemory++;
        const order = (library: ReadonlyMap<string, ShuffleSong>) => {
          const started = reduceQueue(EMPTY_QUEUE, {
            type: "play",
            trackIds: queue,
            startIndex: 0,
            context: { kind: "songs", id: null },
          }).state;
          return reduceQueue(started, { type: "setShuffle", on: true }, seeded(seed + round), {
            kind: "even",
            songs: evenShuffleSongs(queue, library, new Map()),
          }).state;
        };
        assert.deepEqual(order(songs), order(reference), `seed ${seed}, round ${round}`);
      }
    });
  }
  assert.ok(fromMemory > 20, `${fromMemory} shuffles read nothing`);
});
