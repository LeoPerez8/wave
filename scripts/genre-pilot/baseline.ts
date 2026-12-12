// Freezes the genre pilot's sample and reports where its genres stand today (#2082).
//   node scripts/genre-pilot/baseline.ts
// Reads WAVE_GENRE_PILOT_DIR (default ~/.wave/genre-pilot) and writes only there. Core decides;
// this file reads and writes. See README.md.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  GENRE_PILOT_RULES_VERSION,
  frozenGenrePilotRows,
  genrePilotBaseline,
  genrePilotCopies,
  type GenrePilotBaseline,
  type PilotCopy,
} from "../../packages/core/src/index.ts";

const LIBRARY = "library.json";
const FROZEN = "frozen-sample.json";
const REPORT_JSON = "baseline-report.json";
const REPORT_MD = "baseline-report.md";
const COLUMNS = ["videoId", "title", "credit", "album", "durationMs", "genre"];

const sha256 = (bytes: Buffer): string => createHash("sha256").update(bytes).digest("hex");

const fail = (message: string): never => {
  process.stderr.write(`${message}\n`);
  process.exit(1);
};

/** The frozen file: one copy per line, so two freezes compare line by line. */
const frozenText = (copies: readonly PilotCopy[], librarySha256: string, skipped: number): string =>
  [
    "{",
    `"frozenWith":${JSON.stringify(GENRE_PILOT_RULES_VERSION)},`,
    `"source":${JSON.stringify({ file: LIBRARY, sha256: librarySha256, skippedRows: skipped })},`,
    `"columns":${JSON.stringify(COLUMNS)},`,
    `"rows":[`,
    frozenGenrePilotRows(copies)
      .map((row) => JSON.stringify(row))
      .join(",\n"),
    "]}",
    "",
  ].join("\n");

/** The frozen sample's copies: the existing frozen file's, else a new freeze of library.json. */
const frozenSample = (dir: string): { copies: PilotCopy[]; sha256: string; created: boolean } => {
  const frozenPath = join(dir, FROZEN);
  let created = false;
  if (!existsSync(frozenPath)) {
    const libraryPath = join(dir, LIBRARY);
    if (!existsSync(libraryPath)) fail(`No ${FROZEN} or ${LIBRARY} in ${dir}.`);
    const bytes = readFileSync(libraryPath);
    const read = genrePilotCopies(JSON.parse(bytes.toString("utf8")));
    if (read === null) fail(`${LIBRARY} isn't a list of rows.`);
    writeFileSync(frozenPath, frozenText(read!.copies, sha256(bytes), read!.skipped));
    if (sha256(readFileSync(libraryPath)) !== sha256(bytes))
      fail(`${LIBRARY} changed during the run.`);
    created = true;
  }
  const bytes = readFileSync(frozenPath);
  const frozen = JSON.parse(bytes.toString("utf8")) as { rows?: unknown };
  const read = genrePilotCopies(frozen.rows);
  if (read === null || read.skipped > 0) fail(`${FROZEN} is damaged: freeze it again.`);
  return { copies: read!.copies, sha256: sha256(bytes), created };
};

const percent = (part: number, whole: number): string =>
  whole === 0 ? "n/a" : `${((part / whole) * 100).toFixed(1)}%`;

const totals = (b: GenrePilotBaseline) => ({
  inputCopies: b.inputCopies,
  identifiedRecordings: b.identifiedRecordings,
  unresolvedIdentities: b.unresolvedIdentities,
  unresolvedCopies: b.unresolvedCopies,
  identifiedWithGenre: b.identifiedWithGenre,
  identifiedMissingGenre: b.identifiedMissingGenre,
});

const markdown = (b: GenrePilotBaseline, frozenSha256: string): string =>
  [
    "# Genre pilot baseline",
    "",
    `Rules ${b.rulesVersion}. Frozen sample \`${FROZEN}\`, SHA-256 \`${frozenSha256}\`.`,
    "",
    "| Count | Value |",
    "| --- | ---: |",
    `| Input copies | ${b.inputCopies} |`,
    `| Distinct identified recordings | ${b.identifiedRecordings} |`,
    `| Unresolved identities | ${b.unresolvedIdentities} (${b.unresolvedCopies} copies) |`,
    `| Identified recordings with a genre | ${b.identifiedWithGenre} |`,
    `| Identified recordings missing a genre | ${b.identifiedMissingGenre} (${percent(b.identifiedMissingGenre, b.identifiedRecordings)} of ${b.identifiedRecordings}) |`,
    "",
    b.identifiedMissingGenre === 0
      ? "No identified recording is missing a genre: the sample has no gaps to fill."
      : `${b.identifiedMissingGenre} identified recordings have no genre on any copy: these are the gaps the pilot can try to fill.`,
    "",
    "Identity is Wave's current rule: one video id, or the same title, a shared artist and lengths within 3 seconds. Copies linked through one another that the rule doesn't call one recording stay unresolved and aren't counted as recordings. A genre is the tag as the Library reads it. The aggregate's occurrence count chose the sample and isn't in the frozen file.",
    "",
  ].join("\n");

const dir = process.env.WAVE_GENRE_PILOT_DIR ?? join(homedir(), ".wave", "genre-pilot");
const sample = frozenSample(dir);
const baseline = genrePilotBaseline(sample.copies);
const report = {
  rulesVersion: baseline.rulesVersion,
  frozenSample: { file: FROZEN, sha256: sample.sha256 },
  totals: totals(baseline),
  recordings: baseline.recordings,
};
writeFileSync(join(dir, REPORT_JSON), `${JSON.stringify(report, null, 1)}\n`);
writeFileSync(join(dir, REPORT_MD), markdown(baseline, sample.sha256));
process.stdout.write(
  `${sample.created ? "Froze" : "Reused"} ${FROZEN} (${sample.sha256}).\n` +
    `${JSON.stringify(totals(baseline))}\n`,
);
