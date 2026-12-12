// Freezes the genre pilot's sample and reports where its genres stand today (#2082, #2085).
//   node scripts/genre-pilot/baseline.ts
// Reads WAVE_GENRE_PILOT_DIR (default ~/.wave/genre-pilot) and writes only there. Core decides;
// this file reads and writes. See README.md.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  GENRE_PILOT_RULES_VERSION,
  UNRESOLVED_IDENTITY_REASONS,
  currentRecordingIdentity,
  frozenGenrePilotRows,
  genrePilotBaseline,
  genrePilotCopies,
  strictRecordingIdentity,
  type GenrePilotBaseline,
  type PilotCopy,
  type UnresolvedIdentityReason,
} from "../../packages/core/src/index.ts";
import { FROZEN, LIBRARY, fail, percent, pilotDir, readFrozenSample, sha256 } from "./io.ts";

const REPORT_JSON = "baseline-report.json";
const REPORT_MD = "baseline-report.md";
const COLUMNS = ["videoId", "title", "credit", "album", "durationMs", "genre"];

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
  const created = !existsSync(frozenPath);
  if (created) {
    const libraryPath = join(dir, LIBRARY);
    if (!existsSync(libraryPath)) fail(`No ${FROZEN} or ${LIBRARY} in ${dir}.`);
    const bytes = readFileSync(libraryPath);
    const read = genrePilotCopies(JSON.parse(bytes.toString("utf8")));
    if (read === null) fail(`${LIBRARY} isn't a list of rows.`);
    writeFileSync(frozenPath, frozenText(read!.copies, sha256(bytes), read!.skipped));
    if (sha256(readFileSync(libraryPath)) !== sha256(bytes))
      fail(`${LIBRARY} changed during the run.`);
  }
  return { ...readFrozenSample(dir), created };
};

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

const missing = (b: GenrePilotBaseline): string =>
  `${b.identifiedMissingGenre} (${percent(b.identifiedMissingGenre, b.identifiedRecordings)} of ${b.identifiedRecordings})`;

const markdown = (
  b: GenrePilotBaseline,
  today: GenrePilotBaseline,
  copies: readonly PilotCopy[],
  frozenSha256: string,
): string =>
  [
    "# Genre pilot baseline",
    "",
    `Rules ${b.rulesVersion}. Frozen sample \`${FROZEN}\`, SHA-256 \`${frozenSha256}\`.`,
    "",
    `Input copies: ${b.inputCopies}.`,
    "",
    "| Count | Today's identity | Strict identity (used) |",
    "| --- | ---: | ---: |",
    `| Distinct identified recordings | ${today.identifiedRecordings} | ${b.identifiedRecordings} |`,
    `| Unresolved identities | ${today.unresolvedIdentities} (${today.unresolvedCopies} copies) | ${b.unresolvedIdentities} (${b.unresolvedCopies} copies) |`,
    `| Identified recordings with a genre | ${today.identifiedWithGenre} | ${b.identifiedWithGenre} |`,
    `| Identified recordings missing a genre | ${missing(today)} | ${missing(b)} |`,
    `| Identified recordings with several genres | ${today.identifiedWithSeveralGenres} | ${b.identifiedWithSeveralGenres} |`,
    "",
    "Today's identity is the rule Wave uses now to keep one entry per song (`currentRecordingIdentity` in Core); it never leaves a pair unsettled, so its only unresolved groups are chains. The strict identity (#2085) is what the fill step uses, and the reasons below are its own.",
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
    "The strict identity's rules are in Core's `strictRecordingIdentity.ts`. Copies it can't settle stay unresolved, with a reason, and aren't counted as recordings. A genre is the tag as the Library reads it. The aggregate's occurrence count chose the sample and isn't in the frozen file.",
    "",
    ...unresolvedSection(b, copies),
  ].join("\n");

const dir = pilotDir();
const sample = frozenSample(dir);
const baseline = genrePilotBaseline(sample.copies, strictRecordingIdentity);
const today = genrePilotBaseline(sample.copies, currentRecordingIdentity);
const report = {
  rulesVersion: baseline.rulesVersion,
  frozenSample: { file: FROZEN, sha256: sample.sha256 },
  totals: totals(baseline),
  todayIdentityTotals: totals(today),
  recordings: baseline.recordings,
};
writeFileSync(join(dir, REPORT_JSON), `${JSON.stringify(report, null, 1)}\n`);
writeFileSync(join(dir, REPORT_MD), markdown(baseline, today, sample.copies, sample.sha256));
process.stdout.write(
  `${sample.created ? "Froze" : "Reused"} ${FROZEN} (${sample.sha256}).\n` +
    `${JSON.stringify({ strict: totals(baseline), today: totals(today) })}\n`,
);
