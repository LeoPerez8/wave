// Prepares the canvas's local data (docs/canvas.md › The snapshot): a copy of the desktop app's
// database with this branch's migrations, the wasm files and Inter, in public/canvas/data/, which
// git ignores. Run with `pnpm --filter @wave/mobile canvas:snapshot [--from <path>]`.
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";

import { migrateDatabase } from "@wave/client";
import { configureConnection } from "@wave/client/db/connection";
import { drizzle } from "drizzle-orm/sql-js";
import initSqlJs from "sql.js";

import { snapshotInfo, snapshotSource } from "./plan.ts";

const DATA = join(import.meta.dirname, "..", "..", "public", "canvas", "data");
const require = createRequire(import.meta.url);

/** The weights app.config.ts embeds in the APK (expo-font). */
const INTER = ["300Light", "400Regular", "500Medium", "600SemiBold", "700Bold", "800ExtraBold"];

let source: string;
try {
  source = snapshotSource({
    platform: process.platform,
    env: process.env,
    home: homedir(),
    args: process.argv.slice(2),
  });
} catch (error) {
  console.error((error as Error).message);
  process.exit(2);
}
if (!existsSync(source)) {
  console.error(`No database at ${source}. Open the desktop app once, or pass --from <path>.`);
  process.exit(1);
}

mkdirSync(join(DATA, "fonts"), { recursive: true });

// SQLite's online backup reads a consistent copy even while the desktop app writes.
const copied = join(DATA, "wave.db.backup");
rmSync(copied, { force: true });
const from = new DatabaseSync(source, { readOnly: true });
try {
  await backup(from, copied);
} finally {
  from.close();
}

// The phone's own migrator over the copy, as the app runs it on open. sql.js reads a single file,
// so the copy leaves WAL first.
const rollback = new DatabaseSync(copied);
rollback.exec("PRAGMA journal_mode = DELETE");
rollback.close();
const SQL = await initSqlJs();
const client = new SQL.Database(readFileSync(copied));
try {
  configureConnection((statements) => void client.exec(statements));
  migrateDatabase(drizzle(client));
  // The connection's settings turn WAL on; the canvas loads one file into sql.js.
  client.exec("PRAGMA journal_mode = DELETE");
  for (const stale of ["wave.db-wal", "wave.db-shm"]) rmSync(join(DATA, stale), { force: true });
  writeFileSync(join(DATA, "wave.db"), client.export());
} finally {
  client.close();
  rmSync(copied, { force: true });
}

copyFileSync(require.resolve("sql.js/dist/sql-wasm.wasm"), join(DATA, "sql-wasm.wasm"));
// LoadSkiaWeb loads CanvasKit's full build (paragraphs and fonts).
const skia = createRequire(require.resolve("@shopify/react-native-skia/package.json"));
const canvasKit = dirname(skia.resolve("canvaskit-wasm/package.json"));
copyFileSync(join(canvasKit, "bin", "full", "canvaskit.wasm"), join(DATA, "canvaskit.wasm"));
for (const weight of INTER) {
  const file = `Inter_${weight}.ttf`;
  const font = require.resolve(`@expo-google-fonts/inter/${weight}/${file}`);
  copyFileSync(font, join(DATA, "fonts", file));
}

writeFileSync(join(DATA, "snapshot.json"), snapshotInfo({ copiedAt: new Date(), source }));
console.log(`Copied ${source} to ${DATA}`);
