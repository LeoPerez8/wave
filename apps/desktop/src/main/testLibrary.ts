// For tests only: a migrated desktop Library file to start from.
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import BetterSqlite3 from "better-sqlite3";
import * as Effect from "effect/Effect";
import * as ManagedRuntime from "effect/ManagedRuntime";
import { libraryLayer } from "./database.ts";

// Migrating a Library costs most of a short test, so a test process migrates one and every test
// starts from a copy of it, as an app opening a Library it already migrated.
let migrated: Promise<string> | undefined;
const template = () =>
  (migrated ??= (async () => {
    const folder = mkdtempSync(join(tmpdir(), "wave-library-template-"));
    process.once("exit", () => rmSync(folder, { recursive: true, force: true }));
    const file = join(folder, "wave.db");
    const runtime = ManagedRuntime.make(libraryLayer(file));
    await runtime.runPromise(Effect.void);
    await runtime.dispose();
    return file;
  })());

/**
 * Writes a migrated Library to `folder/wave.db` and returns its path. Each is an install of its
 * own, as sync tells installs apart: the template's migration drew one phone id, so the copy
 * draws its own and moves the rows stamped with the template's to it.
 */
export const migratedLibraryFile = async (folder: string): Promise<string> => {
  const file = join(folder, "wave.db");
  copyFileSync(await template(), file);
  const client = new BetterSqlite3(file);
  try {
    const { phone_id: old } = client.prepare("SELECT phone_id FROM phone").get() as {
      phone_id: string;
    };
    const fresh = client.prepare("SELECT lower(hex(randomblob(16))) AS id").pluck().get();
    const stamped = client
      .prepare(
        `SELECT m.name FROM sqlite_master m JOIN pragma_table_info(m.name) c
         WHERE m.type = 'table' AND c.name = 'phone_id'`,
      )
      .pluck()
      .all() as string[];
    client.transaction(() => {
      for (const table of stamped) {
        client.prepare(`UPDATE "${table}" SET phone_id = ? WHERE phone_id = ?`).run(fresh, old);
      }
    })();
  } finally {
    client.close();
  }
  return file;
};
