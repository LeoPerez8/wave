/**
 * The library database for store tests, run by plain Node (`pnpm test`): an
 * in-memory SQLite (sql.js) with every migration applied by the shared
 * migrator, exactly as the app applies them on the phone, and helpers that
 * seed fixture tracks.
 */
import { albumKey as coreAlbumKey, identityKey } from "@wave/core";
import { eq, getTableColumns, is, sql } from "drizzle-orm";
import { SQLiteTable, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { migrateDatabase } from "../database.ts";

import type { AsyncSqlite } from "./offThreadReads.ts";
import { configureConnection } from "./connection.ts";
import { creditSplits, relinkCreditsIfUnlinked } from "./credits.ts";
import { noteFunkGenres } from "./funkGenres.ts";
import migrations from "./migrations.ts";
import { setFavorites, type MostPlayedRow } from "./playHistory.ts";
import * as schema from "./schema.ts";
import { openSqlJsDatabase } from "./sqlJsDatabase.ts";
import { linkPlaylistItemSongs } from "./playlistItemSongs.ts";
import { linkSongs } from "./songs.ts";
import { keyRecordings } from "./sync.ts";

export type TestDatabase = Awaited<ReturnType<typeof openTestDatabase>>;

type SqlJsClient = Awaited<ReturnType<typeof openSqlJsDatabase>>["client"];
type SqlJsStatement = ReturnType<SqlJsClient["prepare"]>;

/** Each test database's sql.js client, for `traceQueries`. */
const clients = new WeakMap<object, SqlJsClient>();

/** Releases the WebAssembly database after a scale test or benchmark. */
export const closeTestDatabase = (db: TestDatabase): void => {
  const client = clients.get(db);
  if (client === undefined) throw new Error("not an open test database");
  client.close();
  clients.delete(db);
};

/** The migrations up to and including the one tagged `through`. */
const migrationsThrough = (through: string): typeof migrations => {
  const last = migrations.journal.entries.findIndex((entry) => entry.tag === through);
  if (last < 0) throw new Error(`no migration tagged ${through}`);
  return { ...migrations, journal: { entries: migrations.journal.entries.slice(0, last + 1) } };
};

/**
 * Columns a later migration adds to a table the store's writes name in full
 * (Drizzle's insert names every column of today's schema), as `table.column`.
 */
const LATER_COLUMNS = [
  "playlist_items.restored_at",
  "playlist_items.added_by",
  "playlist_items.library_entry",
  "artists.follow_key",
  "playlist_items.match_title",
  "play_events.song_id",
  "play_events.removed",
  "playlist_items.song_id",
  "tracks.video_type",
] as const;

/**
 * The song tables (migration `0086_songs`), lent empty to an older database as `credit_revision`
 * is: the store's writes link songs; the upgrade builds them from the history it finds.
 */
const LATER_TABLES = {
  songs: `(id integer PRIMARY KEY, credit_source text, title text, artist text,
    album text, album_artist text, album_key text, duration_ms integer, artwork_hash text,
    artwork_url text)`,
  // Migration `0122_library_cleanup`.
  library_cleanup: "(id integer PRIMARY KEY, revision integer, cleaned text)",
  song_aliases: "(alias text NOT NULL, song_id integer NOT NULL, PRIMARY KEY (alias, song_id))",
  song_artists: `(song_id integer NOT NULL, position integer NOT NULL, artist_key text NOT NULL,
    name text NOT NULL, PRIMARY KEY (song_id, position))`,
  song_files: "(track_id integer PRIMARY KEY, song_id integer NOT NULL)",
  play_removals: "(play_id text PRIMARY KEY, deleted integer)",
  // Migration `0078_genre_classifications`: a deleted track takes its genre copies along.
  genre_copies: "(copy text PRIMARY KEY, recording text NOT NULL)",
  // Migration `0108_track_genre_decisions`.
  track_genre_decisions: `(track_id integer PRIMARY KEY, recording text NOT NULL, rules text NOT NULL,
    own text, genre_key text, genre text, confirmed integer NOT NULL, origin text,
    replaces_tag integer NOT NULL, offer text, artist text)`,
  // Discard history made by today's writes before 0115 snapshots the actual upgrade state.
  playlist_timeline_actions: `(id text PRIMARY KEY, playlist_id integer, sequence integer,
    at integer, kind text, author_id text, complete integer, pushed integer)`,
  playlist_timeline_items: `(id integer PRIMARY KEY, action_id text, side text,
    position integer, entry_sync_id text, song_json text)`,
  playlist_timeline_cursors: "(playlist_sync_id text PRIMARY KEY, cursor text)",
  // Migration `0110_brazilian_funk_apart`.
  funk_genre_names:
    "(name text PRIMARY KEY, brazilian integer NOT NULL, ambiguous integer NOT NULL)",
} as const;

/** Lends an older database the tables and trigger today's store needs, as temporary ones. */
const lendLaterTables = (db: TestDatabase): void => {
  // Old fixtures use today's credit writer. Lend it an empty stamp until the
  // upgrade creates the real revision and its triggers over the seeded rows.
  if (db.all(sql`SELECT 1 FROM sqlite_master WHERE name='credit_revision'`).length === 0)
    db.run(sql`CREATE TEMP TABLE credit_revision(revision integer, verified integer)`);
  for (const [table, columns] of Object.entries(LATER_TABLES))
    if (db.all(sql`SELECT 1 FROM sqlite_master WHERE name = ${table}`).length === 0)
      db.run(sql.raw(`CREATE TEMP TABLE ${table} ${columns}`));
  // Before songs, a deleted file's plays kept its artists in a table of their own: the store
  // filled it as the file left, as this does for a fixture seeded through today's store.
  if (
    db.all(sql`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'deleted_track_artists'`)
      .length > 0
  )
    db.run(sql`CREATE TEMP TRIGGER lent_deleted_track_artists BEFORE DELETE ON main.tracks
      WHEN EXISTS (SELECT 1 FROM play_events WHERE track_id = old.id) BEGIN
        INSERT OR IGNORE INTO deleted_track_artists (track_id, artist_id, position)
          SELECT track_id, artist_id, position FROM track_artists WHERE track_id = old.id;
      END`);
  // Before songs, a deleted file's plays kept its album in `play_events.album_id`.
  if (
    db.all(sql`SELECT 1 FROM pragma_table_info('play_events') WHERE name = 'album_id'`).length > 0
  )
    db.run(sql`CREATE TEMP TRIGGER lent_play_album BEFORE DELETE ON main.tracks BEGIN
        UPDATE play_events SET album_id = old.album_id WHERE track_id = old.id;
      END`);
};

/** The databases lent `LATER_COLUMNS`, with those each was lent. */
const lent = new WeakMap<TestDatabase, readonly string[]>();

/**
 * Lends an older database the `LATER_COLUMNS` it lacks, empty, so a test can
 * seed it through the store; `migrateTestDatabase` takes them back before upgrading.
 */
const lendLaterColumns = (db: TestDatabase): void => {
  const added: string[] = [];
  for (const name of LATER_COLUMNS) {
    const [table, column] = name.split(".") as [string, string];
    const columns = db.all<{ name: string }>(
      sql.raw(`SELECT name FROM pragma_table_info('${table}')`),
    );
    if (columns.length === 0 || columns.some((held) => held.name === column)) continue;
    // Every read leaves out what isn't `NOT removed`, so that one is lent with its default.
    const empty = name === "play_events.removed" ? "integer NOT NULL DEFAULT 0" : "integer";
    db.run(sql.raw(`ALTER TABLE ${table} ADD COLUMN ${column} ${empty}`));
    added.push(name);
  }
  lendLaterTables(db);
  lent.set(db, added);
};

const takeBackLaterColumns = (db: TestDatabase): void => {
  for (const name of lent.get(db) ?? []) {
    const [table, column] = name.split(".") as [string, string];
    db.run(sql.raw(`ALTER TABLE ${table} DROP COLUMN ${column}`));
  }
  db.run(sql`DROP TABLE IF EXISTS temp.credit_revision`);
  db.run(sql`DROP TRIGGER IF EXISTS temp.lent_deleted_track_artists`);
  db.run(sql`DROP TRIGGER IF EXISTS temp.lent_play_album`);
  for (const table of Object.keys(LATER_TABLES))
    db.run(sql.raw(`DROP TABLE IF EXISTS temp.${table}`));
  lent.delete(db);
};

/**
 * Opens the database with every migration applied or, given a migration tag
 * (`through`), as the Wave that shipped it left it; `migrateTestDatabase`
 * then upgrades it as an app update does.
 */
export const openTestDatabase = async (options: { readonly through?: string } = {}) => {
  const { client, db } = await openSqlJsDatabase(await migratedImage(options.through));
  clients.set(db, client);
  asNewInstall(client);
  if (options.through !== undefined) lendLaterColumns(db);
  return db;
};

/**
 * Makes a copied database an install of its own, as sync tells installs apart: it draws a new
 * phone id (migrating drew the image's at random, once) and moves every row stamped with the old
 * one (a `phone_id` column) to it. Rows stamped by another install keep their id.
 */
const asNewInstall = (client: SqlJsClient): void => {
  // A schema older than the phone table has no install id (`openTestDatabase({ through })`).
  const hasPhone = client.exec(
    "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'phone'",
  );
  if (hasPhone.length === 0) return;
  const old = client.exec("SELECT phone_id FROM phone")[0]?.values[0]?.[0];
  if (typeof old !== "string") return;
  const fresh = client.exec("SELECT lower(hex(randomblob(16)))")[0]!.values[0]![0] as string;
  const stamped = client.exec(
    `SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c
     WHERE m.type = 'table' AND c.name = 'phone_id'`,
  );
  for (const [table] of stamped[0]?.values ?? []) {
    client.run(`UPDATE "${String(table)}" SET phone_id = ? WHERE phone_id = ?`, [fresh, old]);
  }
};

/**
 * Each schema's migrated image, keyed by `through` ("" for every migration): migrating
 * takes a few hundred milliseconds, opening a copy of its image a few, so a test process
 * migrates once per schema and every test database starts as a copy.
 */
const migratedImages = new Map<string, Promise<Uint8Array>>();

const migratedImage = (through: string | undefined): Promise<Uint8Array> => {
  const key = through ?? "";
  let image = migratedImages.get(key);
  if (image === undefined) {
    image = openSqlJsDatabase().then(({ client, db }) => {
      migrateDatabase(db, through === undefined ? migrations : migrationsThrough(through));
      const exported = client.export();
      client.close();
      return exported;
    });
    migratedImages.set(key, image);
  }
  return image;
};

/**
 * Freezes [db] as it stands and returns an opener of copies of it, each its own database, so a
 * file builds an expensive fixture once and every test starts from a copy, a new install
 * (`asNewInstall`). Exporting closes and
 * reopens [db]'s connection, so its settings are applied again; it stays usable.
 */
export const snapshotTestDatabase = (db: TestDatabase): (() => Promise<TestDatabase>) => {
  const client = clients.get(db);
  if (client === undefined) throw new Error("not a test database");
  const image = client.export();
  configureConnection((statements) => client.exec(statements));
  const lentColumns = lent.get(db);
  return async () => {
    const { client: copied, db: copy } = await openSqlJsDatabase(image);
    clients.set(copy, copied);
    asNewInstall(copied);
    if (lentColumns !== undefined) {
      lent.set(copy, lentColumns);
      // Temporary tables aren't in the image.
      lendLaterTables(copy);
    }
    return copy;
  };
};

/**
 * A new test database holding a copy of [image] (from `testDatabaseImage`), set up as a
 * connection is: for a fixture seeded once per process and copied for each test. The copy is a
 * new install (`asNewInstall`).
 */
export const openTestDatabaseImage = async (image: Uint8Array) => {
  const { client, db } = await openSqlJsDatabase(image);
  clients.set(db, client);
  asNewInstall(client);
  return db;
};

/** [db]'s whole SQLite image, for `openTestDatabaseImage`. Exporting closes and reopens [db]'s
 *  connection, so its settings are applied again; it stays usable. */
export const testDatabaseImage = (db: TestDatabase): Uint8Array => {
  const client = clients.get(db);
  if (client === undefined) throw new Error("not an open test database");
  const image = client.export();
  configureConnection((statements) => client.exec(statements));
  return image;
};

/** Closes and reopens the persisted SQLite image, dropping all connection-local state. */
export const reopenTestDatabase = async (db: TestDatabase): Promise<TestDatabase> => {
  const client = clients.get(db);
  if (client === undefined) throw new Error("not a test database");
  takeBackLaterColumns(db);
  const image = client.export();
  client.close();
  const { client: reopened, db: next } = await openSqlJsDatabase(image);
  clients.set(next, reopened);
  migrateDatabase(next, migrations);
  return next;
};

/**
 * Applies the migrations a database opened `through` an older one is missing,
 * then what the store does after migrating (`relinkCreditsIfUnlinked`,
 * `keyRecordings`, `linkSongs`, `linkPlaylistItemSongs`).
 */
export const migrateTestDatabase = async (db: TestDatabase): Promise<void> => {
  takeBackLaterColumns(db);
  migrateDatabase(db, migrations);
  relinkCreditsIfUnlinked(db, creditSplits());
  keyRecordings(db);
  linkSongs(db);
  linkPlaylistItemSongs(db);
};

/**
 * Runs [write] with the kept totals' settling held off: a play's write then leaves its song's
 * credits owed, as before the totals' seed ends, instead of crediting a few owed songs itself
 * (milliseconds a play on a fixture whose history was inserted raw, where every song owes).
 * For seeding a fixture whose test reads the history or the totals the triggers keep, not
 * the credits a write settles.
 */
export const withSettlingHeld = <A>(db: TestDatabase, write: () => A): A => {
  const state = db.get<{ seedUntil: number }>(
    sql`SELECT seed_until AS "seedUntil" FROM kept_totals_state WHERE id = 1`,
  );
  if (state == null) return write();
  // A write settles nothing while the totals' seed is unfinished (`settlePlayWrite`).
  db.run(sql`UPDATE kept_totals_state SET seed_until = seeded_through + 1 WHERE id = 1`);
  try {
    return write();
  } finally {
    db.run(sql`UPDATE kept_totals_state SET seed_until = ${state.seedUntil} WHERE id = 1`);
  }
};

/** A statement a read ran, with how SQLite planned it and the rows it returned. */
export interface TracedQuery {
  readonly sql: string;
  /** `EXPLAIN QUERY PLAN`'s steps, e.g. "SEARCH play_events USING INDEX play_events_track_idx (track_id=?)". */
  readonly plan: readonly string[];
  readonly rows: number;
}

/**
 * Runs [read] against [db] and records every statement it runs: its SQL,
 * SQLite's plan for it (with the values it was bound) and how many rows it
 * returned. Statements prepared but never run (Drizzle prepares some twice)
 * are left out.
 */
export const traceQueries = <A>(
  db: TestDatabase,
  read: () => A,
): { readonly result: A; readonly queries: readonly TracedQuery[] } => {
  const trace = startTrace(db);
  let result: A;
  try {
    result = read();
  } finally {
    trace.stop();
  }
  return { result, queries: trace.queries() };
};

/** `traceQueries` for a [read] that resolves later: every statement until it settles. */
export const traceQueriesAsync = async <A>(
  db: TestDatabase,
  read: () => Promise<A>,
): Promise<{ readonly result: A; readonly queries: readonly TracedQuery[] }> => {
  const trace = startTrace(db);
  let result: A;
  try {
    result = await read();
  } finally {
    trace.stop();
  }
  return { result, queries: trace.queries() };
};

/**
 * Counts what [db] runs until `stop`: the statements and the rows they stepped through, with
 * no plans, cheap enough to read between each step of a long run (a whole sync).
 */
export const countStatements = (db: TestDatabase) => {
  const client = clients.get(db);
  if (client === undefined) throw new Error("not a test database");
  const counted = { statements: 0, rows: 0 };
  const prepare = client.prepare;
  client.prepare = (text, params) => {
    const statement = prepare.call(client, text, params);
    let ran = false;
    const step = statement.step;
    statement.step = () => {
      if (!ran) counted.statements += 1;
      ran = true;
      const row = step.call(statement);
      if (row) counted.rows += 1;
      return row;
    };
    return statement;
  };
  return {
    stop: (): void => {
      client.prepare = prepare;
    },
    counted: (): { readonly statements: number; readonly rows: number } => ({ ...counted }),
  };
};

/** Records the statements [db] runs until `stop`; `queries` reads them with their plans. */
const startTrace = (db: TestDatabase) => {
  const client = clients.get(db);
  if (client === undefined) throw new Error("not a test database");
  type Params = Parameters<SqlJsClient["exec"]>[1];
  const traced: { sql: string; params: Params; rows: number; ran: boolean }[] = [];
  const prepare = client.prepare;
  client.prepare = (text, params) => {
    const statement = prepare.call(client, text, params);
    const query = { sql: text, params, rows: 0, ran: false };
    traced.push(query);
    const bind = statement.bind;
    statement.bind = (values) => {
      if (values !== undefined) query.params = values;
      return bind.call(statement, values);
    };
    const step = statement.step;
    statement.step = () => {
      query.ran = true;
      const row = step.call(statement);
      if (row) query.rows += 1;
      return row;
    };
    return statement;
  };
  return {
    stop: (): void => {
      client.prepare = prepare;
    },
    queries: (): TracedQuery[] =>
      traced.flatMap(({ sql: text, params, rows, ran }) => {
        if (!ran) return [];
        return [
          {
            sql: text,
            rows,
            plan: client
              .exec(`EXPLAIN QUERY PLAN ${text}`, params)
              .flatMap((table) => table.values.map((step) => String(step[3]))),
          },
        ];
      }),
  };
};

/** How [write]'s statements were grouped into transactions. */
export interface TracedTransactions<A> {
  readonly result: A;
  /** Top-level transactions begun (savepoints inside one aren't counted). */
  readonly transactions: number;
  /** Writes that ran outside any transaction, each its own commit. */
  readonly writesOutside: readonly string[];
}

/**
 * Runs [write] against [db] and records how its statements were grouped:
 * how many transactions it began and which writes committed on their own.
 */
export const traceTransactions = <A>(db: TestDatabase, write: () => A): TracedTransactions<A> => {
  const client = clients.get(db);
  if (client === undefined) throw new Error("not a test database");
  let transactions = 0;
  let open = false;
  const writesOutside: string[] = [];
  const prepare = client.prepare;
  client.prepare = (text, params) => {
    const statement = prepare.call(client, text, params);
    const step = statement.step;
    statement.step = () => {
      const verb = /^\s*(\w+)/.exec(text)?.[1]?.toLowerCase() ?? "";
      if (verb === "begin") {
        transactions += 1;
        open = true;
      } else if (verb === "commit" || verb === "end" || verb === "rollback") {
        if (!/^\s*rollback\s+to\b/i.test(text)) open = false;
      } else if (!open && /^(insert|update|delete|replace|with)$/.test(verb)) {
        writesOutside.push(text);
      }
      return step.call(statement);
    };
    return statement;
  };
  let result: A;
  try {
    result = write();
  } finally {
    client.prepare = prepare;
  }
  return { result, transactions, writesOutside };
};

/** Desktop bench only: statement prepare/bind/step/decode/free time, without
 * EXPLAIN in timed samples. The callback fires only for statements that ran.
 * Call the returned cleanup even when an asynchronous replay is interrupted.
 */
export const observeSqlTasks = (
  db: TestDatabase,
  completed: (sql: string, ms: number) => void,
): (() => void) => {
  const client = clients.get(db);
  if (client === undefined) throw new Error("not an open test database");
  const prepare = client.prepare;
  client.prepare = (text, params) => {
    const started = performance.now();
    const statement = prepare.call(client, text, params);
    let ran = false;
    const step = statement.step;
    statement.step = () => {
      ran = true;
      return step.call(statement);
    };
    const free = statement.free;
    statement.free = () => {
      const result = free.call(statement);
      if (ran) completed(text, performance.now() - started);
      return result;
    };
    return statement;
  };
  return () => {
    client.prepare = prepare;
  };
};

/** Count playlist entries checked for deletion while preserving the playlist order index. */
export const tracePlaylistVisits = <A>(db: TestDatabase, read: () => A) => {
  const client = clients.get(db);
  if (client === undefined) throw new Error("not a test database");
  let visits = 0;
  client.create_function("wave_deleted", (deleted: number) => {
    visits++;
    return deleted;
  });
  client.exec(`
    CREATE TEMP VIEW playlist_items AS
      SELECT wave_deleted(deleted) AS deleted, * FROM main.playlist_items;
  `);
  try {
    return { result: read(), visits };
  } finally {
    client.exec("DROP VIEW temp.playlist_items");
  }
};

/**
 * Count credit-key evaluations in a read, separately from timing/EXPLAIN.
 * Temporary views preserve the indexed artist_id columns and wrap only their
 * referenced track/album keys with identity functions. This observes credits
 * fed to joins/UNION (including file-membership probes), not every SQLite VM
 * instruction or B-tree page. The functions can affect join planning: always
 * check the uninstrumented plan and result too. No production DB is changed.
 */
export const traceArtistCreditVisits = <A>(db: TestDatabase, read: () => A) => {
  const client = clients.get(db);
  if (client === undefined) throw new Error("not a test database");
  const visits = { trackCredits: 0, albumCredits: 0 };
  client.create_function("wave_track_credit", (id: number) => {
    visits.trackCredits++;
    return id;
  });
  client.create_function("wave_album_credit", (id: number) => {
    visits.albumCredits++;
    return id;
  });
  client.exec(`
    CREATE TEMP VIEW track_artists AS
      SELECT wave_track_credit(track_id) AS track_id, artist_id, position FROM main.track_artists;
    CREATE TEMP VIEW album_artists AS
      SELECT wave_album_credit(album_id) AS album_id, artist_id, position FROM main.album_artists;
  `);
  try {
    return { result: read(), visits };
  } finally {
    client.exec("DROP VIEW temp.track_artists; DROP VIEW temp.album_artists;");
  }
};

/**
 * Copies the track [seed] once per row `x` of [rows] (a `WITH RECURSIVE n(x)`
 * clause): each column is its SQL in [overrides] (over `x` and `seed`), or
 * the seed's own value.
 */
const copySeedTrack = (
  db: TestDatabase,
  seed: number,
  rows: string,
  overrides: Readonly<Record<string, string>>,
): void => {
  const columns = db
    .all<{ name: string }>(sql`PRAGMA table_info(tracks)`)
    .map((column) => column.name)
    .filter((name) => name !== "id");
  const quoted = columns.map((name) => `"${name}"`).join(", ");
  const values = columns.map((name) => overrides[name] ?? `seed."${name}"`).join(", ");
  db.run(
    sql.raw(`${rows} INSERT INTO tracks (${quoted})
      SELECT ${values} FROM n, tracks AS seed WHERE seed.id = ${seed}`),
  );
};

/**
 * Grows the library and its history fast, for benchmarks and scale tests:
 * [tracks] songs crediting a new artist [artist] (on one album, or spread
 * over [albums]), then [plays] counted plays spread over them, one in ten of a
 * song since deleted that still credits the artist (its song's credit).
 * Written in bulk, so hundreds of thousands of plays take a second.
 */
export const addHistory = (
  db: TestDatabase,
  options: {
    readonly artist: string;
    readonly tracks: number;
    readonly plays: number;
    readonly albums?: number;
  },
): void => {
  const seed = addTrack(db, { title: `${options.artist} 1`, artist: options.artist });
  const { artistId } = db
    .select({ artistId: schema.tracks.artistId })
    .from(schema.tracks)
    .where(eq(schema.tracks.id, seed))
    .get()!;
  copySeedTrack(
    db,
    seed,
    `WITH RECURSIVE n(x) AS (VALUES(2) UNION ALL SELECT x + 1 FROM n WHERE x < ${options.tracks})`,
    {
      path: `'/Music/' || ${seed} || '-' || x || '.mp3'`,
      file_name: `${seed} || '-' || x || '.mp3'`,
      title: `'${options.artist.replaceAll("'", "''")} ' || x`,
      title_sort: `printf('%08d', x)`,
      recording_key: `'recording-' || ${seed} || '-' || x`,
    },
  );
  db.run(
    sql`INSERT INTO track_artists (track_id, artist_id, position)
      SELECT id, ${artistId}, 0 FROM tracks WHERE id > ${seed} AND artist_id = ${artistId}`,
  );
  const albums = options.albums ?? 1;
  if (albums > 1) {
    // Copies of the seed's album, keyed `<its key>-2` and up; the songs go round them.
    const album = sql`(SELECT album_id FROM tracks WHERE id = ${seed})`;
    db.run(
      sql`WITH RECURSIVE n(x) AS (VALUES(2) UNION ALL SELECT x + 1 FROM n WHERE x < ${albums})
        INSERT INTO albums (key, title, title_sort, album_artist_id, album_artist_credit)
        SELECT seed.key || '-' || x, seed.title || ' ' || x, seed.title_sort || printf('%08d', x),
          seed.album_artist_id, seed.album_artist_credit
        FROM n, albums AS seed WHERE seed.id = ${album}`,
    );
    db.run(
      sql`UPDATE tracks SET album_id = coalesce((SELECT albums.id FROM albums
          WHERE albums.key = (SELECT key FROM albums WHERE id = ${album})
            || '-' || ((tracks.id - ${seed}) % ${albums} + 1)), album_id)
        WHERE id > ${seed} AND artist_id = ${artistId}`,
    );
  }
  linkCopies(db, seed);
  // Deleted songs' ids: past every track id, as AUTOINCREMENT never reuses them.
  const deleted = 1_000_000_000 + seed * 1_000;
  // Each deleted song keeps its credit on its song (`song_files`, `song_artists`).
  const artist = db.get<{ key: string; name: string }>(
    sql`SELECT key AS "key", name AS "name" FROM artists WHERE id = ${artistId}`,
  )!;
  for (let n = 0; n < 10; n++) {
    const { id } = db.get<{ id: number }>(
      sql`INSERT INTO songs (credit_source, title, artist)
        VALUES ('file', ${`${options.artist} deleted ${n}`}, ${artist.name}) RETURNING id AS "id"`,
    )!;
    db.run(sql`INSERT INTO song_artists (song_id, position, artist_key, name)
      VALUES (${id}, 0, ${artist.key}, ${artist.name})`);
    db.run(sql`INSERT INTO song_files (track_id, song_id) VALUES (${deleted + n}, ${id})`);
  }
  db.run(
    sql.raw(`WITH RECURSIVE n(x) AS (VALUES(0) UNION ALL SELECT x + 1 FROM n WHERE x < ${options.plays - 1})
      INSERT INTO play_events (track_id, started_at, listened_ms, duration_ms, end_reason, counted, source)
      SELECT CASE WHEN x % 10 = 9 THEN ${deleted} + (x / 10) % 10 ELSE ${seed} + x % ${options.tracks} END,
        1000 + x, 180000, 180000, 'completed', 1, 'phone' FROM n`),
  );
};

export interface FixtureTrack {
  readonly title: string;
  readonly artist?: string;
  readonly album?: string;
  readonly albumArtist?: string;
  /** The track's year, which its album takes too. */
  readonly year?: number;
  readonly trackNumber?: number;
  readonly durationMs?: number;
  /** When the file entered the library. */
  readonly addedAt?: number;
  readonly artworkHash?: string;
  /** Files the track under this genre (made on first use). */
  readonly genre?: string;
  /** Lyrics in its tags or a sidecar (not recorded by databases from before 0011). */
  readonly hasLyrics?: boolean;
  /** What its advisory tag says (not recorded by databases from before 0026). */
  readonly explicit?: "explicit" | "clean" | "unknown";
}

/** Stars a track at `addedAt` (as the Wave of the database's schema did). */
export const star = (db: TestDatabase, trackId: number, addedAt: number): void => {
  // Stars are songs' from migration 0087 on, and a star removes the song's dislike.
  if (hasTable(db, "song_stars")) setFavorites(db, [trackId], true, addedAt);
  else if (hasColumn(db, "favorites", "changed_at"))
    db.run(sql`INSERT INTO favorites (track_id, added_at, changed_at, phone_id)
      VALUES (${trackId}, ${addedAt}, ${addedAt}, (SELECT phone_id FROM phone))
      ON CONFLICT (track_id) DO UPDATE SET added_at = excluded.added_at, deleted = 0`);
  else db.run(sql`INSERT INTO favorites (track_id, added_at) VALUES (${trackId}, ${addedAt})`);
};

const upsertId = <T extends { id: number }>(existing: T | undefined, insert: () => T): number =>
  (existing ?? insert()).id;

/** Adds a track (with its artist, album and folder, made on first use); returns its id. */
export const addTrack = (db: TestDatabase, track: FixtureTrack): number => {
  const { artists, albums, folders, genres, tracks, artwork } = schema;
  const artistName = track.artist ?? "Artist";
  const albumTitle = track.album ?? `${track.title} (single)`;
  const albumArtistName = track.albumArtist ?? artistName;

  // Only the columns every schema version has, so databases opened `through`
  // an older migration can be seeded too.
  const artistId = (name: string): number =>
    upsertId(
      db
        .select({ id: artists.id, name: artists.name })
        .from(artists)
        .all()
        .find((row) => row.name === name),
      () =>
        // Drizzle's insert names every column of today's schema.
        db.get<{ id: number }>(
          sql`INSERT INTO artists (key, name, sort) VALUES (${identityKey(name)}, ${name}, ${name.toLowerCase()}) RETURNING id`,
        )!,
    );
  if (track.artworkHash !== undefined) {
    db.insert(artwork)
      .values({
        hash: track.artworkHash,
        path: `/covers/${track.artworkHash}.jpg`,
        thumbPath: `/covers/${track.artworkHash}.thumb.jpg`,
        palette: {},
      })
      .onConflictDoNothing()
      .run();
  }
  // As a scan files it, so missing songs and scanned files share their album.
  const albumKey = coreAlbumKey(albumTitle, albumArtistName);
  const albumId = upsertId(
    db
      .select({ id: albums.id, key: albums.key })
      .from(albums)
      .all()
      .find((row) => row.key === albumKey),
    () =>
      // Only the columns albums had from the start, as for tracks below.
      db.get<{ id: number }>(
        sql`INSERT INTO albums (key, title, title_sort, album_artist_id, year, artwork_hash)
          VALUES (${albumKey}, ${albumTitle}, ${albumTitle.toLowerCase()},
            ${artistId(albumArtistName)}, ${track.year ?? null}, ${track.artworkHash ?? null})
          RETURNING id`,
      )!,
  );
  const folderId = upsertId(db.select().from(folders).all()[0], () =>
    db.insert(folders).values({ path: "/Music", name: "Music" }).returning().get(),
  );
  const genre = track.genre;
  if (genre !== undefined) noteFunkGenres(db, [genre]);
  const genreId =
    genre === undefined
      ? null
      : upsertId(
          db
            .select()
            .from(genres)
            .all()
            .find((row) => row.name === genre),
          () =>
            db
              .insert(genres)
              .values({ key: genre, name: genre, sort: genre.toLowerCase() })
              .returning()
              .get(),
        );
  const addedAt = track.addedAt ?? 0;
  const values = {
    path: `/Music/${albumTitle}/${track.title}.mp3`,
    folderId,
    fileName: `${track.title}.mp3`,
    sizeBytes: 1_000,
    modifiedAt: addedAt,
    title: track.title,
    titleSort: track.title.toLowerCase(),
    artistId: artistId(artistName),
    albumId,
    genreId,
    durationMs: track.durationMs ?? 180_000,
    artworkHash: track.artworkHash ?? null,
    addedAt,
    scannedAt: addedAt,
  };
  // Drizzle's insert names every column of today's schema; this names only the columns
  // tracks had from the start.
  const columns = Object.keys(values) as (keyof typeof values)[];
  const id = db.get<{ id: number }>(
    sql`INSERT INTO ${tracks} (${sql.join(
      columns.map((column) => sql.identifier(tracks[column].name)),
      sql`, `,
    )}) VALUES (${sql.join(
      columns.map((column) => sql`${values[column]}`),
      sql`, `,
    )}) RETURNING id`,
  )!.id;
  if (track.hasLyrics !== undefined)
    db.update(tracks).set({ hasLyrics: track.hasLyrics }).where(eq(tracks.id, id)).run();
  if (track.explicit !== undefined)
    db.update(tracks).set({ explicit: track.explicit }).where(eq(tracks.id, id)).run();
  if (track.year !== undefined || track.trackNumber !== undefined)
    db.update(tracks)
      .set({ year: track.year ?? null, trackNumber: track.trackNumber ?? null })
      .where(eq(tracks.id, id))
      .run();
  if (hasCredits(db)) {
    // As an upgrade leaves the track before its credit is split: one artist, the whole credit.
    db.update(tracks).set({ artistCredit: artistName }).where(eq(tracks.id, id)).run();
    db.update(albums)
      .set({ albumArtistCredit: albumArtistName })
      .where(eq(albums.id, albumId))
      .run();
    db.insert(schema.trackArtists)
      .values({ trackId: id, artistId: artistId(artistName), position: 0 })
      .onConflictDoNothing()
      .run();
    db.insert(schema.albumArtists)
      .values({ albumId, artistId: artistId(albumArtistName), position: 0 })
      .onConflictDoNothing()
      .run();
  }
  // As saving a scanned file keys it.
  if (hasColumn(db, "tracks", "recording_key")) keyRecordings(db);
  return id;
};

/** Whether [db] has the song tables of its own (migration `0086_songs`), not lent ones. */
const keepsSongs = (db: TestDatabase): boolean =>
  db.all(sql`SELECT 1 FROM main.sqlite_master WHERE type = 'table' AND name = 'song_files'`)
    .length > 0;

/**
 * Links each file from [from] on no song has yet to a song of its own, as a scan's save does
 * (`linkFileSongs`), in bulk: a benchmark's thousands of copies in milliseconds.
 */
const linkCopies = (db: TestDatabase, from: number): void => {
  if (!keepsSongs(db)) return;
  const unlinked = sql`t.id >= ${from} AND NOT EXISTS (SELECT 1 FROM song_files AS f WHERE f.track_id = t.id)`;
  const base = db.get<{ n: number }>(
    sql`SELECT coalesce(max(id), 0) - ${from} + 1 AS n FROM songs`,
  )!.n;
  db.run(sql`INSERT INTO songs (id, credit_source, title, artist, album, duration_ms)
    SELECT ${base} + t.id, 'file', t.title, coalesce(t.artist_credit, ''), a.title, t.duration_ms
    FROM tracks AS t LEFT JOIN albums AS a ON a.id = t.album_id WHERE ${unlinked}`);
  db.run(sql`INSERT INTO song_aliases (alias, song_id)
    SELECT 'k:' || t.recording_key, ${base} + t.id FROM tracks AS t
    WHERE ${unlinked} AND t.recording_key IS NOT NULL`);
  db.run(sql`INSERT INTO song_aliases (alias, song_id)
    SELECT 't:' || t.id, ${base} + t.id FROM tracks AS t WHERE ${unlinked}`);
  db.run(sql`INSERT INTO song_files (track_id, song_id)
    SELECT t.id, ${base} + t.id FROM tracks AS t WHERE ${unlinked}`);
};

/** Rows numbered 0 to [n] - 1 (`x` of table `n`), for bulk inserts. */
const count = (n: number): string =>
  `WITH RECURSIVE n(x) AS (VALUES(0) UNION ALL SELECT x + 1 FROM n WHERE x < ${n - 1})`;

/** A name's first letter for row [x], spread over the alphabet. */
const letter = (x: string): string => `char(97 + (${x}) % 26)`;

/**
 * Grows the Library fast, for benchmarks and scale tests: [tracks] songs by
 * [artists] artists on [albums] albums (each with a cover), titles spread over
 * the alphabet, track numbers, a genre on every third song and one missing
 * song (no file) in fifty. Written in bulk: 10,000 songs take well under a second.
 */
export const addLibrary = (
  db: TestDatabase,
  options: { readonly tracks: number; readonly artists: number; readonly albums: number },
): void => {
  const seed = addTrack(db, {
    title: "Library seed",
    artist: "Library seed artist",
    artworkHash: "library-seed",
    genre: "Library genre",
  });
  const firstArtist = db.get<{ n: number }>(
    sql`SELECT coalesce(max(id), 0) + 1 AS n FROM artists`,
  )!.n;
  const firstAlbum = db.get<{ n: number }>(
    sql`SELECT coalesce(max(id), 0) + 1 AS n FROM albums`,
  )!.n;
  db.run(
    sql.raw(`${count(options.artists)} INSERT INTO artists (key, name, sort)
      SELECT 'library-artist-' || x, upper(${letter("x * 7")}) || 'rtist ' || x,
        ${letter("x * 7")} || 'rtist ' || printf('%05d', x) FROM n`),
  );
  db.run(
    sql.raw(`${count(options.albums)} INSERT INTO artwork (hash, path, thumb_path, palette)
      SELECT 'library-cover-' || x, '/covers/library-' || x || '.jpg',
        '/covers/library-' || x || '.thumb.jpg', '{}' FROM n`),
  );
  db.run(
    sql.raw(`${count(options.albums)} INSERT INTO albums (key, title, title_sort, album_artist_id,
        album_artist_credit, artwork_hash)
      SELECT 'library-album-' || x, upper(${letter("x * 11")}) || 'lbum ' || x,
        ${letter("x * 11")} || 'lbum ' || printf('%05d', x),
        ${firstArtist} + x % ${options.artists}, 'Artist ' || (x % ${options.artists}),
        'library-cover-' || x FROM n`),
  );
  const album = `(x % ${options.albums})`;
  copySeedTrack(db, seed, count(options.tracks), {
    path: `CASE WHEN x % 50 = 49 THEN NULL ELSE '/Music/Library/' || x || '.mp3' END`,
    file_name: `'library-' || x || '.mp3'`,
    title: `upper(${letter("x * 31")}) || 'ong ' || x`,
    title_sort: `${letter("x * 31")} || 'ong ' || printf('%06d', x)`,
    recording_key: `'library-recording-' || x`,
    artist_id: `${firstArtist} + ${album} % ${options.artists}`,
    artist_credit: `'Artist ' || (${album} % ${options.artists})`,
    album_id: `${firstAlbum} + ${album}`,
    artwork_hash: `'library-cover-' || ${album}`,
    genre_id: `CASE WHEN x % 3 = 0 THEN seed.genre_id ELSE NULL END`,
    track_number: `1 + (x / ${options.albums}) % 14`,
    added_at: `1000000 + x * 1000`,
  });
  db.run(sql`DELETE FROM tracks WHERE id = ${seed}`);
  db.run(sql`DELETE FROM track_artists WHERE track_id = ${seed}`);
  db.run(
    sql`INSERT OR IGNORE INTO track_artists (track_id, artist_id, position)
      SELECT id, artist_id, 0 FROM tracks WHERE id > ${seed}`,
  );
  linkCopies(db, seed);
};

/**
 * Adds a missing song: a Track the Wave account has and this phone has no
 * file for (no path), filed as `addTrack` files a song; returns its id.
 */
export const addMissingSong = (db: TestDatabase, track: FixtureTrack): number => {
  const id = addTrack(db, track);
  db.update(schema.tracks).set({ path: null }).where(eq(schema.tracks.id, id)).run();
  return id;
};

/** Whether [table] has [column] in the database's schema. */
const hasColumn = (db: TestDatabase, table: string, column: string): boolean =>
  db.get<{ n: number }>(
    sql`SELECT count(*) AS n FROM pragma_table_info(${table}) WHERE name = ${column}`,
  )!.n > 0;

/** Whether [table] is in the database's schema. */
const hasTable = (db: TestDatabase, table: string): boolean =>
  db.get<{ n: number }>(
    sql`SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ${table}`,
  )!.n > 0;

/** Whether the database has credit links (migration 0012). */
const hasCredits = (db: TestDatabase): boolean => hasTable(db, "track_artists");

/** A Most Played row of a Library song as a song row with its plays; fails for a streamed song. */
export const libraryRow = (row: MostPlayedRow) => {
  if (row.source !== "library") throw new Error(`streamed ${row.song.videoId} in Most Played`);
  return { ...row.track, playCount: row.playCount };
};

/** [run]'s result a turn later, as a native call settles. */
const later = <A>(run: () => A): Promise<A> =>
  new Promise((resolve, reject) =>
    setImmediate(() => {
      try {
        resolve(run());
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    }),
  );

/**
 * [db]'s sql.js client behind expo-sqlite's asynchronous API, as a read
 * connection opens it on the phone (`readConnections`). Every call settles a
 * turn later, so replayed reads really wait; the rows are [db]'s own.
 */
export const asyncReadClient = (db: TestDatabase): AsyncSqlite => {
  const client = clients.get(db);
  if (client === undefined) throw new Error("not a test database");
  const rows = <Row>(sql: string, params: unknown[], row: (s: SqlJsStatement) => Row) =>
    later(() => {
      const statement = client.prepare(sql);
      try {
        statement.bind(params as Parameters<SqlJsStatement["bind"]>[0]);
        const all: Row[] = [];
        while (statement.step()) all.push(row(statement));
        return { getAllAsync: () => Promise.resolve(all) };
      } finally {
        statement.free();
      }
    });
  return {
    // The sql.js database is the main connection too: a read connection's
    // transaction control and settings (`query_only`) would change the test's
    // own connection, so they stay out.
    execAsync: () => later(() => {}),
    prepareAsync: (sql) =>
      later(() => ({
        executeAsync: (params) => rows(sql, params, (s) => s.getAsObject()),
        executeForRawResultAsync: (params) => rows(sql, params, (s) => s.get()),
        finalizeAsync: () => Promise.resolve(),
      })),
  };
};

/**
 * Runs [run] with a column in every table of the live schema that the database lacks, as a
 * later migration would leave a phone upgrading past both it and the one under test.
 */
export const withLaterColumns = async (run: () => void | Promise<void>): Promise<void> => {
  const { later } = getTableColumns(sqliteTable("later", { later: text("later_column") }));
  const columns = (Object.values(schema) as unknown[]).flatMap((each) =>
    is(each, SQLiteTable) ? [getTableColumns(each) as Record<string, unknown>] : [],
  );
  for (const each of columns) each["later"] = later;
  try {
    await run();
  } finally {
    for (const each of columns) delete each["later"];
  }
};
