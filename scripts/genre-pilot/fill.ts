// Applies the genre evidence rules to the frozen pilot sample and reports the coverage (#2086).
//   node scripts/genre-pilot/fill.ts
// Reads WAVE_GENRE_PILOT_DIR (default ~/.wave/genre-pilot) and writes only there. Run
// baseline.ts first: this step never freezes. Core decides; this file reads and writes.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  GENRE_DECISION_REASONS,
  GENRE_EVIDENCE_RULES,
  GENRE_PILOT_RULES_VERSION,
  genrePilotBaseline,
  genrePilotFill,
  strictRecordingIdentity,
  type GenreDecisionReason,
  type GenrePilotFill,
} from "../../packages/core/src/index.ts";
import { FROZEN, LIBRARY, fail, fileSha256, percent, pilotDir, readFrozenSample } from "./io.ts";
import { GENRE_SOURCES, LABEL_SOURCE, PILOT_SOURCES } from "./sources.ts";

const DECISIONS = "fill-decisions.json";
const REPORT_JSON = "fill-report.json";
const REPORT_MD = "fill-report.md";

const dir = pilotDir();
const frozenPath = join(dir, FROZEN);
const libraryPath = join(dir, LIBRARY);
const inputBefore = { frozen: fileSha256(frozenPath), library: fileSha256(libraryPath) };
const { copies } = readFrozenSample(dir);

// Only cleared sources feed decisions; the Library label is the one this run has.
const label = GENRE_SOURCES.find((s) => s.id === LABEL_SOURCE);
if (label === undefined || !PILOT_SOURCES.includes(LABEL_SOURCE))
  fail(`${LABEL_SOURCE} isn't cleared in sources.ts.`);
const baseline = genrePilotBaseline(copies, strictRecordingIdentity);
const fill: GenrePilotFill = genrePilotFill(copies, baseline, {
  source: label!.id,
  origin: label!.origin,
  version: label!.version,
  rights: label!.rights,
});
const inputAfter = { frozen: fileSha256(frozenPath), library: fileSha256(libraryPath) };
const inputUnchanged =
  inputAfter.frozen === inputBefore.frozen && inputAfter.library === inputBefore.library;

/** A recording as the private decisions list names it: its first copy's title and credit. */
const named = (copyIndexes: readonly number[]): string => {
  const first = copies[copyIndexes[0]!]!;
  return `${first.title} — ${first.credit}`;
};

const rules = { pilot: GENRE_PILOT_RULES_VERSION, evidence: GENRE_EVIDENCE_RULES };
const sources = GENRE_SOURCES.map(({ id, pilot, rights, reason }) => ({
  id,
  pilot,
  rights,
  reason,
}));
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

const REASON_TEXT: Record<GenreDecisionReason, string> = {
  manualPrimary: "The listener's manual primary",
  fileTag: "The listener's own label",
  noise: "Its names say it is sleep noise",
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
    `Rights of ${LABEL_SOURCE}: ${label!.rights} It serves only as the kept baseline and as provisional evidence here.`,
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
    ...GENRE_DECISION_REASONS.flatMap((reason) => {
      const n = coverage.reasons[reason];
      return n === undefined ? [] : [`| ${REASON_TEXT[reason]} (\`${reason}\`) | ${n} |`];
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
