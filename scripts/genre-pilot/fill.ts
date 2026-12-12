// Applies the genre evidence rules to the frozen pilot sample and reports the coverage (#2086).
//   node scripts/genre-pilot/fill.ts
// Reads WAVE_GENRE_PILOT_DIR (default ~/.wave/genre-pilot) and writes only there. Run
// baseline.ts first: this step never freezes. Core decides; this file reads and writes.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  GENRE_EVIDENCE_RULES,
  GENRE_PILOT_RULES_VERSION,
  genrePilotBaseline,
  genrePilotCopies,
  genrePilotFill,
  strictRecordingIdentity,
  type GenrePilotFill,
  type PilotCopy,
} from "../../packages/core/src/index.ts";
import { GENRE_SOURCES, PILOT_SOURCES } from "./sources.ts";

const FROZEN = "frozen-sample.json";
const LIBRARY = "library.json";
const DECISIONS = "fill-decisions.json";
const REPORT_JSON = "fill-report.json";
const REPORT_MD = "fill-report.md";
const LABEL_SOURCE = "library-label";

const fail = (message: string): never => {
  process.stderr.write(`${message}\n`);
  process.exit(1);
};

const sha256 = (path: string): string | null =>
  existsSync(path) ? createHash("sha256").update(readFileSync(path)).digest("hex") : null;

const dir = process.env.WAVE_GENRE_PILOT_DIR ?? join(homedir(), ".wave", "genre-pilot");
const frozenPath = join(dir, FROZEN);
const libraryPath = join(dir, LIBRARY);
if (!existsSync(frozenPath)) fail(`No ${FROZEN} in ${dir}: run baseline.ts first.`);

const inputBefore = { frozen: sha256(frozenPath), library: sha256(libraryPath) };
const frozen = JSON.parse(readFileSync(frozenPath, "utf8")) as { rows?: unknown };
const read = genrePilotCopies(frozen.rows);
if (read === null || read.skipped > 0) fail(`${FROZEN} is damaged: freeze it again.`);
const copies: PilotCopy[] = read!.copies;

// Only cleared sources feed decisions; the Library label is the one this run has.
const label = GENRE_SOURCES.find((s) => s.id === LABEL_SOURCE);
if (label === undefined || !PILOT_SOURCES.includes(LABEL_SOURCE))
  fail(`${LABEL_SOURCE} isn't cleared in sources.ts.`);
const baseline = genrePilotBaseline(copies, strictRecordingIdentity);
const fill: GenrePilotFill = genrePilotFill(copies, baseline, {
  source: label!.id,
  origin: label!.origin,
  version: label!.version,
});
const inputAfter = { frozen: sha256(frozenPath), library: sha256(libraryPath) };
const inputUnchanged =
  inputAfter.frozen === inputBefore.frozen && inputAfter.library === inputBefore.library;

const percent = (part: number, whole: number): string =>
  whole === 0 ? "n/a" : `${((part / whole) * 100).toFixed(1)}%`;

/** A recording as the private decisions list names it: its first copy's title and credit. */
const named = (copyIndexes: readonly number[]): string => {
  const first = copies[copyIndexes[0]!]!;
  return `${first.title} — ${first.credit}`;
};

const rules = { pilot: GENRE_PILOT_RULES_VERSION, evidence: GENRE_EVIDENCE_RULES };
const sources = GENRE_SOURCES.map(({ id, pilot, reason }) => ({ id, pilot, reason }));
const { coverage, checks } = fill;
const report = {
  rules,
  frozenSample: { file: FROZEN, sha256: inputBefore.frozen },
  inputUnchanged,
  sources,
  identifiedRecordings: baseline.identifiedRecordings,
  coverage,
  checks,
};

writeFileSync(
  join(dir, DECISIONS),
  [
    "{",
    `"rules":${JSON.stringify(rules)},`,
    `"frozenSample":${JSON.stringify(report.frozenSample)},`,
    `"decisions":[`,
    fill.decisions.map((d) => JSON.stringify({ name: named(d.copies), ...d })).join(",\n"),
    "]}",
    "",
  ].join("\n"),
);
writeFileSync(join(dir, REPORT_JSON), `${JSON.stringify(report, null, 1)}\n`);

const REASON_TEXT: Record<string, string> = {
  exactRecording: "A reliable source for the exact recording",
  agreeingEdition: "Two independent sources agree on the genre and the exact album edition",
  conflictingSources: "Confirming-strength sources disagree",
  unconfirmedRecording: "Recording claims from a source not reliable for exact recordings",
  albumOnly: "Labels on the same album and artist only, one origin",
  artistOnly: "Labels by the same artist on other albums only, one origin",
  localOnly: "Other listeners' own choices only",
  noEvidence: "No labelled recording shares its album or first artist",
};

const share = coverage.confirmedShare;
writeFileSync(
  join(dir, REPORT_MD),
  [
    "# Genre pilot fill",
    "",
    `Rules ${rules.pilot}, evidence rules ${rules.evidence}. Frozen sample \`${FROZEN}\`, SHA-256 \`${inputBefore.frozen}\`${inputUnchanged ? ", unchanged by this run" : ", CHANGED during this run"}.`,
    "",
    `Sources used: ${PILOT_SOURCES.join(", ")}. Not used: ${GENRE_SOURCES.filter(
      (s) => s.pilot !== "used",
    )
      .map((s) => s.id)
      .join(", ")} (see \`docs/research/genre-sources.md\`).`,
    "",
    "Among the identified recordings missing a genre at baseline:",
    "",
    "| Outcome | Recordings |",
    "| --- | ---: |",
    `| Newly confirmed | ${coverage.confirmed} |`,
    `| Provisional only | ${coverage.provisional} |`,
    `| Conflicting | ${coverage.conflicting} |`,
    `| Still unknown | ${coverage.unknown} |`,
    `| Total (baseline gaps) | ${coverage.missingAtBaseline} |`,
    "",
    `Newly confirmed share: ${share.confirmed} of ${share.of} (${percent(share.confirmed, share.of)}).`,
    share.confirmed === 0
      ? "No gap gained a confirmed genre: the cleared sources can't confirm any. That is a valid result."
      : "",
    "",
    "| Reason | Gaps |",
    "| --- | ---: |",
    ...Object.entries(REASON_TEXT).flatMap(([reason, text]) => {
      const n = coverage.reasons[reason as keyof typeof coverage.reasons];
      return n === undefined ? [] : [`| ${text} (\`${reason}\`) | ${n} |`];
    }),
    "",
    "## Checks",
    "",
    `- Outcomes add up to the baseline gaps (${baseline.identifiedMissingGenre}), one decision per identified recording (${baseline.identifiedRecordings}): ${checks.outcomesAddUp ? "yes" : "NO"}.`,
    `- Labelled recordings whose genre changed: ${checks.preservedChanged.length}.`,
    `- Gaps given a genre without a confirmed decision: ${checks.unconfirmedApplied.length}.`,
    `- Frozen sample and ${LIBRARY} hashes the same before and after: ${inputUnchanged ? "yes" : "NO"}.`,
    "",
    `Every decision, with its evidence and the recordings it came from, is in \`${DECISIONS}\`.`,
    "",
  ].join("\n"),
);

process.stdout.write(`${JSON.stringify({ inputUnchanged, coverage, checks })}\n`);
if (
  !inputUnchanged ||
  !checks.outcomesAddUp ||
  checks.preservedChanged.length > 0 ||
  checks.unconfirmedApplied.length > 0
)
  process.exit(1);
