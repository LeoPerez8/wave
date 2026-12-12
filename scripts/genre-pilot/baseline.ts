// Freezes the genre pilot's sample and reports where its genres stand today (#2082, #2085).
//   node scripts/genre-pilot/baseline.ts
// Reads WAVE_GENRE_PILOT_DIR (default ~/.wave/genre-pilot) and writes only there. Core decides;
// this file reads and writes. See README.md.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  GENRE_PILOT_RULES_VERSION,
  UNRESOLVED_IDENTITY_REASONS,
  frozenGenrePilotRows,
  genrePilotBaseline,
  genrePilotCopies,
  strictRecordingIdentity,
  type GenrePilotBaseline,
  type PilotCopy,
  type UnresolvedIdentityReason,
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
  identifiedWithSeveralGenres: b.identifiedWithSeveralGenres,
  unresolvedReasons: b.unresolvedReasons,
});

const REASON_TEXT: Record<UnresolvedIdentityReason, string> = {
  videoIdTitleConflict: "One video id, but the titles disagree",
  videoIdCreditConflict: "One video id, but the credits share no artist",
  videoIdLengthConflict: "One video id, but the lengths are more than 3 s apart",
  lengthUnknown: "Title, credit and album agree, but a length is unknown",
  creditUnclear: "Title and length agree, but a credit names no artist or the first artists differ",
  albumVersion: "Title, credit and length agree, but one album marks another version",
  chain: "Linked through other copies, but two of them are different recordings",
};

/** A copy as one line of the private report (it may name titles: it never leaves this machine). */
const copyLine = (c: PilotCopy, index: number): string =>
  `  - #${index} ${JSON.stringify([c.videoId, c.title, c.credit, c.album, c.durationMs, c.genre])}`;

const unresolvedSection = (b: GenrePilotBaseline, copies: readonly PilotCopy[]): string[] => {
  const groups = b.recordings.filter((r) => r.status === "unresolved");
  if (groups.length === 0) return ["## Unresolved identities", "", "None.", ""];
  return [
    "## Unresolved identities",
    "",
    "Copies `[videoId, title, credit, album, durationMs, genre]`, numbered as in the frozen rows.",
    "",
    ...groups.flatMap((r, n) => [
      `${n + 1}. ${r.reasons.join(", ")}`,
      ...r.copies.map((i) => copyLine(copies[i]!, i)),
    ]),
    "",
  ];
};

const markdown = (
  b: GenrePilotBaseline,
  copies: readonly PilotCopy[],
  frozenSha256: string,
): string =>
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
    `| Identified recordings with several genres | ${b.identifiedWithSeveralGenres} |`,
    "",
    "| Unresolved because | Groups |",
    "| --- | ---: |",
    ...UNRESOLVED_IDENTITY_REASONS.map(
      (reason) => `| ${REASON_TEXT[reason]} | ${b.unresolvedReasons[reason]} |`,
    ),
    "",
    "A group may give several reasons. Several genres on one identified recording are not an identity question and are counted apart.",
    "",
    b.identifiedMissingGenre === 0
      ? "No identified recording is missing a genre: the sample has no gaps to fill."
      : `${b.identifiedMissingGenre} identified recordings have no genre on any copy: these are the gaps the pilot can try to fill.`,
    "",
    "Identity is the pilot's strict rule (`strictRecordingIdentity` in Core): the same video id with a title that agrees and no credit or length against it, or else the same title, the same first artist, both lengths known within 3 seconds and albums marking the same versions. Copies it can't settle stay unresolved, with a reason, and aren't counted as recordings. A genre is the tag as the Library reads it. The aggregate's occurrence count chose the sample and isn't in the frozen file.",
    "",
    ...unresolvedSection(b, copies),
  ].join("\n");

const dir = process.env.WAVE_GENRE_PILOT_DIR ?? join(homedir(), ".wave", "genre-pilot");
const sample = frozenSample(dir);
const baseline = genrePilotBaseline(sample.copies, strictRecordingIdentity);
const report = {
  rulesVersion: baseline.rulesVersion,
  frozenSample: { file: FROZEN, sha256: sample.sha256 },
  totals: totals(baseline),
  recordings: baseline.recordings,
};
writeFileSync(join(dir, REPORT_JSON), `${JSON.stringify(report, null, 1)}\n`);
writeFileSync(join(dir, REPORT_MD), markdown(baseline, sample.copies, sample.sha256));
process.stdout.write(
  `${sample.created ? "Froze" : "Reused"} ${FROZEN} (${sample.sha256}).\n` +
    `${JSON.stringify(totals(baseline))}\n`,
);
