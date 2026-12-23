/**
 * What a Wave account syncs (docs/spec.md, "What syncs"), one table each:
 * the fields a row carries on the wire, how they're checked, and their
 * columns. Every table also has `account_id`, `id` and `change_no` (the
 * account's change number, which pulls page by). Rows that can be removed
 * also have `changed_at`, `phone_id` and `deleted` (Core's `SyncRow`) and
 * merge by Core's `mergeTableRows`; plays are only ever added (`mergePlays`).
 *
 * The tables and their fields are Core's wire (`SYNC_TABLE_NAMES`,
 * `SYNC_FIELDS`, the same that `readPullPage` reads the app's pulls with);
 * only how each is kept and limited is the service's, below. Adding a table
 * or a field is a change to Core's wire, a migration (`migrations.ts`) and,
 * for a table, an entry in `STORAGE`.
 */

import type { InValue } from "./turso.ts";
import {
  SYNC_FIELDS,
  SYNC_TABLE_NAMES,
  type SyncFieldKind,
  type SyncTables,
  syncFieldFits,
} from "@wave/core";
import type { SyncLimitName } from "./limits.ts";

type TableName = keyof SyncTables;

/** How the service keeps a table: the part of it that isn't Core's wire. */
interface TableStorage {
  /** The limit on how many rows an account holds, tombstones counted (`store.ts`). */
  readonly limit: SyncLimitName;
  /** A rule across fields a live row must keep, with what it says when broken. */
  readonly check?: (row: Readonly<Record<string, unknown>>) => string | null;
  /** Fields whose column holds their value JSON-encoded. */
  readonly json?: readonly string[];
  /**
   * Fields added after the table, which a Wave from before them leaves out of a row it pushes:
   * such a row keeps the value stored. A null sent clears it, as for any field.
   */
  readonly keptWhenOmitted?: readonly string[];
  /**
   * The field that names the account whose session first stored the row: a new
   * row takes it whatever was pushed, and a stored row keeps it.
   */
  readonly writtenBy?: string;
}

export interface SyncTable extends TableStorage {
  /** Its name on the wire (push and pull bodies). */
  readonly name: TableName;
  /** Its name in the database: its wire name in snake case. */
  readonly sqlName: string;
  /** `rows`: merged by `mergeTableRows`, with tombstones. `plays`: added only, by `mergePlays`. */
  readonly kind: "rows" | "plays";
  /** The row's own fields, by wire name (Core's `SYNC_FIELDS`); each column is the name in snake case. */
  readonly fields: Readonly<Record<string, SyncFieldKind>>;
}

const STORAGE: { readonly [K in TableName]: TableStorage } = {
  // The id is the song's recording key (Core's `recordingKey`).
  songs: { limit: "maxSongs", keptWhenOmitted: ["releaseDate"] },
  playlists: { limit: "maxPlaylists" },
  // An entry holds a Library song (by recording key) or a YT Music song (as the app stores it), never both.
  // A tombstone keeps the playlist it was in, so a member's pull of that playlist carries it;
  // `addedBy` is the service's to write (`writtenBy`).
  playlistEntries: {
    limit: "maxPlaylistEntries",
    keptWhenOmitted: [
      "playlistId",
      "restoredAt",
      "title",
      "credit",
      "album",
      "durationMs",
      "videoId",
      "addedBy",
    ],
    writtenBy: "addedBy",
    check: (row) =>
      (row.songId === null) === (row.ytSong === null) ? "needs songId or ytSong, not both" : null,
  },
  // A Library favorite's id is the song's recording key. A favorite without a file carries
  // its song (`ytSong`, as a playlist entry stores one) under `yt:<video>` or a recording key;
  // a Wave from before them sends no song, and the one stored stays.
  favorites: { limit: "maxFavorites", keptWhenOmitted: ["ytSong"] },
  // The id is the preference's key. Its value was any JSON before Core's wire made it text,
  // so the column still holds it JSON-encoded.
  preferences: { limit: "maxPreferences", json: ["value"] },
  // The id is the play's; Undo leaves a tombstone. The play may not be here yet, or ever.
  playRemovals: { limit: "maxPlayRemovals" },
  // Core's play event, its song known by recording key.
  plays: { limit: "maxPlays", json: ["snapshot"] },
  // The id is the artist's normalised name (Core's `followArtistKey`).
  follows: { limit: "maxFollows" },
  // The id is the release key (`deezer:<albumId>`); the row carries nothing else.
  hiddenReleases: { limit: "maxHiddenReleases" },
  // The id is the Ticketmaster event id; the row carries nothing else.
  notifiedShows: { limit: "maxNotifiedShows" },
  // The id is the artist's normalised name (Core's `followArtistKey`); Undo leaves a tombstone.
  dismissedSuggestions: { limit: "maxDismissedSuggestions" },
  // The id is the song's recording key, or `yt:<video>` for a YT Music song; `artists` is
  // a JSON array of names, kept as the text the app sends.
  dislikes: { limit: "maxDislikes" },
  // The id is made on the phone that saved the Look; `snapshot` is its settings' JSON as the
  // app sends it, so fields a newer Wave adds pass through.
  looks: { limit: "maxLooks" },
};

export const column = (field: string): string =>
  field.replaceAll(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

export const SYNC_TABLES: readonly SyncTable[] = SYNC_TABLE_NAMES.map((name) => ({
  name,
  sqlName: column(name),
  kind: name === "plays" ? "plays" : "rows",
  fields: SYNC_FIELDS[name],
  ...STORAGE[name],
}));

/** The longest id or text a row may carry. */
const MAX_TEXT_LENGTH = 16_384;

/** A pushed row, checked: `values` holds its fields in the table's order, or `null` for a tombstone. */
export interface IncomingRow {
  readonly id: string;
  readonly changedAt: number;
  readonly phoneId: string;
  readonly deleted: boolean;
  /** A playlist entry's last restore, which its merge reads (Core's `SyncEntryRow`). */
  readonly restoredAt?: number | null;
  readonly values: readonly InValue[] | null;
  /** Its fields that a Wave from before them left out (`keptWhenOmitted`), which keep their value. */
  readonly omitted?: readonly string[];
}

/** Why a pushed row was refused, naming where it is (`songs[3].durationMs`). */
export class InvalidRow extends Error {}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isText = (value: unknown): value is string =>
  typeof value === "string" && value.length <= MAX_TEXT_LENGTH;

/** What a value that doesn't fit a field of [kind] isn't. */
const misfit = (kind: SyncFieldKind): string => {
  if (typeof kind !== "string") return "one of its values";
  if (kind.startsWith("int")) return "an integer";
  if (kind === "snapshot?") return "a play snapshot";
  return kind === "bool" ? "a boolean" : "text";
};

/** A pushed field's [value], checked against its [kind], as its column holds it. */
const fieldValue = (kind: SyncFieldKind, json: boolean, value: unknown, where: string): InValue => {
  const given = value ?? null;
  if (!syncFieldFits(kind, given)) {
    throw new InvalidRow(`${where} ${given === null ? "is missing" : `isn't ${misfit(kind)}`}`);
  }
  if (typeof given === "string" && given.length > MAX_TEXT_LENGTH) {
    throw new InvalidRow(`${where} is too long`);
  }
  if (kind === "snapshot?" && isRecord(given)) {
    for (const [name, snapshotValue] of Object.entries(given)) {
      if (typeof snapshotValue === "string" && snapshotValue.length > MAX_TEXT_LENGTH) {
        throw new InvalidRow(`${where}.${name} is too long`);
      }
    }
  }
  if (given === null) return null;
  if (json) return JSON.stringify(given);
  return typeof given === "boolean" ? (given ? 1 : 0) : (given as InValue);
};

const rowValues = (table: SyncTable, row: Readonly<Record<string, unknown>>, where: string) => {
  const values = Object.entries(table.fields).map(([name, kind]) =>
    fieldValue(kind, table.json?.includes(name) === true, row[name], `${where}.${name}`),
  );
  const broken = table.check?.(
    Object.fromEntries(Object.keys(table.fields).map((name) => [name, row[name] ?? null])),
  );
  if (broken !== undefined && broken !== null) throw new InvalidRow(`${where} ${broken}`);
  return values;
};

/** Checks a pushed row of [table] at [where]; throws `InvalidRow` when it isn't one. */
export const parseRow = (table: SyncTable, row: unknown, where: string): IncomingRow => {
  if (!isRecord(row)) throw new InvalidRow(`${where} isn't an object`);
  if (!isText(row.id) || row.id === "") throw new InvalidRow(`${where}.id isn't valid`);
  if (table.kind === "plays") {
    return {
      id: row.id,
      changedAt: 0,
      phoneId: "",
      deleted: false,
      values: rowValues(table, row, where),
    };
  }
  if (!Number.isSafeInteger(row.changedAt)) throw new InvalidRow(`${where}.changedAt isn't valid`);
  if (!isText(row.phoneId) || row.phoneId === "") {
    throw new InvalidRow(`${where}.phoneId isn't valid`);
  }
  if (typeof row.deleted !== "boolean") throw new InvalidRow(`${where}.deleted isn't a boolean`);
  return {
    id: row.id,
    changedAt: row.changedAt as number,
    phoneId: row.phoneId,
    deleted: row.deleted,
    ...(table.name === "playlistEntries" && Number.isSafeInteger(row.restoredAt)
      ? { restoredAt: row.restoredAt as number }
      : {}),
    values:
      row.deleted && !(table.name === "playlistEntries" && Number.isSafeInteger(row.removedAt))
        ? null
        : rowValues(table, row, where),
    omitted: table.keptWhenOmitted?.filter((name) => !(name in row)) ?? [],
  };
};

/** A checked row's fields by wire name, as pushed (empty for a tombstone with none). */
export const rowFields = (table: SyncTable, row: IncomingRow): Readonly<Record<string, unknown>> =>
  row.values === null
    ? {}
    : Object.fromEntries(Object.keys(table.fields).map((name, i) => [name, row.values?.[i]]));

/** [row] with its fields set to [fields] (`rowFields`); the same row when they are its own. */
export const withFields = (
  table: SyncTable,
  row: IncomingRow,
  fields: Readonly<Record<string, unknown>>,
): IncomingRow => {
  if (row.values === null) return row;
  const values = Object.keys(table.fields).map((name) => (fields[name] ?? null) as InValue);
  return values.every((value, i) => value === row.values?.[i]) ? row : { ...row, values };
};

/** How [wireRow] reads each of a table's fields: its wire name, its column and how it's kept. */
interface WireField {
  readonly name: string;
  readonly column: string;
  readonly as: "json" | "int" | "bool" | "as is";
}

/** Each table's [WireField]s, worked out once: a pull reads every field of every row. */
const WIRE_FIELDS = new Map<SyncTable, readonly WireField[]>(
  SYNC_TABLES.map((table) => [
    table,
    Object.entries(table.fields).map(([name, kind]) => ({
      name,
      column: column(name),
      as:
        table.json?.includes(name) === true
          ? "json"
          : kind === "int" || kind === "int?"
            ? "int"
            : kind === "bool"
              ? "bool"
              : "as is",
    })),
  ]),
);

/** A stored row on the wire; Graveyard tombstones keep their song fields. */
export const wireRow = (
  table: SyncTable,
  row: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> => {
  const out: Record<string, unknown> = { id: row.id };
  if (table.kind === "rows") {
    out.changedAt = Number(row.changed_at);
    out.phoneId = row.phone_id;
    out.deleted = Number(row.deleted) === 1;
    if (
      out.deleted &&
      !(table.name === "playlistEntries" && row.removed_at !== null && row.removed_at !== undefined)
    )
      return out;
  }
  for (const field of WIRE_FIELDS.get(table) ?? []) {
    const value = row[field.column] ?? null;
    if (value === null) out[field.name] = null;
    else if (field.as === "json") out[field.name] = JSON.parse(String(value));
    else if (field.as === "int") out[field.name] = Number(value);
    else if (field.as === "bool") out[field.name] = Number(value) === 1;
    else out[field.name] = value;
  }
  return out;
};

/** Each table's [wireRowSql], worked out at its first pull. */
const WIRE_ROW_SQL = new Map<SyncTable, string>();

/**
 * The SQL expression that gives a stored row of [table] as [wireRow] does, already as JSON text:
 * the database writes each row of a pull page, and the Worker joins them into the answer
 * without decoding a field (#1984).
 */
export const wireRowSql = (table: SyncTable): string => {
  const known = WIRE_ROW_SQL.get(table);
  if (known !== undefined) return known;
  const head = "'id', id";
  const fields = (WIRE_FIELDS.get(table) ?? []).map((field) => {
    if (field.as === "json") return `'${field.name}', json(${field.column})`;
    if (field.as === "bool") {
      return `'${field.name}', json(CASE WHEN ${field.column} IS NULL THEN 'null'
                WHEN ${field.column} = 1 THEN 'true' ELSE 'false' END)`;
    }
    return `'${field.name}', ${field.column}`;
  });
  let sql: string;
  if (table.kind === "rows") {
    const row = `${head}, 'changedAt', changed_at, 'phoneId', phone_id, 'deleted'`;
    const tombstone =
      table.name === "playlistEntries" ? "deleted = 1 AND removed_at IS NULL" : "deleted = 1";
    const live = [`${row}, json(CASE WHEN deleted = 1 THEN 'true' ELSE 'false' END)`, ...fields];
    sql = `CASE WHEN ${tombstone} THEN json_object(${row}, json('true'))
           ELSE json_object(${live.join(", ")}) END`;
  } else sql = `json_object(${[head, ...fields].join(", ")})`;
  WIRE_ROW_SQL.set(table, sql);
  return sql;
};
