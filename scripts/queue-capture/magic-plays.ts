/**
 * Magic Queue's early-skip and discovery rates, from the lines the phones log for each play
 * (docs/spec.md, App log, Magic Queue plays). It prints totals only and sends nothing. The rates
 * are the recommendations'; the first songs, which the listener usually picked, have their own table.
 *   node scripts/queue-capture/magic-plays.ts <file from scripts/fetch-logs.sh>
 */
import { readFileSync } from "node:fs";
import {
  magicPlaySummary,
  parseMagicPlayLine,
  type MagicPlayRates,
} from "../../packages/core/src/index.ts";

const file = process.argv[2];
if (file === undefined) {
  console.error("usage: node scripts/queue-capture/magic-plays.ts <file from fetch-logs.sh>");
  process.exit(64);
}

const plays = readFileSync(file, "utf8")
  .split("\n")
  .flatMap((line) => parseMagicPlayLine(line) ?? []);
const { total, byStart, byPlace, byGenreFit, byBesideTag, firstByStart } = magicPlaySummary(plays);

const percent = (rate: number | null): string =>
  rate === null ? "-" : `${Math.round(rate * 100)}%`;
const row = (name: string, ...[count, earlySkip, discovery]: [string, string, string]): void =>
  console.log(
    name.padEnd(28) + count.padStart(7) + earlySkip.padStart(12) + discovery.padStart(11),
  );
const rates = (name: string, of: MagicPlayRates): void =>
  row(name, String(of.plays), percent(of.earlySkip), percent(of.discovery));

if (plays.length === 0) console.log("No Magic Queue plays in this log.");
else {
  row("", "plays", "early skip", "discovery");
  rates("Recommendations", total);
  for (const [title, groups] of [
    ["By start", byStart],
    ["By place", byPlace],
    ["By genre fit (batches only)", byGenreFit],
    ["By genre beside the tag (batches only)", byBesideTag],
    ["First song, by start", firstByStart],
  ] as const) {
    if (groups.length === 0) continue;
    console.log(`\n${title}`);
    for (const group of groups) rates(`  ${group.name}`, group);
  }
}
