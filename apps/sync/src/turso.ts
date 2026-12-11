/**
 * The Worker's way to the database: Turso's Hrana over HTTP pipeline (`POST /v2/pipeline`), sent
 * with the Worker's own `fetch`. A request to Turso is one `JSON.stringify` and its answer one
 * `response.json()`, both the runtime's, and each row becomes one plain object. The libSQL
 * client did the same work in JavaScript several times over (its own JSON writer, a schema walk
 * of every answer, a property defined per column per row), which was most of a request's CPU
 * (#1984); it stays for the scripts and the tests, which reach a database file.
 *
 * `tursoDatabase` serves the requests, with the libSQL client's `execute`, `batch` and
 * `transaction`; `tursoStatements` serves the hourly maintenance, one statement per request.
 */

/** A value a statement binds: an integer, a float or a string. */
export type StatementValue = string | number;

export interface Statement {
  readonly sql: string;
  readonly args: StatementValue[];
}

/**
 * Runs one statement and gives how many rows it changed. The libSQL `Client` has this shape, so
 * the tests can pass one.
 */
export interface Statements {
  execute(statement: Statement): Promise<{ readonly rowsAffected: number }>;
}

/** Why a statement failed, without the statement or the database's message. */
export class StatementFailed extends Error {}

export interface TursoOptions {
  /** `TURSO_DATABASE_URL`: `libsql://…`, `https://…` or `http://…`. */
  readonly url: string;
  readonly authToken?: string | undefined;
  readonly fetch?: typeof fetch;
}

/** How long Turso gets to answer one statement, so a hung request can't hold the cron run. */
const TIMEOUT_MS = 10_000;

type HranaValue =
  | { readonly type: "integer"; readonly value: string }
  | { readonly type: "float"; readonly value: number }
  | { readonly type: "text"; readonly value: string };

const hranaValue = (value: StatementValue): HranaValue => {
  if (typeof value === "string") return { type: "text", value };
  if (Number.isSafeInteger(value)) return { type: "integer", value: String(value) };
  return { type: "float", value };
};

interface PipelineAnswer {
  readonly results?: readonly {
    readonly type?: unknown;
    readonly response?: { readonly result?: { readonly affected_row_count?: unknown } };
  }[];
}

/** The pipeline endpoint for [url]: Turso's `libsql://` address is served over HTTPS. */
const pipelineUrl = (url: string): string => {
  const base = url.replace(/^libsql:\/\//, "https://").replace(/\/+$/, "");
  return `${base}/v2/pipeline`;
};

export const tursoStatements = (options: TursoOptions): Statements => {
  const fetcher = options.fetch ?? fetch;
  const endpoint = pipelineUrl(options.url);
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (options.authToken) headers["authorization"] = `Bearer ${options.authToken}`;
  return {
    execute: async (statement) => {
      let response: Response;
      try {
        response = await fetcher(endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify({
            baton: null,
            requests: [
              {
                type: "execute",
                stmt: { sql: statement.sql, args: statement.args.map(hranaValue) },
              },
              { type: "close" },
            ],
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch {
        throw new StatementFailed("no answer");
      }
      if (!response.ok) throw new StatementFailed(`HTTP ${response.status}`);
      let answer: PipelineAnswer;
      try {
        answer = (await response.json()) as PipelineAnswer;
      } catch {
        throw new StatementFailed("an answer that isn't JSON");
      }
      const result = answer.results?.[0];
      if (result?.type !== "ok") throw new StatementFailed("an error answer");
      const rowsAffected = result.response?.result?.affected_row_count;
      if (typeof rowsAffected !== "number") throw new StatementFailed("no result");
      return { rowsAffected };
    },
  };
};

/** A value a request's statement binds. */
export type InValue = null | string | number | bigint | boolean;

export interface InStatement {
  readonly sql: string;
  readonly args?: InValue[];
}

/**
 * A row by column name. From `tursoDatabase` a value is a number (an integer or a float), text
 * or null: no table has a blob.
 */
export type Row = Readonly<Record<string, unknown>>;

export interface ResultSet {
  readonly rows: Row[];
  readonly rowsAffected: number;
}

/** `write` takes the database's write lock at once, `read` refuses writes, `deferred` is SQLite's own. */
export type TransactionMode = "write" | "read" | "deferred";

/**
 * A transaction over several requests to the database. A statement that fails leaves it open;
 * `close` without `commit` rolls it back.
 */
export interface Transaction {
  execute(statement: InStatement): Promise<ResultSet>;
  /** Runs [statements] in order, stopping at the first that fails. */
  batch(statements: InStatement[]): Promise<ResultSet[]>;
  commit(): Promise<void>;
  /**
   * Runs [statements] in order and commits, in one request to the database, which ends the
   * transaction. When one fails, the rest don't run and nothing is committed. The libSQL client's
   * transaction, which the tests can pass, has none: `commitWith` in store.ts sends two requests.
   */
  commitWith?(statements: InStatement[]): Promise<ResultSet[]>;
  rollback(): Promise<void>;
  close(): void;
  readonly closed: boolean;
}

/**
 * What the service asks of its database: the part of the libSQL `Client` it uses, so the tests'
 * helpers can pass a client on a database file.
 */
export interface Client {
  execute(statement: InStatement): Promise<ResultSet>;
  /** Runs [statements] in one transaction of [mode] (`deferred` by default): all of them or none. */
  batch(statements: InStatement[], mode?: TransactionMode): Promise<ResultSet[]>;
  transaction(mode: TransactionMode): Promise<Transaction>;
}

/** A statement the database refused, or an answer that isn't one, with SQLite's code when it gave one. */
export class DatabaseError extends Error {
  readonly code: string;
  constructor(message: string, code: string) {
    super(message);
    this.code = code;
  }
}

const BEGIN: Readonly<Record<TransactionMode, string>> = {
  write: "BEGIN IMMEDIATE",
  read: "BEGIN TRANSACTION READONLY",
  deferred: "BEGIN DEFERRED",
};

type HranaArg = HranaValue | { readonly type: "null" };

const hranaArg = (value: InValue): HranaArg => {
  if (value === null) return { type: "null" };
  if (typeof value === "boolean") return { type: "integer", value: value ? "1" : "0" };
  if (typeof value === "bigint") return { type: "integer", value: String(value) };
  return hranaValue(value);
};

interface HranaStmt {
  readonly sql?: string;
  /** A statement the stream already holds (`store_sql`), in place of its text. */
  readonly sql_id?: number;
  readonly args?: HranaArg[];
  readonly want_rows?: boolean;
}

const hranaStmt = (statement: InStatement): HranaStmt => ({
  sql: statement.sql,
  args: (statement.args ?? []).map(hranaArg),
});

/**
 * [statements] for one stream, each text sent once: a text that repeats (a push's upserts) is
 * stored on the stream first and named by its id after, so a batch's size is its values'.
 * [stored] holds the ids the stream already has, and gains the new ones.
 */
const hranaStmts = (
  statements: InStatement[],
  stored: Map<string, number>,
): { readonly stores: unknown[]; readonly stmts: HranaStmt[] } => {
  const stores: unknown[] = [];
  if (statements.length > 1) {
    const seen = new Set<string>();
    for (const { sql } of statements) {
      if (stored.has(sql)) continue;
      if (seen.has(sql)) {
        stored.set(sql, stored.size);
        stores.push({ type: "store_sql", sql_id: stored.size - 1, sql });
      } else seen.add(sql);
    }
  }
  const stmts = statements.map((statement): HranaStmt => {
    const id = stored.get(statement.sql);
    return id === undefined
      ? hranaStmt(statement)
      : { sql_id: id, args: (statement.args ?? []).map(hranaArg) };
  });
  return { stores, stmts };
};

/** A step that runs only when the step [after] ran without an error. */
const stepAfter = (after: number, stmt: HranaStmt) => ({
  condition: { type: "ok", step: after },
  stmt,
});

interface HranaError {
  readonly message?: string;
  readonly code?: string | null;
}

interface HranaCell {
  readonly type: string;
  readonly value?: string | number;
  readonly base64?: string;
}

interface HranaResult {
  readonly cols: readonly { readonly name?: string | null }[];
  readonly rows: readonly (readonly HranaCell[])[];
  readonly affected_row_count: number;
}

interface HranaBatch {
  readonly step_results: readonly (HranaResult | null)[];
  readonly step_errors: readonly (HranaError | null)[];
}

interface HranaAnswer {
  readonly baton?: string | null;
  readonly base_url?: string | null;
  readonly results?: readonly {
    readonly type?: string;
    readonly response?: { readonly result?: unknown };
    readonly error?: HranaError;
  }[];
}

const refused = (error: HranaError | null | undefined): DatabaseError =>
  new DatabaseError(error?.message ?? "the database refused", error?.code ?? "UNKNOWN");

const resultSet = (result: HranaResult): ResultSet => {
  const names = result.cols.map((col) => col.name ?? "");
  // As the libSQL client: of two columns with one name, a row keeps the first.
  const kept = names.flatMap((name, i) => (names.indexOf(name) === i ? [i] : []));
  const rows: Row[] = [];
  for (const cells of result.rows) {
    const row: Record<string, unknown> = {};
    for (const i of kept) {
      const cell = cells[i];
      const name = names[i];
      if (cell === undefined || name === undefined) continue;
      row[name] =
        cell.type === "integer"
          ? Number(cell.value)
          : cell.type === "null"
            ? null
            : (cell.value ?? cell.base64 ?? null);
    }
    rows.push(row);
  }
  return { rows, rowsAffected: result.affected_row_count };
};

/** The [i]th request's result in [answer], or the error the database gave for it. */
const resultAt = (answer: HranaAnswer, i: number): unknown => {
  const result = answer.results?.[i];
  if (result?.type !== "ok") throw refused(result?.error);
  return result.response?.result;
};

/** The result of a batch's step [i]; an error for one that failed or didn't run. */
const stepResult = (batch: HranaBatch, i: number): ResultSet => {
  const error = batch.step_errors[i];
  if (error !== null && error !== undefined) throw refused(error);
  const result = batch.step_results[i];
  if (result === null || result === undefined) {
    throw new DatabaseError("the statement didn't run", "TRANSACTION_CLOSED");
  }
  return resultSet(result);
};

/**
 * The database behind the sync service's requests. `execute` and `batch` are one request to
 * Turso each. A transaction opens with its first statements, sends each later call as one
 * request, and ends with its commit or rollback; nothing is sent for one that ran no statement.
 */
export const tursoDatabase = (options: TursoOptions): Client => {
  const fetcher = options.fetch ?? fetch;
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (options.authToken) headers["authorization"] = `Bearer ${options.authToken}`;

  const send = async (
    endpoint: string,
    baton: string | null,
    requests: unknown[],
  ): Promise<HranaAnswer> => {
    const response = await fetcher(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify({ baton, requests }),
    });
    if (!response.ok) throw new DatabaseError(`HTTP ${response.status}`, "SERVER_ERROR");
    return (await response.json()) as HranaAnswer;
  };
  const start = pipelineUrl(options.url);

  const batch = async (statements: InStatement[], mode: TransactionMode = "deferred") => {
    const { stores, stmts } = hranaStmts(statements, new Map());
    const steps: unknown[] = [{ stmt: { sql: BEGIN[mode], want_rows: false } }];
    for (const stmt of stmts) steps.push(stepAfter(steps.length - 1, stmt));
    const commit = steps.length;
    steps.push(stepAfter(commit - 1, { sql: "COMMIT", want_rows: false }));
    steps.push({
      condition: { type: "not", cond: { type: "ok", step: commit } },
      stmt: { sql: "ROLLBACK", want_rows: false },
    });
    const answer = await send(start, null, [
      ...stores,
      { type: "batch", batch: { steps } },
      { type: "close" },
    ]);
    const result = resultAt(answer, stores.length) as HranaBatch;
    stepResult(result, 0);
    const results = statements.map((_, i) => stepResult(result, i + 1));
    stepResult(result, commit);
    return results;
  };

  const transaction = (mode: TransactionMode): Transaction => {
    let endpoint = start;
    // The stream the transaction runs on, once its first statements opened it.
    let baton: string | null = null;
    let begun = false;
    let closed = false;
    // The statements stored on the stream, by their text.
    const stored = new Map<string, number>();
    const sendOn = async (requests: unknown[]): Promise<HranaAnswer> => {
      const answer = await send(endpoint, baton, requests);
      baton = answer.baton ?? null;
      if (answer.base_url) endpoint = pipelineUrl(answer.base_url);
      return answer;
    };
    /** Ends the stream with [sql], or with nothing; the database rolls back what's uncommitted. */
    const end = async (sql?: string): Promise<void> => {
      closed = true;
      if (!begun) return;
      const requests: unknown[] = [{ type: "close" }];
      if (sql !== undefined) requests.unshift({ type: "execute", stmt: { sql, want_rows: false } });
      const answer = await sendOn(requests);
      if (sql !== undefined) resultAt(answer, 0);
    };
    /**
     * Runs [statements] on the stream, opening the transaction with them when they're its first.
     * With [commit], the same request commits (or rolls back what one that failed left) and
     * closes the stream.
     */
    const run = async (statements: InStatement[], commit = false): Promise<ResultSet[]> => {
      if (closed) throw new DatabaseError("the transaction is closed", "TRANSACTION_CLOSED");
      const { stores, stmts } = hranaStmts(statements, stored);
      const steps: unknown[] = begun ? [] : [{ stmt: { sql: BEGIN[mode], want_rows: false } }];
      const first = steps.length;
      for (const stmt of stmts) {
        steps.push(steps.length === 0 ? { stmt } : stepAfter(steps.length - 1, stmt));
      }
      const committed = steps.length;
      if (commit) {
        const sql = { sql: "COMMIT", want_rows: false };
        steps.push(committed === 0 ? { stmt: sql } : stepAfter(committed - 1, sql));
        steps.push({
          condition: { type: "not", cond: { type: "ok", step: committed } },
          stmt: { sql: "ROLLBACK", want_rows: false },
        });
      }
      const requests: unknown[] = [...stores, { type: "batch", batch: { steps } }];
      if (commit) {
        requests.push({ type: "close" });
        closed = true;
      }
      let result: HranaBatch;
      try {
        const answer = await sendOn(requests);
        result = resultAt(answer, stores.length) as HranaBatch;
        if (!begun) stepResult(result, 0);
      } catch (error) {
        // Nothing began, or the stream is lost: there's no transaction to go on with.
        if (!closed && baton !== null) void sendOn([{ type: "close" }]).catch(() => undefined);
        closed = true;
        throw error;
      }
      begun = true;
      const results = statements.map((_, i) => stepResult(result, first + i));
      if (commit) stepResult(result, committed);
      return results;
    };
    return {
      execute: async (statement) => {
        const [result] = await run([statement]);
        if (result === undefined) throw new DatabaseError("no result", "UNKNOWN");
        return result;
      },
      batch: run,
      commit: async () => {
        if (closed) throw new DatabaseError("the transaction is closed", "TRANSACTION_CLOSED");
        await end("COMMIT");
      },
      commitWith: (statements) => run(statements, true),
      rollback: async () => {
        if (!closed) await end("ROLLBACK");
      },
      close: () => {
        if (!closed) void end().catch(() => undefined);
      },
      get closed() {
        return closed;
      },
    };
  };

  return {
    execute: async (statement) => {
      const answer = await send(start, null, [
        { type: "execute", stmt: hranaStmt(statement) },
        { type: "close" },
      ]);
      return resultSet(resultAt(answer, 0) as HranaResult);
    },
    batch,
    transaction: async (mode) => transaction(mode),
  };
};
