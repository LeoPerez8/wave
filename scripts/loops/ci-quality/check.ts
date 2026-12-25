/**
 * Refuses a CI quality PR that does more than add tests (docs/agents/loops.md):
 *   node scripts/loops/ci-quality/check.ts [--base origin/main]
 * Reads the commits of the checkout it is in, or of --root.
 */
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { readChange } from "./change.ts";

const { values } = parseArgs({
  options: {
    base: { type: "string", default: "origin/main" },
    root: { type: "string", default: resolve(import.meta.dirname, "..", "..", "..") },
  },
});
const { added, refused } = readChange(values.root, values.base);
for (const why of refused) console.error(`Refused: ${why}`);
if (refused.length > 0) process.exitCode = 1;
else console.log(`Only adds tests, in ${added.map(({ file }) => file).join(", ")}`);
