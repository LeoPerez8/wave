// Apart from database.test.ts, whose first test migrates a new Library: each file is a process of
// its own, so the two migrations run side by side instead of one after the other.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import BetterSqlite3 from "better-sqlite3";
import { migratedLibraryFile } from "./testLibrary.ts";

const withFolder = async (run: (folder: string) => Promise<void>): Promise<void> => {
  const folder = mkdtempSync(join(tmpdir(), "wave-desktop-"));
  try {
    await run(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

test("each test Library is an install of its own", async () => {
  await withFolder(async (folder) => {
    const phoneId = (file: string): string => {
      const client = new BetterSqlite3(file, { readonly: true });
      try {
        return (client.prepare("SELECT phone_id FROM phone").get() as { phone_id: string })
          .phone_id;
      } finally {
        client.close();
      }
    };
    mkdirSync(join(folder, "a"));
    mkdirSync(join(folder, "b"));
    const one = await migratedLibraryFile(join(folder, "a"));
    const two = await migratedLibraryFile(join(folder, "b"));
    assert.notEqual(phoneId(one), phoneId(two));
  });
});
