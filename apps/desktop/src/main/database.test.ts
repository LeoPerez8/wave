import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Database } from "@wave/client";
import { libraryCounts } from "@wave/client/db/counts";
import { addTrack, type TestDatabase } from "@wave/client/testing";
import BetterSqlite3 from "better-sqlite3";
import * as Effect from "effect/Effect";
import { libraryLayer } from "./database.ts";
import { migratedLibraryFile } from "./testLibrary.ts";

const withFolder = async (run: (folder: string) => Promise<void>): Promise<void> => {
  const folder = mkdtempSync(join(tmpdir(), "wave-desktop-"));
  try {
    await run(folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
};

const inLibrary = <A>(file: string, use: (db: TestDatabase) => A): Promise<A> =>
  Effect.runPromise(
    Effect.gen(function* () {
      const db = yield* Database;
      return use(db as unknown as TestDatabase);
    }).pipe(Effect.provide(libraryLayer(file))),
  );

test("the desktop opens a new Library file migrated and empty, and keeps its songs", async () => {
  await withFolder(async (folder) => {
    const file = join(folder, "wave.db");
    const empty = await inLibrary(file, (db) => {
      const counts = libraryCounts(db);
      addTrack(db, { title: "Pink Moon", artist: "Nick Drake" });
      addTrack(db, { title: "Place to Be", artist: "Nick Drake" });
      return counts;
    });
    assert.equal(empty.songs, 0);
    assert.equal(empty.playlists, 0);
    assert.ok(existsSync(file));
    const reopened = await inLibrary(file, libraryCounts);
    assert.equal(reopened.songs, 2);
    assert.equal(reopened.artists, 1);
  });
});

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
