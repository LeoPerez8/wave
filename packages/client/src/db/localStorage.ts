import { sql } from "drizzle-orm";
import type { LibraryDatabase } from "./database.ts";

const PAGE = 512;
type Usage = { count: number; bytes: number };

/**
 * Only the writer changes tracks. A scan upserts by path (UPDATE on conflict),
 * and a quality replacement deletes a stray and updates the original file.
 * While seeding, account for changes behind the cursor. Later pages will see
 * changes ahead of it. A null cursor means every file is covered.
 */
function startTotals(db: LibraryDatabase) {
  db.transaction((tx) => {
    tx.run(
      sql`CREATE TEMP TABLE IF NOT EXISTS storage_totals AS SELECT 0 AS through, 0 AS count, 0 AS bytes`,
    );
    tx.run(sql`CREATE TEMP TRIGGER IF NOT EXISTS storage_added AFTER INSERT ON main.tracks
      WHEN NEW.path IS NOT NULL BEGIN
        UPDATE storage_totals SET count = count + 1, bytes = bytes + NEW.size_bytes
        WHERE through IS NULL OR NEW.id <= through;
      END`);
    tx.run(sql`CREATE TEMP TRIGGER IF NOT EXISTS storage_removed AFTER DELETE ON main.tracks
      WHEN OLD.path IS NOT NULL BEGIN
        UPDATE storage_totals SET count = count - 1, bytes = bytes - OLD.size_bytes
        WHERE through IS NULL OR OLD.id <= through;
      END`);
    tx.run(sql`CREATE TEMP TRIGGER IF NOT EXISTS storage_changed AFTER UPDATE OF path, size_bytes ON main.tracks
      WHEN OLD.path IS NOT NEW.path OR OLD.size_bytes != NEW.size_bytes BEGIN
        UPDATE storage_totals SET count = count + (NEW.path IS NOT NULL) - (OLD.path IS NOT NULL),
          bytes = bytes + (NEW.path IS NOT NULL) * NEW.size_bytes
                        - (OLD.path IS NOT NULL) * OLD.size_bytes
        WHERE through IS NULL OR NEW.id <= through;
      END`);
  });
}

/** One bounded step on the writer. Concurrent readers share the same progress. */
export function localStoragePage(db: LibraryDatabase): Usage | null {
  if (!db.get(sql`SELECT 1 FROM sqlite_temp_master WHERE name = 'storage_totals'`)) startTotals(db);
  const { through, count, bytes } = db.get<Usage & { through: number | null }>(
    sql`SELECT through, count, bytes FROM storage_totals`,
  )!;
  if (through === null) return { count, bytes };
  const page = db.get<Usage & { last: number; rows: number }>(sql`
    SELECT max(id) AS last, count(*) AS rows, count(path) AS count,
      coalesce(sum(CASE WHEN path IS NOT NULL THEN size_bytes END), 0) AS bytes
    FROM (SELECT id, path, size_bytes FROM tracks WHERE id > ${through} ORDER BY id LIMIT ${PAGE})`)!;
  const next = page.rows < PAGE ? null : page.last;
  const total = { count: count + page.count, bytes: bytes + page.bytes };
  db.run(
    sql`UPDATE storage_totals SET through = ${next}, count = ${total.count}, bytes = ${total.bytes}`,
  );
  return next === null ? total : null;
}
