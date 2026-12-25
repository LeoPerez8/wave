/**
 * Puts what the old watch concluded beside what the loop did, for each day both ran (#2782):
 *   node scripts/loops/backend-speed/compare.ts
 * Prints it and keeps it in side-by-side.json next to the loop's history. It only reads both
 * histories.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseDefinition } from "../format.ts";
import { sideBySide } from "./sideBySide.ts";

const wave = join(homedir(), ".wave");
const kept = join(process.env["WAVE_LOOPS_DIR"] ?? join(wave, "loops"), "backend-speed");
const read = (file: string): string => (existsSync(file) ? readFileSync(file, "utf8") : "");

const definition = parseDefinition(
  JSON.parse(readFileSync(join(import.meta.dirname, "definition.json"), "utf8")),
);
const days = JSON.stringify(
  sideBySide(
    definition,
    read(join(wave, "usage-watch", "history.jsonl")),
    read(join(kept, "history.jsonl")),
  ),
  null,
  2,
);
if (existsSync(kept)) writeFileSync(join(kept, "side-by-side.json"), `${days}\n`);
console.log(days);
