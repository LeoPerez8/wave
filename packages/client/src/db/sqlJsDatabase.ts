/**
 * An in-memory SQLite (sql.js, compiled to WebAssembly) for plain Node: the store tests, the
 * desktop benches and the reference database a perf run seeds.
 */
import { fillPlaceholders } from "drizzle-orm";
import { drizzle } from "drizzle-orm/sql-js";
import initSqlJs, { type BindParams, type Database } from "sql.js";

import { configureConnection } from "./connection.ts";
import type { LibraryDatabase } from "./database.ts";
import * as schema from "./schema.ts";

interface PreparedQuery {
  readonly query: { readonly sql: string; readonly params: unknown[] };
  get: (values?: Record<string, unknown>) => unknown;
}

/** The part of Drizzle's session a raw read goes through; its types leave the session out. */
interface RawSession {
  prepareQuery: (query: unknown, fields: unknown, ...rest: unknown[]) => PreparedQuery;
}

/**
 * Makes a raw `get` with no row answer `null`, as expo-sqlite does on the phone, in transactions
 * too (they share the session). sql.js's driver answers a row whose every column is `undefined`.
 */
const answerNoRowAsPhone = (client: Database, db: object): void => {
  const { session } = db as { readonly session: RawSession };
  const prepareQuery = session.prepareQuery.bind(session);
  session.prepareQuery = (query, fields, ...rest) => {
    const prepared = prepareQuery(query, fields, ...rest);
    // A query built with Drizzle names its fields, and answers `undefined` on the phone too.
    if (fields !== undefined) return prepared;
    prepared.get = (values = {}) => {
      const statement = client.prepare(prepared.query.sql);
      try {
        statement.bind(fillPlaceholders(prepared.query.params, values) as BindParams);
        return statement.step() ? statement.getAsObject() : null;
      } finally {
        statement.free();
      }
    };
    return prepared;
  };
};

/**
 * Opens a database holding [image], or an empty one, set up as the phone sets up its own
 * connection; not migrated. Its sql.js client is how to export or close it.
 */
export const openSqlJsDatabase = async (image?: Uint8Array) => {
  const SQL = await initSqlJs();
  const client = new SQL.Database(image);
  // As on the phone (cascades only happen with foreign keys on).
  configureConnection((statements) => client.exec(statements));
  const db = drizzle(client, { schema });
  answerNoRowAsPhone(client, db);
  return { client, db: db as LibraryDatabase };
};
