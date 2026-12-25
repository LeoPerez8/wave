/**
 * Every loop's last seven nights, as JSON for the weekly summary (docs/agents/loops.md):
 *   node scripts/loops/weekly.ts
 * A loop is any folder here with a definition.json, so a new one is in it by itself. It reads what
 * the rounds kept and changes nothing. What it prints is private.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseDefinition } from "./format.ts";
import { readAttempts, readHistory, stopSwitchOn } from "./records.ts";
import { weekOf } from "./week.ts";

const folder = import.meta.dirname;
const now = new Date().toISOString();
const loops = readdirSync(folder)
  .map((name) => ({ name, file: join(folder, name, "definition.json") }))
  .filter(({ file }) => existsSync(file))
  .map(({ name, file }) => {
    // One loop that can't be read doesn't hide the others.
    try {
      const definition = parseDefinition(JSON.parse(readFileSync(file, "utf8")));
      const { attempts, merged } = readAttempts(definition);
      return weekOf({ definition, history: readHistory(definition.name), attempts, merged, now });
    } catch (error) {
      return { loop: name, failed: (error as Error).message };
    }
  });
console.log(JSON.stringify({ now, stopSwitchOn: stopSwitchOn(), loops }, null, 2));
