/**
 * Library reads off the JS thread (#1348).
 *
 * Every query module is written against Drizzle's synchronous SQLite API, so a
 * read is a plain function of a `LibraryDatabase`. `replayRead` runs that same
 * function against a database whose statements answer from rows already
 * fetched: the first statement it hasn't seen stops the pass, that statement
 * runs on a separate connection through its asynchronous API (SQLite works on
 * a native thread meanwhile), and the read runs again from the top with one
 * more answer. JS only builds queries and turns rows into values; a read of k
 * statements runs k + 1 short passes. All of a read's statements run inside
 * one transaction on its read connection, so they see one snapshot, as the
 * synchronous read did.
 *
 * Mapping rows into values is most of a large read's JS time (3,000 songs held
 * the thread for seconds when every pass mapped every row again, #1435). So a
 * statement's rows are mapped once per read and kept for the passes after, and
 * a large result is mapped in steps of `REPLAY_STEP_MS` that yield between
 * them: no step of a replay holds the thread long, whatever the read's size.
 * Each pass hands a read its own array, but the row objects are shared across
 * passes, so a replayed read never mutates the rows it reads (none does).
 *
 * A read runs again and again (Home's mix builds read the same 20,000 rows
 * several times a second on the reference phone, #1452), and each of its k
 * statements used to cost a pass that redid everything before it. So a read
 * (the same function) fetches the statements it ran last time before its
 * first pass, and maps their large results in steps: a read whose statements
 * haven't changed runs each of them once, in one pass. A statement that
 * changes on every run (a time in its params) stops being fetched ahead once
 * two runs disagree on it. `sharedReplays` also lets callers that ask for the
 * same read at once share one replay.
 *
 * A read that writes, asks the connection about itself (a PRAGMA), or doesn't
 * settle (its statements change between passes) can't be replayed: it rejects
 * with `NotReplayable` and the caller runs it on the main connection.
 *
 * A background job's read can wait (`ReplayWait`, #1652): before each JS step
 * (a pass, a step of mapping rows, a slice of its working out, and before
 * handing back its value) and before each statement goes out or hands back its
 * rows, it asks its wait, and while that holds (a finger down on a row with a
 * menu) it does none of them, its answers kept. Its connection
 * then counts as parked. No read is tied to a connection until one is free for it
 * (`readConnections`), so a read that doesn't wait (the menu's own, a tap's screen)
 * never sits behind one that does, even one that parks after it asked (#2612).
 */
import * as drizzleOrm from "drizzle-orm";
import {
  Column,
  createTableRelationsHelpers,
  entityKind,
  extractTablesRelationalConfig,
  fillPlaceholders,
  is,
  SQL,
  Subquery,
  type Query,
} from "drizzle-orm";
import {
  BaseSQLiteDatabase,
  SQLitePreparedQuery,
  SQLiteSession,
  SQLiteSyncDialect,
  SQLiteTransaction,
  type SQLiteExecuteMethod,
} from "drizzle-orm/sqlite-core";

import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";

/** A value bound to a statement, as Drizzle hands it to the driver. */
export type ReadParam = string | number | boolean | null | Uint8Array;

/** How a statement's rows come back: as column-keyed objects or as value arrays. */
export type ReadMode = "objects" | "values";

export interface ReadStatement {
  readonly sql: string;
  readonly params: readonly ReadParam[];
  readonly mode: ReadMode;
}

/**
 * One read's statements, run in order inside one transaction. With [wait] (`ReplayWait`), a
 * statement waits for it before it goes to SQLite and again before its rows come back: making
 * a large answer's rows into values is JS work on the JS thread too.
 */
export type ReadSnapshot = (
  statement: ReadStatement,
  wait?: ReplayWait,
) => Promise<readonly unknown[]>;

/**
 * Says the snapshot is parked until [waiting] settles: its read runs nothing meanwhile, so the
 * connection takes other reads elsewhere. Resolves when [waiting] does.
 */
export type ReadPark = (waiting: Promise<void>) => Promise<void>;

const replayPool = Symbol("replayPool");

/** Where replayed reads fetch their rows. */
export interface ReadConnection {
  /** A per-read wrapper still belongs to the underlying pool. */
  readonly [replayPool]?: ReadConnection;
  /** Runs [inSnapshot] in one transaction; [waits] tells whether its read may park (`ReplayWait`). */
  readonly snapshot: <A>(
    inSnapshot: (query: ReadSnapshot, park?: ReadPark) => Promise<A>,
    waits?: () => boolean,
  ) => Promise<A>;
  /** A snapshot still in line no longer waits (`waits`): it may have a connection now. */
  readonly recheck?: () => void;
}

/**
 * What a background job's read asks before each of its JS steps (#1652): null to go on now, or
 * a promise that resolves when it may. A read without one never waits.
 */
export type ReplayWait = () => Promise<void> | null;

/** Waits as [wait] says (parked on [park] when given): only when it holds, else on at once. */
const waitedFor = (wait: ReplayWait | undefined, park?: ReadPark): Promise<void> | null => {
  const held = wait?.() ?? null;
  if (held === null) return null;
  return park === undefined ? held : park(held);
};

/** The part of expo-sqlite's asynchronous connection a read connection uses. */
export interface AsyncSqliteResult<Row> {
  getAllAsync(): Promise<Row[]>;
}
export interface AsyncSqliteStatement {
  executeAsync(params: ReadParam[]): Promise<AsyncSqliteResult<unknown>>;
  executeForRawResultAsync(params: ReadParam[]): Promise<AsyncSqliteResult<unknown[]>>;
  finalizeAsync(): Promise<void>;
}
export interface AsyncSqlite {
  execAsync(statements: string): Promise<void>;
  prepareAsync(sql: string): Promise<AsyncSqliteStatement>;
}

/** Why a read ran on the main connection instead. */
export class NotReplayable extends Error {}

/** A statement the pass hasn't got rows for yet. */
class Miss {
  readonly key: string;
  readonly statement: ReadStatement;
  constructor(key: string, statement: ReadStatement) {
    this.key = key;
    this.statement = statement;
  }
}

/** Passes before a read counts as not settling (its statements keep changing). */
const MAX_PASSES = 512;

/** The longest a step of mapping rows holds the JS thread, in ms (background work's slice). */
export const REPLAY_STEP_MS = 8;

/** Rows a pass maps itself; a statement with more is mapped in steps between passes. */
const MAPPED_IN_PASS = 200;

// Transaction control the replayed read issues itself (Drizzle's `transaction`):
// the whole read already runs inside the snapshot's transaction.
const CONTROL = /^\s*(begin|commit|end|rollback|savepoint|release)\b/i;
// Only these read rows without touching the connection's own state.
const READ = /^\s*(select|with|values)\b/i;
// Functions that answer about this connection rather than the database.
const CONNECTION_STATE = /\b(changes|total_changes|last_insert_rowid)\s*\(/i;

const keyParam = (_key: string, value: unknown): unknown =>
  typeof value === "bigint"
    ? `${value}n`
    : value instanceof Uint8Array
      ? `blob:${Array.from(value).join(",")}`
      : value;

const keyOf = (statement: ReadStatement): string =>
  `${statement.mode}\u0000${statement.sql}\u0000${JSON.stringify(statement.params, keyParam)}`;

interface MappedRows {
  readonly print: Print;
  readonly rows: readonly unknown[];
  /** Mapped ahead of the read's first pass, as the read mapped them last time. */
  readonly ahead?: boolean;
}

/**
 * How a statement's rows were mapped into values (Drizzle's fields, or a read's own decoder,
 * `decodedRows`): what maps them again ahead of a pass.
 */
interface Mapping {
  readonly map: (row: unknown) => unknown;
  readonly print: Print;
}

/** A statement a pass asked for, and how it mapped its rows (none for raw rows). */
interface Asked {
  readonly statement: ReadStatement;
  mapping?: Mapping;
}

/** What a pass answers from: the read's rows so far, and the rows it has mapped. */
interface Pass {
  readonly connection: ReadConnection;
  readonly rows: Map<string, readonly unknown[]>;
  readonly mapped: Map<string, MappedRows>;
  /** Statements whose kept rows this pass already handed out: asked again, it maps afresh. */
  readonly handed: Set<string>;
  /** Every statement this pass got rows for, in the order it asked. */
  readonly asked: Map<string, Asked>;
  /** The read's parts worked out so far (`readPart`), by name. */
  readonly parts: Map<string | object, Part>;
}

/** A part of a read (`readPart`): what it gave, and the statements it asked for. */
interface Part {
  readonly value: unknown;
  readonly asked: readonly (readonly [string, Asked])[];
}

/** The pass running now. Passes are synchronous, so one at a time. */
let current: Pass | null = null;

/** The replay database is shared. Key database-specific caches by the pool behind this pass. */
export const readDatabaseKey = (db: LibraryDatabase): object => current?.connection ?? db;

/** The decoder `decodedRows` hands the raw statement it runs next, in a pass. */
let decoding: ((row: never) => unknown) | null = null;

/** The decoder `decodedValues` hands the raw statement it runs next, in a pass. */
let decodingValues: ((row: never) => unknown) | null = null;

const answer = (sql: string, params: readonly ReadParam[], mode: ReadMode) => {
  if (current === null) throw new NotReplayable("a replayed statement ran outside its pass");
  if (!READ.test(sql) || CONNECTION_STATE.test(sql))
    throw new NotReplayable(`not a plain read: ${sql.slice(0, 40)}`);
  const statement = { sql, params: [...params], mode };
  const key = keyOf(statement);
  const rows = current.rows.get(key);
  if (rows === undefined) throw new Miss(key, statement);
  if (!current.asked.has(key)) current.asked.set(key, { statement });
  return { key, rows };
};

// The replay's Drizzle session, the expo-sqlite driver's (drizzle-orm 0.45) with its
// statements answered from the pass's rows: results are shaped exactly as on the phone's
// main connection. Drizzle's transactions are no-ops here, since the whole read already
// runs inside the snapshot's transaction.
type Row = Record<string, unknown>;
type Fields = Parameters<SQLiteSession<"sync", unknown, Row, never>["prepareQuery"]>[1];
type ResultMapper = (rows: unknown[][]) => unknown;
const { mapResultRow } = drizzleOrm as unknown as {
  mapResultRow: (fields: Fields, row: unknown[], joins: unknown) => unknown;
};

/**
 * What tells two selections' mappings apart: each value's path and decoder, and the joins
 * that null a left-joined table. The same statement mapped with the same print gives the
 * same values, so its mapped rows serve every pass that asks for it that way.
 */
type Print = readonly unknown[];

/** A decoder's identity: a `mapWith(fn)` wraps [fn] anew in each pass, so it's the function. */
const decoderOf = (decoder: { mapFromDriverValue: unknown }): unknown =>
  Object.getPrototypeOf(decoder) === Object.prototype ? decoder.mapFromDriverValue : decoder;

/** A SQL value's decoder, which drizzle keeps off its public type. */
const sqlDecoder = (value: SQL): unknown =>
  decoderOf((value as unknown as { decoder: { mapFromDriverValue: unknown } }).decoder);

const printOf = (fields: Fields, joins: Record<string, boolean> | undefined): Print => {
  const print: unknown[] = [joins === undefined ? "" : JSON.stringify(joins)];
  for (const { path, field } of fields as unknown as readonly {
    path: string[];
    field: unknown;
  }[]) {
    print.push(path.join("\u0000"));
    if (is(field, Column)) print.push(field);
    else if (is(field, SQL)) print.push(sqlDecoder(field));
    else if (is(field, Subquery)) print.push(sqlDecoder(field._.sql));
    else print.push(sqlDecoder((field as SQL.Aliased).sql));
  }
  return print;
};

const samePrint = (a: Print, b: Print): boolean =>
  a.length === b.length && a.every((part, at) => part === b[at]);

/** A statement's rows, too many to map inside a pass: the replay maps them in steps. */
class Unmapped {
  readonly key: string;
  readonly rows: readonly unknown[];
  readonly mapping: Mapping;
  constructor(key: string, rows: readonly unknown[], mapping: Mapping) {
    this.key = key;
    this.rows = rows;
    this.mapping = mapping;
  }
}

/**
 * [key]'s rows ([raw]) as [mapping] makes them, for the pass running now: mapped once per read
 * and kept for the passes after it, and when there are many, mapped in steps between passes.
 */
const mappedRows = (key: string, raw: readonly unknown[], mapping: Mapping): unknown[] => {
  const pass = current!;
  pass.asked.get(key)!.mapping ??= mapping;
  let kept = pass.mapped.get(key);
  // Rows mapped ahead another way than this read maps them now are mapped again, as if new.
  if (kept?.ahead === true && !samePrint(kept.print, mapping.print)) {
    pass.mapped.delete(key);
    kept = undefined;
  }
  const fresh = !pass.handed.has(key);
  pass.handed.add(key);
  if (kept !== undefined && fresh && samePrint(kept.print, mapping.print)) return [...kept.rows];
  // Rows asked for again in one pass, or with another mapping, are mapped here and not kept.
  if (kept === undefined && raw.length > MAPPED_IN_PASS) throw new Unmapped(key, raw, mapping);
  const mapped = raw.map((row) => mapping.map(row));
  if (kept === undefined) pass.mapped.set(key, { print: mapping.print, rows: mapped });
  return [...mapped];
};

class ReplayPreparedQuery extends SQLitePreparedQuery<{
  type: "sync";
  run: void;
  all: unknown;
  get: unknown;
  values: unknown;
  execute: unknown;
}> {
  static override readonly [entityKind]: string = "WaveReplayPreparedQuery";
  /** Drizzle sets this after construction. Read through a cast: Metro's Babel rejects `declare` fields. */
  private joins(): Record<string, boolean> | undefined {
    return (this as unknown as { joinsNotNullableMap?: Record<string, boolean> })
      .joinsNotNullableMap;
  }
  private readonly fields: Fields;
  private readonly arrayMode: boolean;
  private readonly customResultMapper: ResultMapper | undefined;

  constructor(
    query: Query,
    fields: Fields,
    executeMethod: SQLiteExecuteMethod,
    arrayMode: boolean,
    customResultMapper: ResultMapper | undefined,
  ) {
    super("sync", executeMethod, query);
    this.fields = fields;
    this.arrayMode = arrayMode;
    this.customResultMapper = customResultMapper;
  }

  private params(placeholderValues?: Record<string, unknown>): ReadParam[] {
    return fillPlaceholders(this.query.params, placeholderValues ?? {}) as ReadParam[];
  }

  override run(placeholderValues?: Record<string, unknown>): void {
    if (CONTROL.test(this.query.sql)) return;
    answer(this.query.sql, this.params(placeholderValues), "objects");
  }

  override all(placeholderValues?: Record<string, unknown>): unknown {
    const { fields, customResultMapper } = this;
    if (!fields && !customResultMapper) {
      const decode = decoding;
      decoding = null;
      const { key, rows } = answer(this.query.sql, this.params(placeholderValues), "objects");
      if (decode === null) return [...rows];
      return mappedRows(key, rows, { map: decode as (row: unknown) => unknown, print: [decode] });
    }
    if (customResultMapper) return customResultMapper(this.values(placeholderValues));
    const { key, rows } = answer(this.query.sql, this.params(placeholderValues), "values");
    const joins = this.joins();
    return mappedRows(key, rows, {
      map: (row) => mapResultRow(fields, row as unknown[], joins),
      print: printOf(fields, joins),
    });
  }

  override get(placeholderValues?: Record<string, unknown>): unknown {
    const { fields, customResultMapper } = this;
    if (!fields && !customResultMapper)
      return answer(this.query.sql, this.params(placeholderValues), "objects").rows[0] ?? null;
    const row = this.values(placeholderValues)[0];
    if (!row) return undefined;
    if (customResultMapper) return customResultMapper([row]);
    return mapResultRow(fields, row, this.joins());
  }

  override values(placeholderValues?: Record<string, unknown>): unknown[][] {
    const decode = decodingValues;
    decodingValues = null;
    const { key, rows } = answer(this.query.sql, this.params(placeholderValues), "values");
    if (decode === null) return [...rows] as unknown[][];
    return mappedRows(key, rows, {
      map: decode as (row: unknown) => unknown,
      print: [decode],
    }) as unknown[][];
  }

  /** @internal */
  isResponseInArrayMode(): boolean {
    return this.arrayMode;
  }
}

class ReplayTransaction extends SQLiteTransaction<"sync", unknown, Row, never> {
  static override readonly [entityKind]: string = "WaveReplayTransaction";
  // A nested transaction is a savepoint on the phone; a read has nothing to roll back.
  override transaction<T>(transaction: (tx: ReplayTransaction) => T): T {
    return transaction(this);
  }
}

class ReplaySession extends SQLiteSession<"sync", unknown, Row, never> {
  static override readonly [entityKind]: string = "WaveReplaySession";
  private readonly replayDialect: SQLiteSyncDialect;
  private readonly schemaConfig: unknown;
  constructor(dialect: SQLiteSyncDialect, schemaConfig: unknown) {
    super(dialect);
    this.replayDialect = dialect;
    this.schemaConfig = schemaConfig;
  }
  override prepareQuery(
    query: Query,
    fields: Fields,
    executeMethod: SQLiteExecuteMethod,
    isResponseInArrayMode: boolean,
    customResultMapper?: ResultMapper,
  ) {
    return new ReplayPreparedQuery(
      query,
      fields,
      executeMethod,
      isResponseInArrayMode,
      customResultMapper,
    ) as never;
  }
  override transaction<T>(transaction: (tx: ReplayTransaction) => T): T {
    return transaction(
      new ReplayTransaction("sync", this.replayDialect, this, this.schemaConfig as never),
    );
  }
}

let replayDatabase: LibraryDatabase | null = null;
/** One Drizzle database for every pass: building its schema map is the costly part. */
const replayDb = (): LibraryDatabase => {
  if (replayDatabase !== null) return replayDatabase;
  const dialect = new SQLiteSyncDialect();
  const tables = extractTablesRelationalConfig(schema, createTableRelationsHelpers);
  const schemaConfig = {
    fullSchema: schema,
    schema: tables.tables,
    tableNamesMap: tables.tableNamesMap,
  };
  replayDatabase = new BaseSQLiteDatabase(
    "sync",
    dialect,
    new ReplaySession(dialect, schemaConfig) as never,
    schemaConfig as never,
  ) as unknown as LibraryDatabase;
  return replayDatabase;
};

/** The replay's own signal under [error], which Drizzle may have wrapped (its `run`). */
const replayReason = (error: unknown): Miss | Unmapped | BatchBreak | NotReplayable | null => {
  for (let at = error, depth = 0; at instanceof Object && depth < 8; depth++) {
    if (
      at instanceof BatchBreak ||
      at instanceof Miss ||
      at instanceof Unmapped ||
      at instanceof NotReplayable
    )
      return at;
    at = (at as { cause?: unknown }).cause;
  }
  return null;
};

export interface ReplayedRead<A> {
  readonly value: A;
  /** The JS thread's time in the read's passes, in ms: building queries and mapping rows. */
  readonly heldMs: number;
  /** How many statements went to the read connection. */
  readonly statements: number;
}

/**
 * Runs a replay step: as it is, unless the app names it (`runReplayPassesWith`). [name] is the
 * step's own name, if its caller gave one (`replayRead`, `finishReplaySteps`).
 */
type ReplayRunner = <B>(run: () => B, name?: string) => B;
let replayPass: ReplayRunner = (run) => run();

/** One final JS pass on a completed snapshot, with no connection to acquire. */
export const finishReplaySnapshot = async <A>(
  run: () => A,
  now: () => number,
  name: string,
  wait?: ReplayWait,
): Promise<ReplayedRead<A>> => {
  const waiting = waitedFor(wait);
  if (waiting !== null) await waiting;
  const start = now();
  const value = replayPass(run, name);
  return { value, heldMs: now() - start, statements: 0 };
};

/**
 * Runs each replay step (a pass, a step of mapping rows, or a slice of a read's working out)
 * through [runner], which the app uses to name the JS thread's block after the read's last
 * answer arrives (#1359): with the name the step's caller gave, if any (#1451).
 */
export const runReplayPassesWith = (runner: ReplayRunner): void => {
  replayPass = runner;
};

/**
 * [query]'s rows (a raw statement, `db.all`), each as [decode] makes it. A replayed read
 * decodes a statement's rows once and keeps them for its passes after, as it keeps mapped
 * rows, and decodes many in steps between passes (#1452): pass a function made once (a
 * module's), not one made per call, so a read run again decodes ahead what it decoded last
 * time. [decode] mustn't change what it's given, and its caller mustn't change what it gets:
 * the values are shared by every pass of the read.
 */
export const decodedRows = <Row, A>(
  db: LibraryDatabase,
  query: SQL,
  decode: (row: Row) => A,
): A[] => {
  if (current === null) return db.all<Row>(query).map((row) => decode(row));
  decoding = decode;
  try {
    return db.all<A>(query);
  } finally {
    decoding = null;
  }
};

/**
 * [query]'s rows as value arrays, in its select list's order, each as [decode] makes it: as
 * `decodedRows`, without the driver first making an object of every row. For a large read
 * whose rows [decode] builds anyway (the song list's, `songRows`). The same rules hold:
 * [decode] made once, and neither it nor its caller changes what it's given.
 */
export const decodedValues = <A>(
  db: LibraryDatabase,
  query: SQL,
  decode: (row: readonly unknown[]) => A,
): A[] => {
  if (current === null) return db.values<unknown[]>(query).map((row) => decode(row));
  decodingValues = decode;
  try {
    return db.values<A & unknown[]>(query);
  } finally {
    decodingValues = null;
  }
};

/**
 * [run]'s value, worked out once per replay: a part of a read that asks for several statements in
 * turn, each made from the last one's rows. The passes after the one that finished the part take
 * its value, so none of them does its work again; a Recap's plays went over the same thousands of
 * songs in every pass. [name] tells the read's parts apart. The value is shared by the passes, so
 * the read mustn't change it. Outside a replay it's just [run].
 */
export const readPart = <A>(name: string | object, run: () => A): A => {
  const pass = current;
  if (pass === null) return run();
  const kept = pass.parts.get(name);
  if (kept !== undefined) {
    for (const [key, asked] of kept.asked) {
      pass.asked.set(key, asked);
      pass.handed.add(key);
    }
    return kept.value as A;
  }
  const before = new Set(pass.asked.keys());
  const value = run();
  pass.parts.set(name, { value, asked: [...pass.asked].filter(([key]) => !before.has(key)) });
  return value;
};

class BatchBreak extends Error {}

/**
 * Run raw single-row queries for a snapshot keyed by object identity. Keep the pending
 * query across a miss and advance only after its answer. Even identical batches
 * or a learned plan (no misses) must give the thread up between batches.
 * Use the same object on every pass and a distinct object for each set of queries.
 */
export const readBatches = <Row, A>(
  db: LibraryDatabase,
  input: object,
  batches: () => Generator<SQL, A, Row>,
): A => {
  const resume = readPart(input, () => {
    const steps = batches();
    const asked = new Map<string, Asked>();
    let pending: SQL | undefined;
    let row: Row;
    let done: IteratorReturnResult<A> | undefined;
    return () => {
      const pass = current;
      // Accumulate this fold's statements without walking the prefix on each miss.
      if (pass) current = { ...pass, asked };
      try {
        while (!done) {
          const retry = pending !== undefined;
          if (!pending) {
            const step = steps.next(row!);
            if (step.done) {
              done = step;
              break;
            }
            pending = step.value;
          }
          row = db.get<Row>(pending)!;
          pending = undefined;
          // A miss already gave up the thread. A prefetched answer didn't.
          if (pass && !retry) throw new BatchBreak();
        }
      } finally {
        current = pass;
      }
      if (pass) {
        for (const [key, query] of asked) {
          pass.asked.set(key, query);
          pass.handed.add(key);
        }
      }
      return done.value;
    };
  });
  return resume();
};

/** Gives the JS thread up between steps of mapping rows: a new task, so frames and touches go first. */
let yieldReplay: () => Promise<void> = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Yields between steps of mapping rows with [yielder] instead of a new task (tests). */
export const yieldReplaysWith = (yielder: () => Promise<void>): void => {
  yieldReplay = yielder;
};

/** Maps [rows] in steps of `REPLAY_STEP_MS` at most, yielding between them, each after [wait]. */
const mapInSteps = async (
  rows: readonly unknown[],
  { map }: Mapping,
  now: () => number,
  wait?: ReplayWait,
  park?: ReadPark,
  name?: string,
) => {
  const out: unknown[] = [];
  let heldMs = 0;
  while (out.length < rows.length) {
    const waiting = waitedFor(wait, park);
    if (waiting !== null) await waiting;
    const start = now();
    replayPass(() => {
      do out.push(map(rows[out.length]));
      while (out.length < rows.length && now() - start < REPLAY_STEP_MS);
    }, name);
    heldMs += now() - start;
    if (out.length < rows.length) await yieldReplay();
  }
  return { rows: out, heldMs };
};

/**
 * Runs [steps] (a read's working out, built as Core's steps) in slices of
 * `REPLAY_STEP_MS` at most, as replay steps, yielding between them, so the
 * work after a replayed read holds the thread no longer than its mapping.
 * Gives the value and the JS thread's time in the slices. With [wait], each
 * slice, and the hand-back of the value, waits for it first (`ReplayWait`).
 */
export const finishReplaySteps = async <A>(
  steps: Generator<void, A>,
  now: () => number,
  name?: string,
  wait?: ReplayWait,
): Promise<{ readonly value: A; readonly heldMs: number }> => {
  let heldMs = 0;
  for (;;) {
    const before = waitedFor(wait);
    if (before !== null) await before;
    const start = now();
    const next = replayPass(() => {
      let step = steps.next();
      while (!step.done && now() - start < REPLAY_STEP_MS) step = steps.next();
      return step;
    }, name);
    heldMs += now() - start;
    // The caller's work after it starts a task of its own, not one the last slice is blamed for.
    await yieldReplay();
    if (!next.done) continue;
    // The caller's work waits too: it runs in the task the value comes back in.
    const after = waitedFor(wait);
    if (after !== null) await after;
    return { value: next.value, heldMs };
  }
};

/** What a read fetches before its first pass: what it asked for last time, and before that. */
interface Plan {
  /** The statements the read's last run asked for. */
  readonly last: ReadonlySet<string>;
  /** Those its last two runs both asked for (all of them after its first): fetched ahead. */
  readonly ahead: readonly (readonly [string, Asked])[];
}

/** Each read's plan, by its function: a read made for one call (its own params) has none. */
const plans = new WeakMap<object, Plan>();

/** Keeps what [read]'s run just [asked] for as its next plan. */
const learn = (read: object, asked: ReadonlyMap<string, Asked>): void => {
  const before = plans.get(read);
  plans.set(read, {
    last: new Set(asked.keys()),
    ahead: [...asked].filter(([key]) => before === undefined || before.last.has(key)),
  });
};

/**
 * Runs [read] with its statements on [connection], as described at the top; with [wait], each of
 * its JS steps waits for it first, and [name] names those steps (`runReplayPassesWith`).
 */
export const replayRead = <A>(
  connection: ReadConnection,
  read: (db: LibraryDatabase) => A,
  now: () => number,
  wait?: ReplayWait,
  name?: string,
): Promise<ReplayedRead<A>> =>
  connection.snapshot(
    async (query, park) => {
      const pool = connection[replayPool] ?? connection;
      const rows = new Map<string, readonly unknown[]>();
      const mapped = new Map<string, MappedRows>();
      const parts = new Map<string | object, Part>();
      let heldMs = 0;
      for (const [key, { statement, mapping }] of plans.get(read)?.ahead ?? []) {
        // A statement fetched ahead that fails is left to the pass that asks for it, if any.
        const fetched = await query(statement, wait).catch(() => null);
        if (fetched === null) continue;
        rows.set(key, fetched);
        if (mapping === undefined || fetched.length <= MAPPED_IN_PASS) continue;
        const done = await mapInSteps(fetched, mapping, now, wait, park, name);
        heldMs += done.heldMs;
        mapped.set(key, { print: mapping.print, rows: done.rows, ahead: true });
      }
      for (let pass = 0; pass < MAX_PASSES; pass++) {
        // A pass runs in the task its last answer arrived in, and the caller's code after the last
        // pass in that task too: a read that waits waits here, before either.
        const waiting = waitedFor(wait, park);
        if (waiting !== null) await waiting;
        const start = now();
        let stopped: Miss | Unmapped | BatchBreak;
        const asked = new Map<string, Asked>();
        current = { connection: pool, rows, mapped, handed: new Set(), asked, parts };
        try {
          const value = replayPass(() => read(replayDb()), name);
          learn(read, asked);
          return { value, heldMs: heldMs + now() - start, statements: asked.size };
        } catch (error) {
          const reason = replayReason(error);
          if (reason === null) throw error;
          if (reason instanceof NotReplayable) throw reason;
          stopped = reason;
        } finally {
          current = null;
          heldMs += now() - start;
        }
        if (stopped instanceof BatchBreak) await yieldReplay();
        else if (stopped instanceof Miss)
          rows.set(stopped.key, await query(stopped.statement, wait));
        else {
          const done = await mapInSteps(stopped.rows, stopped.mapping, now, wait, park, name);
          heldMs += done.heldMs;
          mapped.set(stopped.key, { print: stopped.mapping.print, rows: done.rows });
        }
      }
      throw new NotReplayable(`a read didn't settle in ${MAX_PASSES} passes`);
    },
    () => wait !== undefined,
  );

/**
 * Replays reads on [connection] (`replayRead`), and lets callers that ask for the same read
 * (the same function) at once share one replay. A caller joins a replay under way only until
 * that replay begins reading: its snapshot then starts after the caller asked, so it holds
 * every write the caller made before asking (writes run on the main connection, on the JS
 * thread, and finish before the call returns). Each caller gets its own copy of an array
 * result (the rows in it are shared, and no read's caller changes them); only the caller
 * whose replay ran is told the JS time it held. A shared replay waits (`ReplayWait`) only when
 * every caller's read waits: one that doesn't (a screen's) isn't held for a background job's.
 * Its steps go by the name the caller that started it gave.
 */
export const sharedReplays = (connection: ReadConnection, now: () => number) => {
  interface UnderWay {
    readonly replay: Promise<ReplayedRead<unknown>>;
    callers: number;
    /** The callers' wait, while every one of them waits; undefined once one doesn't. */
    wait: ReplayWait | undefined;
  }
  const joinable = new Map<object, UnderWay>();
  // Copies are taken as the replay settles, before any caller's code runs on the result.
  const own = <A>(entry: UnderWay, replayed: ReplayedRead<A>, ran: boolean): ReplayedRead<A> => {
    const value =
      entry.callers > 1 && Array.isArray(replayed.value)
        ? ([...replayed.value] as A)
        : replayed.value;
    return ran ? { ...replayed, value } : { value, heldMs: 0, statements: 0 };
  };
  return <A>(
    read: (db: LibraryDatabase) => A,
    wait?: ReplayWait,
    name?: string,
  ): Promise<ReplayedRead<A>> => {
    const running = joinable.get(read);
    if (running !== undefined) {
      running.callers++;
      if (wait === undefined && running.wait !== undefined) {
        running.wait = undefined;
        connection.recheck?.();
      }
      return running.replay.then((replayed) => own(running, replayed as ReplayedRead<A>, false));
    }
    let entry: UnderWay | undefined;
    // From its first statement on, it takes no one else: the next ask replays the read again.
    const close = () => {
      if (entry !== undefined && joinable.get(read) === entry) joinable.delete(read);
    };
    const replay = replayRead(
      {
        [replayPool]: connection,
        snapshot: (inSnapshot) =>
          connection.snapshot(
            (query, park) => (close(), inSnapshot(query, park)),
            () => (entry === undefined ? wait : entry.wait) !== undefined,
          ),
      },
      read,
      now,
      wait === undefined ? undefined : () => entry?.wait?.() ?? null,
      name,
    );
    entry = { replay, callers: 1, wait };
    joinable.set(read, entry);
    replay.then(close, close);
    return replay.then((replayed) => own(entry!, replayed, true));
  };
};

/** Statements kept prepared per connection. */
const STATEMENTS_KEPT = 64;

/**
 * One connection, one snapshot at a time (`readConnections` hands it the next); it opens on its
 * first read. Calls [onPark] when its snapshot parks.
 */
const lane = (open: () => Promise<AsyncSqlite>, onPark: () => void) => {
  let opened: Promise<AsyncSqlite> | null = null;
  let busy = false;
  /** Waits the running snapshot is parked on. */
  let parked = 0;
  const park: ReadPark = (held) => {
    parked++;
    onPark();
    return held.finally(() => {
      parked--;
    });
  };
  const statements = new Map<string, Promise<AsyncSqliteStatement>>();

  const prepared = (db: AsyncSqlite, sql: string) => {
    const kept = statements.get(sql);
    if (kept !== undefined) {
      statements.delete(sql);
      statements.set(sql, kept);
      return kept;
    }
    const made = db.prepareAsync(sql);
    // A statement that failed to prepare isn't kept: the next read prepares it again.
    made.catch(() => statements.delete(sql));
    statements.set(sql, made);
    if (statements.size > STATEMENTS_KEPT) {
      const [oldest, statement] = statements.entries().next().value!;
      statements.delete(oldest);
      // Only one snapshot runs at a time and each statement was read to its end.
      void statement.then((s) => s.finalizeAsync()).catch(() => {});
    }
    return made;
  };

  const run = async <A>(
    inSnapshot: (query: ReadSnapshot, park?: ReadPark) => Promise<A>,
  ): Promise<A> => {
    opened ??= open().catch((error: unknown) => {
      opened = null;
      throw error;
    });
    const db = await opened;
    await db.execAsync("BEGIN");
    let result: A;
    try {
      result = await inSnapshot(async ({ sql, params, mode }, wait) => {
        const before = waitedFor(wait, park);
        if (before !== null) await before;
        const statement = await prepared(db, sql);
        const executed =
          mode === "values"
            ? await statement.executeForRawResultAsync([...params])
            : await statement.executeAsync([...params]);
        // The rows come back made into JS values, on the JS thread: not while the read waits.
        const rows = waitedFor(wait, park);
        if (rows !== null) await rows;
        return executed.getAllAsync();
      }, park);
    } catch (error) {
      await db.execAsync("ROLLBACK").catch(() => {});
      throw error;
    }
    await db.execAsync("COMMIT");
    return result;
  };

  return {
    get busy() {
      return busy;
    },
    get parked() {
      return parked > 0;
    },
    snapshot: async <A>(
      inSnapshot: (query: ReadSnapshot, park?: ReadPark) => Promise<A>,
    ): Promise<A> => {
      busy = true;
      try {
        return await run(inSnapshot);
      } finally {
        busy = false;
      }
    },
  };
};

/** Read connections opened past [size] when all of those are parked (#1652), at most. */
const SPARE_CONNECTIONS = 2;

/**
 * [size] read connections, each opened by [open] on first use. Reads wait in one line, in the
 * order they asked, and each takes the first connection free for it, so a long read doesn't hold
 * up the rest. When all [size] are parked (`ReadPark`) and the spares busy, another spare opens,
 * up to `SPARE_CONNECTIONS` of them, and stays. Only reads that never park take a spare: whatever the
 * jobs do, a read that doesn't wait has a connection to run on or to wait a turn for (#2612).
 */
export const readConnections = (open: () => Promise<AsyncSqlite>, size = 2): ReadConnection => {
  type Lane = ReturnType<typeof lane>;
  const line: { readonly waits: () => boolean; readonly start: (on: Lane) => void }[] = [];
  const freeFor = (waits: boolean): Lane | undefined => {
    const free = lanes.find((candidate, at) => !candidate.busy && (at < size || !waits));
    if (free !== undefined || waits || lanes.length >= size + SPARE_CONNECTIONS) return free;
    // A spare on a long read isn't parked: it doesn't stand for the ones the jobs hold.
    if (!lanes.slice(0, size).every((candidate) => candidate.parked)) return undefined;
    const spare = lane(open, next);
    lanes.push(spare);
    return spare;
  };
  const next = (): void => {
    for (let at = 0; at < line.length;) {
      const { waits, start } = line[at]!;
      const free = freeFor(waits());
      if (free === undefined) {
        at++;
        continue;
      }
      line.splice(at, 1);
      start(free);
    }
  };
  const lanes: Lane[] = Array.from({ length: size }, () => lane(open, next));
  return {
    snapshot: (inSnapshot, waits = () => false) =>
      new Promise((resolve, reject) => {
        line.push({
          waits,
          start: (on) => void on.snapshot(inSnapshot).then(resolve, reject).finally(next),
        });
        next();
      }),
    recheck: next,
  };
};

/** Settings for a read connection: it never writes, and keeps a smaller page cache. */
export const READ_CONNECTION_SETTINGS = [
  "PRAGMA query_only = ON",
  "PRAGMA temp_store = MEMORY",
  "PRAGMA cache_size = -4096",
  "PRAGMA mmap_size = 67108864",
]
  .map((statement) => `${statement};`)
  .join(" ");
