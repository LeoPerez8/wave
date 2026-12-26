/**
 * How good the Magic Queue is, from the lines the phones log for each play, discovery and batch
 * (docs/spec.md, App log, Magic Queue plays). It prints totals only and sends nothing. The rates
 * are the recommendations'; the first songs, which the listener usually picked, have their own table.
 * Several logs, one per account, add a row for each, since one listener can carry a total.
 *   node scripts/queue-capture/magic-plays.ts <files from scripts/fetch-logs.sh>
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import {
  magicDiscoveryRates,
  magicGenreCoverageRates,
  magicPlaySummary,
  parseMagicDiscoveryLine,
  parseMagicGenreCoverageLine,
  parseMagicPlayLine,
  parseMagicTurnedDownLine,
  type MagicGenreRates,
  type MagicPlayRates,
} from "../../packages/core/src/index.ts";

const files = process.argv.slice(2);
if (files.length === 0) {
  console.error("usage: node scripts/queue-capture/magic-plays.ts <files from fetch-logs.sh>");
  process.exit(64);
}

const logs = files.map((file) => {
  const lines = readFileSync(file, "utf8").split("\n");
  return { name: basename(file), lines, plays: lines.flatMap((l) => parseMagicPlayLine(l) ?? []) };
});
const lines = logs.flatMap((log) => log.lines);
const plays = logs.flatMap((log) => log.plays);
const { total, byStart, byPlace, byGenreFit, byBesideTag, firstByStart, picks, sessions } =
  magicPlaySummary(plays);
const after = magicDiscoveryRates(lines.flatMap((line) => parseMagicDiscoveryLine(line) ?? []));
const genres = magicGenreCoverageRates(
  lines.flatMap((line) => parseMagicGenreCoverageLine(line) ?? []),
);
const turnedDown = lines.flatMap((line) => parseMagicTurnedDownLine(line) ?? []);

const percent = (rate: number | null): string =>
  rate === null ? "-" : `${Math.round(rate * 100)}%`;
const row = (name: string, ...[count, earlySkip, discovery]: [string, string, string]): void =>
  console.log(
    name.padEnd(28) + count.padStart(7) + earlySkip.padStart(12) + discovery.padStart(11),
  );
const rates = (name: string, of: MagicPlayRates): void =>
  row(name, String(of.plays), percent(of.earlySkip), percent(of.discovery));

const number = (value: number | null): string =>
  value === null ? "-" : String(Math.round(value * 10) / 10);
const table = (title: string, cells: readonly (readonly [name: string, value: string])[]): void => {
  console.log(`\n${title}`);
  for (const [name, value] of cells) console.log(`  ${name}`.padEnd(48) + value.padStart(6));
};

const logged = plays.length > 0 || after.discoveries > 0 || turnedDown.length > 0;
if (!logged && genres.batches === 0) console.log("No Magic Queue plays in this log.");
if (logged) {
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
  if (logs.length > 1) {
    console.log("\nBy log");
    for (const { name, plays: own } of logs) {
      // The account's id starts the name after `wave-log-`: enough of it to tell the logs apart.
      const { total: ownTotal } = magicPlaySummary(own);
      if (ownTotal.plays > 0) rates(`  ${name.replace(/^wave-log-/, "").slice(0, 20)}`, ownTotal);
    }
  }
  if (total.plays > 0)
    table("Recommendations played", [
      ["heard to the end", percent(picks.heardOut)],
      ["new songs", percent(picks.newSongs)],
      ["new songs heard to the end", percent(picks.newHeardOut)],
      ["by a new artist", percent(picks.newArtists)],
      ["disliked while playing", String(picks.disliked)],
    ]);
  if (sessions.sessions > 0)
    table("Sessions", [
      ["sessions", String(sessions.sessions)],
      ["songs not skipped early, median", number(sessions.songs)],
      ["with 3 early skips in a row", percent(sessions.skipRuns)],
      ["artists per 10 songs", number(sessions.artistsPer10)],
    ]);
  if (turnedDown.length > 0)
    table("Turned down before playing", [
      ["removed from Up Next", String(turnedDown.filter((how) => how === "removed").length)],
      ["disliked", String(turnedDown.filter((how) => how === "disliked").length)],
    ]);
  if (after.discoveries > 0)
    table("Seven days after a discovery", [
      ["discoveries", String(after.discoveries)],
      ["played again by choice", percent(after.again)],
      ["starred, in a playlist or downloaded", percent(after.kept)],
      ["disliked", percent(after.disliked)],
    ]);
}
if (genres.batches > 0) {
  const cells = (name: string, of: MagicGenreRates) =>
    [
      [name, String(of.songs)],
      ["without a genre", percent(of.none)],
      ["of those, Last.fm would fill", percent(of.lastFm)],
    ] as const;
  table("Genres of batch candidates (streams only)", [
    ["batches", String(genres.batches)],
    ...cells("candidates", genres.ranked),
    ...cells("songs taken", genres.taken),
  ]);
}
