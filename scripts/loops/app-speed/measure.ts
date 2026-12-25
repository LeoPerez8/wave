/**
 * The app speed loop's measurement (docs/agents/loops.md, The app speed loop): reads the logs
 * phones uploaded and prints the report. It changes nothing.
 *   node scripts/loops/app-speed/measure.ts --inventory   the inventory with today's weights
 */
import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseDefinition } from "../format.ts";
import { readUploads } from "./logs.ts";
import { inventoryOf, speedReport } from "./report.ts";
import { screensOf } from "./screens.ts";
import { summariesIn } from "./summaries.ts";

const measure = async (): Promise<unknown> => {
  const now = Date.now();
  const { coverage, inventory, name } = parseDefinition(
    JSON.parse(readFileSync(resolve(import.meta.dirname, "definition.json"), "utf8")),
  );
  const app = resolve(import.meta.dirname, "../../../apps/mobile/src/app");
  const files = readdirSync(app, { recursive: true, encoding: "utf8" });
  const screens = screensOf(files.filter((file) => file.endsWith(".tsx")));
  const home = process.env["WAVE_LOOPS_DIR"] ?? join(homedir(), ".wave", "loops");
  const uploads = await readUploads(join(home, name, "logs"), coverage.maxAgeDays, now);
  const summaries = summariesIn(uploads, now - coverage.maxAgeDays * 86_400_000);
  return process.argv.includes("--inventory")
    ? inventoryOf(summaries, screens)
    : speedReport({ summaries, screens, inventory, now });
};

console.log(
  JSON.stringify(await measure().catch((error: unknown) => ({ failed: (error as Error).message }))),
);
