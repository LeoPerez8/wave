/**
 * Reading and writing an account's synced rows. A push merges by Core's
 * rules (`mergeTableRows`, `mergePlays`), so the service and the app can't
 * disagree, and numbers each accepted change in the same transaction that
 * writes it: a pull reads in one snapshot and pages by those numbers, so it
 * never misses a change pushed while it runs.
 */

import type { Client, InStatement, InValue, ResultSet, Row, Transaction } from "./turso.ts";
import {
  PUBLIC_PROFILE_SETTING,
  collaborativeRow,
  memberPlaylistFields,
  mergePlays,
  mergeTableRows,
  withinServiceClock,
} from "@wave/core";
import {
  type Membership,
  endOwnedCollaboration,
  forgetAccountStatements,
  membershipStatements,
  ownedCollaborations,
  passCollaboration,
  readMembership,
} from "./collaborations.ts";
import type { SyncLimitName, SyncLimits } from "./limits.ts";
import { clearPrivateListening } from "./listening.ts";
import { forgetLookAppliesStatements } from "./looksGallery.ts";
import {
  type IncomingRow,
  type SyncTable,
  SYNC_TABLES,
  column,
  rowFields,
  withFields,
  wireRow,
  wireRowSql,
} from "./tables.ts";

/** A checked push: the rows for each table it names. */
export type PushBatch = ReadonlyMap<SyncTable, readonly IncomingRow[]>;

/** A row stored with the service's time, and that time. */
export interface CorrectedRow {
  readonly id: string;
  readonly changedAt: number;
}

export type PushResult =
  | {
      readonly accepted: Readonly<Record<string, number>>;
      /** By table name, the rows stored with another change time than the one pushed. */
      readonly corrected: Readonly<Record<string, readonly CorrectedRow[]>>;
    }
  | { readonly overLimit: SyncLimitName };

/** How many ids go in one `IN (…)`. */
const IDS_PER_QUERY = 200;

const chunks = <T>(items: readonly T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

/**
 * The rows [query] reads for the account [accountId] and [ids], asked [IDS_PER_QUERY] ids at a
 * time: [query] takes the `IN (…)` list's placeholders, after the account's.
 */
const rowsForIds = async (
  tx: Transaction,
  accountId: string,
  ids: readonly string[],
  query: (placeholders: string) => string,
): Promise<Row[]> => {
  const statements = idStatements(accountId, ids, query);
  if (statements.length === 0) return [];
  return (await tx.batch(statements)).flatMap((result) => result.rows);
};

/** The statements of [rowsForIds], to send in a batch with others. */
const idStatements = (
  accountId: string,
  ids: readonly string[],
  query: (placeholders: string) => string,
): InStatement[] =>
  chunks(ids, IDS_PER_QUERY).map((chunk) => ({
    sql: query(chunk.map(() => "?").join(", ")),
    args: [accountId, ...chunk],
  }));

/** The statements that read the merge fields of [table]'s rows held for [ids] (`heldFrom`). */
const heldRowStatements = (
  table: SyncTable,
  accountId: string,
  ids: readonly string[],
): InStatement[] => {
  const restores = table.name === "playlistEntries";
  const merged =
    table.kind === "rows"
      ? `id, changed_at, phone_id, deleted${restores ? ", restored_at" : ""}`
      : "id";
  return idStatements(
    accountId,
    ids,
    (placeholders) => `SELECT ${merged} FROM ${table.sqlName}
            WHERE account_id = ? AND id IN (${placeholders})`,
  );
};

/** The merge fields of [table]'s held [rows], as `heldRowStatements` read them. */
const heldFrom = (table: SyncTable, rows: readonly Row[]): IncomingRow[] => {
  const held: IncomingRow[] = [];
  const restores = table.name === "playlistEntries";
  for (const row of rows) {
    held.push({
      id: String(row.id),
      changedAt: Number(row.changed_at ?? 0),
      phoneId: String(row.phone_id ?? ""),
      deleted: Number(row.deleted ?? 0) === 1,
      ...(restores && row.restored_at !== null && row.restored_at !== undefined
        ? { restoredAt: Number(row.restored_at) }
        : {}),
      values: null,
    });
  }
  return held;
};

/**
 * [incoming] as the merge reads it: a live entry from a Wave that sends no restore time
 * carries the one [held] for it, which is also what stays stored (`keptWhenOmitted`).
 */
const withKeptRestores = (
  held: readonly IncomingRow[],
  incoming: readonly IncomingRow[],
): readonly IncomingRow[] => {
  const restored = new Map(
    held.flatMap((row) =>
      row.deleted || row.restoredAt === undefined ? [] : [[row.id, row.restoredAt] as const],
    ),
  );
  if (restored.size === 0) return incoming;
  return incoming.map((row) => {
    const kept = restored.get(row.id);
    return kept !== undefined && !row.deleted && row.omitted?.includes("restoredAt") === true
      ? { ...row, restoredAt: kept }
      : row;
  });
};

/** How [upsert] writes a table's row: its columns, and its statement by the fields a row omits. */
interface UpsertShape {
  /** The row's own fields as columns, in the table's order. */
  readonly fields: readonly string[];
  /** Where the writer's column is among the statement's values, when the table has one. */
  readonly writerAt: number;
  readonly sqlByOmitted: Map<string, string>;
}

/** Each table's [UpsertShape], worked out at its first upsert: a push writes many rows alike. */
const UPSERT_SHAPES = new Map<SyncTable, UpsertShape>();

/** The columns before a row's own fields, in a statement's order. */
const leadingColumns = (table: SyncTable): string[] =>
  table.kind === "rows"
    ? ["account_id", "id", "change_no", "changed_at", "phone_id", "deleted"]
    : ["account_id", "id", "change_no"];

const upsertSql = (table: SyncTable, fields: readonly string[], omitted: readonly string[]) => {
  const columns = [...leadingColumns(table), ...fields];
  // A field a Wave from before it left out keeps what's stored (`keptWhenOmitted`).
  const kept = new Set(omitted.map(column));
  // The account that first stored the row: the writer's for a new one, kept for a stored one.
  if (table.writtenBy !== undefined) kept.add(column(table.writtenBy));
  const updates = columns
    .filter((name) => name !== "account_id" && name !== "id")
    .map((name) =>
      kept.has(name) ? `${name} = ${table.sqlName}.${name}` : `${name} = excluded.${name}`,
    );
  return `INSERT INTO ${table.sqlName} (${columns.join(", ")})
          VALUES (${columns.map(() => "?").join(", ")})
          ON CONFLICT (account_id, id) DO UPDATE SET ${updates.join(", ")}`;
};

/**
 * The statement that stores accepted [row] of [table] as change number [changeNo]. Rows that
 * omit the same fields share one statement text, which the database is sent once
 * (`tursoDatabase`).
 */
const upsert = (
  table: SyncTable,
  accountId: string,
  row: IncomingRow,
  changeNo: number,
  writerId: string,
): InStatement => {
  let shape = UPSERT_SHAPES.get(table);
  if (shape === undefined) {
    const fields = Object.keys(table.fields).map(column);
    shape = {
      fields,
      writerAt:
        table.writtenBy === undefined
          ? -1
          : leadingColumns(table).length + fields.indexOf(column(table.writtenBy)),
      sqlByOmitted: new Map(),
    };
    UPSERT_SHAPES.set(table, shape);
  }
  const args: InValue[] = [accountId, row.id, changeNo];
  if (table.kind === "rows") args.push(row.changedAt, row.phoneId, row.deleted ? 1 : 0);
  if (row.values === null) for (const _ of shape.fields) args.push(null);
  else for (const value of row.values) args.push(value);
  if (shape.writerAt !== -1) args[shape.writerAt] = writerId;
  const omitted = row.omitted ?? [];
  const key = omitted.join(",");
  let sql = shape.sqlByOmitted.get(key);
  if (sql === undefined) {
    sql = upsertSql(table, shape.fields, omitted);
    shape.sqlByOmitted.set(key, sql);
  }
  return { sql, args };
};

/**
 * How many of [accountId]'s rows [table] retains, deletion records included: the count the
 * database keeps (migration 0024_row_counts), one row read instead of the account's table.
 */
const retainedRowCount = (table: SyncTable, accountId: string): InStatement => ({
  sql: "SELECT n FROM row_counts WHERE account_id = ? AND table_name = ?",
  args: [accountId, table.sqlName],
});

/** The live Looks [accountId] has published. */
const publishedLookCount = (accountId: string): InStatement => ({
  sql: "SELECT count(*) AS n FROM looks WHERE account_id = ? AND deleted = 0 AND published = 1",
  args: [accountId],
});

/** The count a [retainedRowCount] or [publishedLookCount] read. */
const countIn = (result: ResultSet | undefined): number => Number(result?.rows[0]?.n ?? 0);

/** Runs [statements] and commits [tx], in one request to the database where it can. */
const commitWith = async (tx: Transaction, statements: InStatement[]): Promise<void> => {
  if (tx.commitWith !== undefined) {
    await tx.commitWith(statements);
    return;
  }
  await tx.batch(statements);
  await tx.commit();
};

/** Whether [error] is SQLite saying another writer holds the database. */
const isBusy = (error: unknown): boolean =>
  error instanceof Error &&
  /SQLITE_BUSY|database is locked/i.test(
    `${error.message} ${String((error as { code?: unknown }).code)}`,
  );

/** Runs [work] in a write transaction, again when another writer held the database. */
export const inWriteTransaction = async <T>(
  db: Client,
  work: (tx: Transaction) => Promise<T>,
): Promise<T> => {
  for (let attempt = 1; ; attempt++) {
    let tx: Transaction;
    try {
      tx = await db.transaction("write");
    } catch (error) {
      if (attempt < 8 && isBusy(error)) {
        await new Promise((resolve) => setTimeout(resolve, 10 * attempt));
        continue;
      }
      throw error;
    }
    try {
      const result = await work(tx);
      if (!tx.closed) await tx.commit();
      return result;
    } finally {
      tx.close();
    }
  }
};

/** A Library song's own fields that an entry of a collaborative playlist carries. */
const SONG_FIELDS: readonly string[] = ["title", "credit", "album", "durationMs", "videoId"];

const tableNamed = (name: string): SyncTable => {
  const table = SYNC_TABLES.find((candidate) => candidate.name === name);
  if (table === undefined) throw new Error(`no table ${name}`);
  return table;
};

const PLAYLISTS = tableNamed("playlists");
const ENTRIES = tableNamed("playlistEntries");

/** The ids of the collaborative playlists [accountId] owns. */
const ownedCollaborative = async (tx: Transaction, accountId: string): Promise<Set<string>> => {
  const result = await tx.execute({
    sql: "SELECT playlist_id FROM collaborations WHERE owner_id = ?",
    args: [accountId],
  });
  return new Set(result.rows.map((row) => String(row.playlist_id)));
};

/** Those of [ids] that [accountId] holds as a deleted playlist. */
const deletedPlaylists = async (
  tx: Transaction,
  accountId: string,
  ids: readonly string[],
): Promise<Set<string>> => {
  const rows = await rowsForIds(
    tx,
    accountId,
    ids,
    (placeholders) => `SELECT id FROM playlists WHERE account_id = ? AND deleted = 1
              AND id IN (${placeholders})`,
  );
  return new Set(rows.map((row) => String(row.id)));
};

/** The playlist a pushed entry names, when it carries its fields. */
const entryPlaylist = (row: IncomingRow): string | null => {
  const playlistId = row.values === null ? null : rowFields(ENTRIES, row).playlistId;
  return typeof playlistId === "string" ? playlistId : null;
};

/**
 * [rows] of [table] with those of [collaborative] playlists as such a playlist
 * keeps them (Core's `collaborativeRow`); and, when [fill], each Library entry
 * that arrives with its recording key alone, as a Wave from before the song's
 * fields sends it, filled from [accountId]'s song.
 */
const asCollaborative = async (
  tx: Transaction,
  accountId: string,
  table: SyncTable,
  rows: readonly IncomingRow[],
  collaborative: ReadonlySet<string>,
  fill: boolean,
): Promise<readonly IncomingRow[]> => {
  if (collaborative.size === 0 || rows.length === 0) return rows;
  if (table === PLAYLISTS) {
    return rows.map((row) =>
      row.values !== null && collaborative.has(row.id)
        ? withFields(table, row, collaborativeRow("playlists", rowFields(table, row)))
        : row,
    );
  }
  if (table !== ENTRIES) return rows;
  const inPlaylist = (row: IncomingRow): boolean => {
    const playlistId = entryPlaylist(row);
    return playlistId !== null && collaborative.has(playlistId);
  };
  /** The recording key of an entry to fill, which came with no song field. */
  const bare = (row: IncomingRow): string | null => {
    const songId = row.values === null ? null : rowFields(table, row).songId;
    return fill &&
      typeof songId === "string" &&
      SONG_FIELDS.every((name) => row.omitted?.includes(name) === true)
      ? songId
      : null;
  };
  const songIds = [...new Set(rows.filter(inPlaylist).flatMap((row) => bare(row) ?? []))];
  const songs = new Map<string, Readonly<Record<string, unknown>>>();
  const found = await rowsForIds(
    tx,
    accountId,
    songIds,
    (placeholders) => `SELECT id, title, credit, album, duration_ms, video_id FROM songs
            WHERE account_id = ? AND deleted = 0 AND id IN (${placeholders})`,
  );
  for (const song of found) {
    songs.set(String(song.id), {
      title: song.title,
      credit: song.credit,
      album: song.album,
      durationMs: song.duration_ms === null ? null : Number(song.duration_ms),
      videoId: song.video_id,
    });
  }
  return rows.map((row) => {
    if (!inPlaylist(row)) return row;
    const songId = bare(row);
    const song = songId === null ? undefined : songs.get(songId);
    const filled =
      song === undefined
        ? row
        : { ...row, omitted: (row.omitted ?? []).filter((name) => !SONG_FIELDS.includes(name)) };
    const fields = { ...rowFields(table, row), ...song };
    return withFields(table, filled, collaborativeRow("playlistEntries", fields));
  });
};

interface EntryCount {
  readonly live: number;
  readonly all: number;
}

/** By playlist id, how many entries [accountId] holds in each of [playlistIds]: live, and in all. */
const entryCountStatements = (accountId: string, playlistIds: readonly string[]): InStatement[] =>
  idStatements(
    accountId,
    playlistIds,
    (placeholders) => `SELECT playlist_id, sum(deleted = 0) AS live, count(*) AS n
            FROM playlist_entries WHERE account_id = ? AND playlist_id IN (${placeholders})
            GROUP BY playlist_id`,
  );

/** The counts [entryCountStatements] read, by playlist id. */
const entryCountsFrom = (results: readonly ResultSet[]): Map<string, EntryCount> => {
  const rows = results.flatMap((result) => result.rows);
  return new Map(
    rows.map((row) => [
      String(row.playlist_id),
      { live: Number(row.live ?? 0), all: Number(row.n) },
    ]),
  );
};

/** The limit of a collaborative playlist that going from [was] to [now] breaks, if any. */
const collaborativeLimitBroken = (
  was: EntryCount,
  now: EntryCount,
  limits: SyncLimits,
): SyncLimitName | null => {
  if (now.live > limits.maxCollaborativeSongs && now.live > was.live) {
    return "maxCollaborativeSongs";
  }
  if (now.all > limits.maxCollaborativeEntries && now.all > was.all) {
    return "maxCollaborativeEntries";
  }
  return null;
};

/**
 * Merges [batch] into [accountId]'s rows in [tx], as [writerId]'s session wrote it (`pushRows`).
 * A request to the database costs the Worker CPU, so a push takes few: one reads the rows held
 * for every table, their counts and the account's change number, and one writes and commits
 * (the collaborative playlists and the Looks add theirs).
 */
const mergeAndStore = async (
  tx: Transaction,
  accountId: string,
  batch: PushBatch,
  limits: SyncLimits,
  now: number,
  writerId: string,
): Promise<PushResult> => {
  const accepted = new Map<SyncTable, readonly IncomingRow[]>();
  // Categories where the merge adds an ID, with how many: only these can go past a limit.
  const growing = new Map<SyncTable, number>();
  const corrected: Record<string, CorrectedRow[]> = {};
  const collaborative =
    batch.has(PLAYLISTS) || batch.has(ENTRIES)
      ? await ownedCollaborative(tx, accountId)
      : new Set<string>();
  // The collaborative playlists an accepted entry with its fields goes into.
  const touched = new Set<string>();
  // The owner's collaborative playlists this push deletes: their collaboration ends with it.
  const ending = new Set<string>();
  // Collaborative playlists the owner deleted, held or in this push: they take no live entry.
  const deleted =
    batch.has(ENTRIES) && collaborative.size > 0
      ? await deletedPlaylists(tx, accountId, [...collaborative])
      : new Set<string>();
  // The playlists first, so the entries know which of them this push deletes.
  const tables = [...batch].toSorted(
    ([a], [b]) => Number(b === PLAYLISTS) - Number(a === PLAYLISTS),
  );
  // One request: the rows held for every id the push names, each table's count of rows (the
  // write lock is held from here, so the counts and the change number stay until the commit).
  const reads: InStatement[] = [
    { sql: "SELECT change_seq FROM accounts WHERE id = ?", args: [accountId] },
  ];
  const readAt = new Map<SyncTable, { readonly count: number; readonly held: number }>();
  for (const [table, rows] of tables) {
    const held = heldRowStatements(table, accountId, [...new Set(rows.map((row) => row.id))]);
    readAt.set(table, { count: reads.length, held: held.length });
    reads.push(retainedRowCount(table, accountId), ...held);
  }
  const read = await tx.batch(reads);

  for (const [table, rows] of tables) {
    const given =
      table === ENTRIES && deleted.size > 0
        ? rows.filter((row) => {
            const playlistId = entryPlaylist(row);
            return row.deleted || playlistId === null || !deleted.has(playlistId);
          })
        : rows;
    if (given.length === 0) continue;
    const pushed = await asCollaborative(
      tx,
      accountId,
      table,
      given,
      collaborative,
      writerId === accountId,
    );
    const at = readAt.get(table) ?? { count: 0, held: 0 };
    const ids = new Set(pushed.map((row) => row.id));
    const held = heldFrom(
      table,
      read.slice(at.count + 1, at.count + 1 + at.held).flatMap((result) => result.rows),
    ).filter((row) => ids.has(row.id));
    const sent = withKeptRestores(held, pushed);
    const incoming = table.kind === "rows" ? withinServiceClock(sent, now) : sent;
    const ahead = new Set(incoming.filter((row, i) => row !== sent[i]));
    const merged =
      table.kind === "rows"
        ? mergeTableRows(table.name, held, incoming).accepted
        : mergePlays(held, incoming).added;
    accepted.set(table, merged);
    const stored = merged.filter((row) => ahead.has(row));
    if (stored.length > 0) {
      corrected[table.name] = stored.map(({ id, changedAt }) => ({ id, changedAt }));
    }
    const heldIds = new Set(held.map((row) => row.id));
    const added = new Set(merged.flatMap((row) => (heldIds.has(row.id) ? [] : [row.id]))).size;
    if (added > 0) growing.set(table, added);
    if (table === PLAYLISTS && writerId === accountId) {
      for (const row of merged) {
        if (row.deleted && collaborative.has(row.id)) {
          ending.add(row.id);
          deleted.add(row.id);
        }
      }
    }
    if (table === ENTRIES) {
      for (const row of merged) {
        const playlistId = entryPlaylist(row);
        if (playlistId !== null && collaborative.has(playlistId)) touched.add(playlistId);
      }
    }
  }

  const total = [...accepted.values()].reduce((sum, rows) => sum + rows.length, 0);
  const counts = Object.fromEntries(
    SYNC_TABLES.map((table) => [table.name, accepted.get(table)?.length ?? 0]),
  );
  if (total === 0) return { accepted: counts, corrected };

  // A push deletes no synced row, so a table retains what it held and the IDs the merge adds:
  // a push that would take it past its limit is refused before anything is written.
  for (const [table, added] of growing) {
    const retained = countIn(read[readAt.get(table)?.count ?? -1]) + added;
    if (retained > limits[table.limit]) {
      await tx.rollback();
      return { overLimit: table.limit };
    }
  }

  const looks = SYNC_TABLES.find((table) => table.name === "looks");
  const checksLooks = looks !== undefined && accepted.has(looks);
  const checked = [...touched];
  let before = new Map<string, EntryCount>();
  let publishedBefore = 0;
  if (checksLooks || checked.length > 0) {
    const counted = await tx.batch([
      ...(checksLooks ? [publishedLookCount(accountId)] : []),
      ...entryCountStatements(accountId, checked),
    ]);
    if (checksLooks) publishedBefore = countIn(counted.shift());
    before = entryCountsFrom(counted);
  }
  let changeNo = Number(read[0]?.rows[0]?.change_seq ?? 0);
  const writes: InStatement[] = [
    {
      sql: "UPDATE accounts SET change_seq = change_seq + ? WHERE id = ?",
      args: [total, accountId],
    },
  ];
  for (const [table, rows] of accepted) {
    for (const row of rows) {
      if (table.name === "preferences" && row.id === PUBLIC_PROFILE_SETTING)
        writes.push(clearPrivateListening(accountId, rowFields(table, row).value));
      writes.push(upsert(table, accountId, row, ++changeNo, writerId));
    }
  }
  for (const playlistId of ending)
    writes.push(...endOwnedCollaboration(playlistId, accountId, now));
  if (!checksLooks && checked.length === 0) {
    await commitWith(tx, writes);
    return { accepted: counts, corrected };
  }

  // What depends on the rows' fields is counted after they're written, in the same request.
  const after = await tx.batch([
    ...writes,
    ...(checksLooks ? [publishedLookCount(accountId)] : []),
    ...entryCountStatements(accountId, checked),
  ]);
  const afterCounts = after.slice(writes.length);
  // An account already past it (a lower limit) still takes a push that doesn't raise its count.
  if (checksLooks) {
    const published = countIn(afterCounts.shift());
    if (published > limits.maxPublishedLooks && published > publishedBefore) {
      await tx.rollback();
      return { overLimit: "maxPublishedLooks" };
    }
  }
  // A playlist already past a limit still takes a push that doesn't raise its count.
  for (const [playlistId, count] of entryCountsFrom(afterCounts)) {
    const broken = collaborativeLimitBroken(
      before.get(playlistId) ?? { live: 0, all: 0 },
      count,
      limits,
    );
    if (broken !== null) {
      await tx.rollback();
      return { overLimit: broken };
    }
  }
  return { accepted: counts, corrected };
};

/**
 * Merges [batch] into [accountId]'s rows: each incoming change that wins
 * (Core's rules) is stored with the account's next change number. Nothing
 * is stored when a category that gains an ID would then retain more rows,
 * deletion records included, than [limits] allow. A category already past
 * its limit keeps its rows and still takes changes to the IDs it holds.
 * A change time ahead of [now], the service's clock, is stored as [now]
 * (Core's `withinServiceClock`), and the result names those rows.
 *
 * The rows of the account's collaborative playlists are kept as such a
 * playlist keeps them (`asCollaborative`), and nothing is stored when a push
 * takes one past `maxCollaborativeSongs` or `maxCollaborativeEntries`. A new
 * entry names the account as the one that added it.
 */
export const pushRows = (
  db: Client,
  accountId: string,
  batch: PushBatch,
  limits: SyncLimits,
  now: number,
): Promise<PushResult> =>
  inWriteTransaction(db, (tx) => mergeAndStore(tx, accountId, batch, limits, now, accountId));

/** Why a member's push of a playlist is refused. */
export type PlaylistPushRefusal =
  /** The playlist isn't collaborative, or the account isn't in it. */
  | { readonly refused: "not_member" }
  /** The owner deleted the playlist. */
  | { readonly refused: "deleted" }
  /** Only the owner deletes the playlist. */
  | { readonly refused: "not_owner" }
  /** The push holds something other than the playlist's row and entries. */
  | { readonly invalid: string };

/** Where the owner [ownerId] holds the entries [ids]: the playlist of each one held. */
const entryPlaces = async (
  tx: Transaction,
  ownerId: string,
  ids: readonly string[],
): Promise<Map<string, string | null>> => {
  const rows = await rowsForIds(
    tx,
    ownerId,
    ids,
    (placeholders) => `SELECT id, playlist_id FROM playlist_entries
            WHERE account_id = ? AND id IN (${placeholders})`,
  );
  return new Map(
    rows.map((row) => [
      String(row.id),
      typeof row.playlist_id === "string" ? row.playlist_id : null,
    ]),
  );
};

/** What in [batch] isn't collaborative playlist [playlistId]'s to push for a member, if anything. */
const outsidePlaylist = (batch: PushBatch, playlistId: string): PlaylistPushRefusal | null => {
  for (const [table, rows] of batch) {
    if (table !== PLAYLISTS && table !== ENTRIES) {
      return { invalid: `${table.name} isn't this playlist's` };
    }
    if (table === PLAYLISTS && rows.some((row) => row.id !== playlistId)) {
      return { invalid: "playlists holds another playlist" };
    }
    if (table === PLAYLISTS && rows.some((row) => row.deleted)) return { refused: "not_owner" };
    if (
      table === ENTRIES &&
      rows.some((row) => row.values !== null && entryPlaylist(row) !== playlistId)
    ) {
      return { invalid: "playlistEntries holds another playlist's entry" };
    }
  }
  return null;
};

/**
 * A member's push of collaborative playlist [playlistId]: [batch] is merged
 * into the owner's rows as [accountId] wrote it, as `pushRows` merges, when
 * it holds only that playlist's row and entries. An entry the owner holds
 * outside the playlist, or in none, is dropped, and so is a removal of an
 * entry the service never held, since nothing says which playlist it was in.
 * The member's change to the playlist's row takes its name alone; its other
 * fields stay as stored (Core's `memberPlaylistFields`).
 */
export const pushPlaylistRows = (
  db: Client,
  playlistId: string,
  accountId: string,
  batch: PushBatch,
  limits: SyncLimits,
  now: number,
): Promise<PushResult | PlaylistPushRefusal> =>
  inWriteTransaction(db, async (tx) => {
    const [membership, held] = await tx.batch([
      {
        sql: `SELECT c.owner_id FROM collaborations c
              JOIN collaboration_members m ON m.playlist_id = c.playlist_id
              WHERE c.playlist_id = ? AND m.account_id = ?`,
        args: [playlistId, accountId],
      },
      {
        sql: `SELECT p.deleted FROM collaborations c
              JOIN playlists p ON p.account_id = c.owner_id AND p.id = c.playlist_id
              WHERE c.playlist_id = ?`,
        args: [playlistId],
      },
    ]);
    const ownerId = membership?.rows[0]?.owner_id;
    if (typeof ownerId !== "string") return { refused: "not_member" };
    if (Number(held?.rows[0]?.deleted ?? 1) === 1) return { refused: "deleted" };
    const outside = outsidePlaylist(batch, playlistId);
    if (outside !== null) return outside;

    const entries = batch.get(ENTRIES) ?? [];
    const places = await entryPlaces(tx, ownerId, [...new Set(entries.map((row) => row.id))]);
    const scoped = new Map(batch);
    if (entries.length > 0) {
      scoped.set(
        ENTRIES,
        entries.filter((row) => {
          const place = places.get(row.id);
          return place === undefined ? row.values !== null : place === playlistId;
        }),
      );
    }
    const renames = batch.get(PLAYLISTS) ?? [];
    if (renames.some((row) => row.values !== null)) {
      const stored = await tx.execute({
        sql: "SELECT * FROM playlists WHERE account_id = ? AND id = ?",
        args: [ownerId, playlistId],
      });
      const storedRow = stored.rows[0];
      if (storedRow !== undefined) {
        const storedFields = wireRow(PLAYLISTS, storedRow);
        scoped.set(
          PLAYLISTS,
          renames.map((row) =>
            withFields(
              PLAYLISTS,
              row,
              memberPlaylistFields(storedFields, rowFields(PLAYLISTS, row)),
            ),
          ),
        );
      }
    }
    return mergeAndStore(tx, ownerId, scoped, limits, now, accountId);
  });

/**
 * One page of a pull. Every page also says which collaborative playlists the
 * account is in now and which ended for it, whatever the cursor.
 */
export interface PulledPage extends Membership {
  /** The rows changed after the cursor asked for, by table name: each one its wire JSON. */
  readonly rows: Readonly<Record<string, readonly string[]>>;
  /** The change number of the page's last row: the next pull's cursor. */
  readonly cursor: number;
  /** Whether more rows changed after it. */
  readonly more: boolean;
}

/**
 * The statement for a page of a pull: up to [pageSize] + 1 change numbers, oldest first, from
 * each table's change index (the one more tells whether more follow), and the wire JSON
 * (`wireRowSql`) of those rows only, from the tables that hold them. A Worker's CPU goes on what
 * it decodes and on each request to the database, so it gets the page in one statement and
 * decodes no field. Every row's change number comes from its account's `change_seq`, so a
 * change number names one row of the account. Its arguments are `pullPageArgs`. Every pull sends
 * it, so it goes without its line breaks and indents (no text in it holds one).
 */
const PULL_PAGE_SQL = `WITH page AS (
    SELECT t, change_no FROM (${SYNC_TABLES.map(
      (table, i) => `SELECT * FROM (SELECT ${i} AS t, change_no FROM ${table.sqlName}
          WHERE account_id = ? AND change_no > ? ORDER BY change_no LIMIT ?)`,
    ).join(" UNION ALL ")})
    ORDER BY change_no LIMIT ?)
  SELECT t, change_no, wire FROM (${SYNC_TABLES.map(
    (table, i) => `SELECT ${i} AS t, change_no, ${wireRowSql(table)} AS wire FROM ${table.sqlName}
        WHERE account_id = ? AND change_no IN (SELECT change_no FROM page WHERE t = ${i})`,
  ).join(" UNION ALL ")})
  ORDER BY change_no`.replace(/\n\s*/g, " ");

const pullPageArgs = (accountId: string, since: number, pageSize: number): InValue[] => [
  ...SYNC_TABLES.flatMap(() => [accountId, since, pageSize + 1]),
  pageSize + 1,
  ...SYNC_TABLES.map(() => accountId),
];

/**
 * Up to [pageSize] of [accountId]'s rows changed after change number [since], oldest change
 * first, with the account's collaborative playlists: one read-only batch, so one request to the
 * database, and every table is read in the same snapshot.
 */
export const pullRows = async (
  db: Client,
  accountId: string,
  since: number,
  pageSize: number,
): Promise<PulledPage> => {
  const [read, ...membership] = await db.batch(
    [
      { sql: PULL_PAGE_SQL, args: pullPageArgs(accountId, since, pageSize) },
      ...membershipStatements(accountId),
    ],
    "read",
  );
  const found = read?.rows ?? [];
  const page = found.slice(0, pageSize);
  const last = page.at(-1);
  const cursor = last === undefined ? since : Number(last.change_no);
  const rows: Record<string, string[]> = {};
  for (const table of SYNC_TABLES) rows[table.name] = [];
  for (const row of page) {
    const table = SYNC_TABLES[Number(row.t)];
    if (table !== undefined) rows[table.name]?.push(String(row.wire));
  }
  return {
    rows,
    cursor,
    more: found.length > pageSize,
    ...readMembership(membership, accountId),
  };
};

/** A page of one collaborative playlist's rows: its row and its entries. */
export interface PulledPlaylistPage {
  readonly rows: {
    readonly playlists: readonly Readonly<Record<string, unknown>>[];
    readonly playlistEntries: readonly Readonly<Record<string, unknown>>[];
  };
  /** The owner's change number of the page's last row: the next pull's cursor. */
  readonly cursor: number;
  /** The owner the change numbers are of, whom the next pull's cursor names. */
  readonly ownerId: string;
  /** Whether more rows changed after it. */
  readonly more: boolean;
}

/**
 * For [accountId], a member of collaborative playlist [playlistId], up to
 * [pageSize] of the playlist's row and entries changed after the owner's
 * change number [since], oldest change first, whoever wrote them. A cursor
 * taken under another owner ([sinceOwner], when it names one) starts from the
 * beginning, as the change numbers are another account's. Null when the
 * playlist isn't collaborative or the account isn't in it.
 */
export const pullPlaylistRows = async (
  db: Client,
  playlistId: string,
  accountId: string,
  since: number,
  sinceOwner: string | null,
  pageSize: number,
): Promise<PulledPlaylistPage | null> => {
  const owner = `(SELECT c.owner_id FROM collaborations c
                  JOIN collaboration_members m ON m.playlist_id = c.playlist_id
                  WHERE c.playlist_id = ? AND m.account_id = ?)`;
  const ownerArgs = [playlistId, accountId];
  const after = `(CASE WHEN coalesce(?, ${owner}) = ${owner} THEN ? ELSE 0 END)`;
  const afterArgs = [sinceOwner, ...ownerArgs, ...ownerArgs, since];
  // One read transaction: the membership and the rows in the same snapshot.
  const [membership, playlists, entries] = await db.batch(
    [
      { sql: `SELECT ${owner} AS owner_id, ${after} AS since`, args: [...ownerArgs, ...afterArgs] },
      {
        sql: `SELECT * FROM playlists WHERE account_id = ${owner} AND id = ? AND change_no > ${after}`,
        args: [...ownerArgs, playlistId, ...afterArgs],
      },
      {
        sql: `SELECT * FROM playlist_entries
              WHERE account_id = ${owner} AND playlist_id = ? AND change_no > ${after}
              ORDER BY change_no LIMIT ?`,
        args: [...ownerArgs, playlistId, ...afterArgs, pageSize + 1],
      },
    ],
    "read",
  );
  const ownerId = membership?.rows[0]?.owner_id;
  if (typeof ownerId !== "string") return null;
  const changed = [
    ...(playlists?.rows ?? []).map((row) => ({ table: PLAYLISTS, row })),
    ...(entries?.rows ?? []).map((row) => ({ table: ENTRIES, row })),
  ];
  changed.sort((a, b) => Number(a.row.change_no) - Number(b.row.change_no));
  const page = changed.slice(0, pageSize);
  const of = (table: SyncTable) =>
    page.filter((change) => change.table === table).map((change) => wireRow(table, change.row));
  return {
    rows: { playlists: of(PLAYLISTS), playlistEntries: of(ENTRIES) },
    cursor: Number(page.at(-1)?.row.change_no ?? membership?.rows[0]?.since ?? since),
    ownerId,
    more: changed.length > pageSize,
  };
};

/**
 * Moves [playlistId]'s playlist row and every entry that names it, Graveyard
 * ones included, from [from]'s rows to [to]'s, numbered as [to]'s next changes so
 * its ordinary pull carries them. A row [to] held with the same id is
 * replaced. They count in [to]'s caps from then on, even past them.
 */
const moveCollaborativePlaylist = async (
  tx: Transaction,
  playlistId: string,
  from: string,
  to: string,
): Promise<void> => {
  const counted = await tx.execute({
    sql: `SELECT (SELECT count(*) FROM playlists WHERE account_id = ? AND id = ?) AS playlists,
                 (SELECT count(*) FROM playlist_entries
                  WHERE account_id = ? AND playlist_id = ?) AS entries`,
    args: [from, playlistId, from, playlistId],
  });
  const playlists = Number(counted.rows[0]?.playlists ?? 0);
  const total = playlists + Number(counted.rows[0]?.entries ?? 0);
  if (total === 0) return;
  const numbered = await tx.execute({
    sql: "UPDATE accounts SET change_seq = change_seq + ? WHERE id = ? RETURNING change_seq",
    args: [total, to],
  });
  const first = Number(numbered.rows[0]?.change_seq) - total;
  await tx.batch([
    {
      sql: "UPDATE playlists SET change_no = ? WHERE account_id = ? AND id = ?",
      args: [first + 1, from, playlistId],
    },
    {
      sql: `UPDATE playlist_entries SET change_no = ? + ranked.n
            FROM (SELECT id, row_number() OVER (ORDER BY change_no, id) AS n
                  FROM playlist_entries WHERE account_id = ? AND playlist_id = ?) AS ranked
            WHERE playlist_entries.account_id = ? AND playlist_entries.id = ranked.id`,
      args: [first + playlists, from, playlistId, from],
    },
    // The rows [to] held under the same ids give way, deleted so `row_counts` counts it.
    {
      sql: "DELETE FROM playlists WHERE account_id = ? AND id = ?",
      args: [to, playlistId],
    },
    {
      sql: `DELETE FROM playlist_entries WHERE account_id = ? AND id IN
            (SELECT id FROM playlist_entries WHERE account_id = ? AND playlist_id = ?)`,
      args: [to, from, playlistId],
    },
    {
      sql: "UPDATE playlists SET account_id = ? WHERE account_id = ? AND id = ?",
      args: [to, from, playlistId],
    },
    {
      sql: `UPDATE playlist_entries SET account_id = ?
            WHERE account_id = ? AND playlist_id = ?`,
      args: [to, from, playlistId],
    },
  ]);
};

/**
 * Deletes every row and session of [accountId], and the account, with its applies of
 * community Looks and the applies to its own. Each
 * collaborative playlist it owns passes, with its rows, to the member who
 * joined first, or goes with the account when no other member is left; it
 * leaves the ones it is in.
 */
export const deleteAccount = (db: Client, accountId: string): Promise<void> =>
  inWriteTransaction(db, async (tx) => {
    for (const { playlistId, heir } of await ownedCollaborations(tx, accountId)) {
      if (heir === null) continue;
      await moveCollaborativePlaylist(tx, playlistId, accountId, heir);
      await tx.execute(passCollaboration(playlistId, heir));
    }
    await tx.batch([
      // A collaboration passed to its heir has already changed playlist owner and keeps its
      // history. Private playlists (and collaborations with no heir) lose their history with
      // the playlist; the account's hidden/revealed choices go even for another owner's list.
      {
        sql: `DELETE FROM playlist_timeline_parts WHERE account_id = ? OR playlist_id IN
              (SELECT id FROM playlists WHERE account_id = ?)`,
        args: [accountId, accountId],
      },
      {
        sql: `DELETE FROM playlist_timeline_sequences WHERE playlist_id IN
              (SELECT id FROM playlists WHERE account_id = ?)`,
        args: [accountId],
      },
      {
        sql: `DELETE FROM playlist_timeline_actions WHERE playlist_id IN
              (SELECT id FROM playlists WHERE account_id = ?)`,
        args: [accountId],
      },
      { sql: "DELETE FROM playlist_timeline_hidden WHERE account_id = ?", args: [accountId] },
      ...SYNC_TABLES.map((table) => ({
        sql: `DELETE FROM ${table.sqlName} WHERE account_id = ?`,
        args: [accountId],
      })),
      { sql: "DELETE FROM sessions WHERE account_id = ?", args: [accountId] },
      { sql: "DELETE FROM upstream_usage WHERE account_id = ?", args: [accountId] },
      { sql: "DELETE FROM log_usage WHERE account_id = ?", args: [accountId] },
      { sql: "DELETE FROM public_orbits WHERE account_id = ?", args: [accountId] },
      { sql: "DELETE FROM listening WHERE account_id = ?", args: [accountId] },
      ...forgetAccountStatements(accountId),
      ...forgetLookAppliesStatements(accountId),
      {
        sql: `DELETE FROM sign_in_windows
              WHERE key = (SELECT 'sub:' || google_sub FROM accounts WHERE id = ?)`,
        args: [accountId],
      },
      { sql: "DELETE FROM row_counts WHERE account_id = ?", args: [accountId] },
      { sql: "DELETE FROM accounts WHERE id = ?", args: [accountId] },
    ]);
  });
