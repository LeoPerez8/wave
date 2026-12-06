/**
 * The hourly maintenance's way to the database: each statement is one request to Turso's Hrana
 * over HTTP pipeline (`POST /v2/pipeline`), sent with the Worker's own `fetch`. The cron runs a
 * few one-off writes on a fresh isolate, where the libSQL client's first query costs most of its
 * CPU; this does the same with one `JSON.stringify` and one `response.json()`.
 * Requests keep using the libSQL client.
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
