/**
 * The ordered radio pages' rows (`radioPageCatalog.ts`), in their own SQLite file, one row per
 * radio, read and written through expo-sqlite's asynchronous API so a lookup never waits on the JS
 * thread. Local and unsynced, like the cache they hold.
 */
import { CATALOG_UNSEEN_MS, readRadioPage, writeRadioPage } from "@wave/core";
import { openDatabaseAsync, type SQLiteDatabase } from "expo-sqlite";
import Storage from "expo-sqlite/kv-store";

import { appLog } from "@/log/appLog";

import { createRadioPageCatalog, type RadioPageRows } from "./radioPageCatalog";

const SCHEMA = `
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS radio_pages (
  id TEXT PRIMARY KEY NOT NULL,
  read_at INTEGER NOT NULL,
  count INTEGER NOT NULL,
  page TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS radio_pages_read_at_idx ON radio_pages (read_at);
`;

/** Where every radio's page was kept, as one value, before #1580. */
const OLD_KEY = "candidateCatalog.radioPages";

/**
 * Moves the radios the old single value kept into rows, once, then deletes it. Its size and how
 * long reading it took are logged: before #1580 every lookup paid that read.
 */
const moveOldPages = async (db: SQLiteDatabase): Promise<void> => {
  const started = performance.now();
  const raw = await Storage.getItemAsync(OLD_KEY);
  if (raw === null) return;
  let stored: unknown = [];
  try {
    stored = JSON.parse(raw);
  } catch {
    /* A corrupt cache is empty. */
  }
  appLog(
    "info",
    "WaveRecommendations",
    `Radio page cache: old value ${raw.length} chars read in ${Math.round(performance.now() - started)} ms`,
  );
  const after = Date.now() - CATALOG_UNSEEN_MS;
  await db.withTransactionAsync(async () => {
    // The old value holds newest first: writing oldest first keeps that order in rowids.
    for (const item of Array.isArray(stored) ? [...stored].reverse() : []) {
      if (typeof item?.id !== "string" || typeof item.at !== "number" || item.at <= after) continue;
      const page = readRadioPage(JSON.stringify(item.page ?? null));
      if (page === null) continue;
      const { stored: text, count } = writeRadioPage(page);
      await db.runAsync(
        "INSERT OR REPLACE INTO radio_pages (id, read_at, count, page) VALUES (?, ?, ?, ?)",
        item.id,
        item.at,
        count,
        text,
      );
    }
  });
  await Storage.removeItemAsync(OLD_KEY);
};

let opened: Promise<SQLiteDatabase> | null = null;
const database = (): Promise<SQLiteDatabase> => {
  opened ??= (async () => {
    const db = await openDatabaseAsync("radioPages.db");
    await db.execAsync(SCHEMA);
    await moveOldPages(db).catch(() => Storage.removeItemAsync(OLD_KEY).catch(() => undefined));
    return db;
  })().catch((error: unknown) => {
    opened = null;
    throw error;
  });
  return opened;
};

export const radioPageRows: RadioPageRows = {
  read: async (ids, after) => {
    const db = await database();
    return db.getAllAsync<{ id: string; at: number; page: string }>(
      `SELECT id, read_at AS at, page FROM radio_pages WHERE read_at > ? AND id IN (${ids.map(() => "?").join(", ")})`,
      after,
      ...ids,
    );
  },
  write: async ({ id, at, count, page }) => {
    const db = await database();
    await db.runAsync(
      "INSERT OR REPLACE INTO radio_pages (id, read_at, count, page) VALUES (?, ?, ?, ?)",
      id,
      at,
      count,
      page,
    );
  },
  index: async () => {
    const db = await database();
    return db.getAllAsync<{ id: string; at: number; count: number }>(
      "SELECT id, read_at AS at, count FROM radio_pages ORDER BY read_at DESC, rowid DESC",
    );
  },
  remove: async (ids) => {
    if (ids.length === 0) return;
    const db = await database();
    await db.runAsync(
      `DELETE FROM radio_pages WHERE id IN (${ids.map(() => "?").join(", ")})`,
      ...ids,
    );
  },
};

/** The one radio page cache Home's mixes, the Magic Queue and playlist suggestions share. */
export const radioPages = createRadioPageCatalog(radioPageRows);
