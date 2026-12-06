// For tests only: a migrated desktop Library file to start from.
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

/** Writes a migrated Library to `folder/wave.db` and returns its path. */
export const migratedLibraryFile = async (folder: string): Promise<string> => {
  const file = join(folder, "wave.db");
  copyFileSync(await template(), file);
  return file;
};
