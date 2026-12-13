// Offline evidence-coverage replay for spec #2142, ticket #2143.
//   node scripts/genre-pilot/measure-usable-evidence.ts
// Reads private pilot inputs only and writes aggregate reports plus optional baseline orders only
// under WAVE_GENRE_PILOT_DIR (~/.wave/genre-pilot by default). It never decodes or uploads audio.
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { relative, resolve, sep, join } from "node:path";
import {
  GENRE_FAMILIES,
  genreFamily,
  genreStyle,
  songFamilies,
  songStyle,
  type GenreEvidenceUsed,
  type GenreOutcome,
} from "../../packages/core/src/index.ts";
import {
  canonicalJson,
  summarizeQueues,
  type QueueEvidence,
  type QueueSession,
  type QueueSong,
  type SoundFeatures,
} from "./measurement.ts";
import { fail, fileSha256, pilotDir, readFrozenSample } from "./io.ts";

const BASELINE = "baseline-report.json";
const FILL = "fill-decisions.json";
const REPLAY = "replay-decisions.json";
const FEATURES = "dj-features.json";
const RADIO = "radio-batches.json";
const REPORT = "usable-evidence-report.json";
const MARKDOWN = "usable-evidence-report.md";
const ORDERS = "radio-baseline-orders.json";

interface BaselineRecording {
  readonly status: "identified" | "unresolved";
  readonly copies: readonly number[];
  readonly genres: readonly string[];
}

interface BaselineInput {
  readonly rulesVersion: string;
  readonly totals: {
    readonly inputCopies: number;
    readonly identifiedRecordings: number;
    readonly unresolvedIdentities: number;
    readonly unresolvedCopies: number;
    readonly identifiedWithGenre: number;
    readonly identifiedMissingGenre: number;
  };
  readonly recordings: readonly BaselineRecording[];
}

interface FillDecision {
  readonly recording: number;
  readonly before: readonly string[];
  readonly outcome: GenreOutcome;
  readonly evidence: readonly GenreEvidenceUsed[];
}

interface ReplayDecision {
  readonly recording: number;
  readonly outcome: GenreOutcome;
  readonly genres: readonly string[];
  readonly evidence: readonly GenreEvidenceUsed[];
}

interface FeatureRow extends SoundFeatures {
  readonly recording: number;
  readonly origin: string;
}

const dir = pilotDir();
const path = (name: string) => join(dir, name);
const read = <T>(name: string): T => {
  if (!existsSync(path(name))) return fail(`No ${name} in the private pilot directory.`);
  return JSON.parse(readFileSync(path(name), "utf8")) as T;
};
const inputNames = [
  "frozen-sample.json",
  BASELINE,
  FILL,
  REPLAY,
  ...(existsSync(path(FEATURES)) ? [FEATURES] : []),
];
const beforeHashes = Object.fromEntries(inputNames.map((name) => [name, fileSha256(path(name))]));
if (Object.values(beforeHashes).some((hash) => hash === null))
  fail("Run baseline.ts, fill.ts and replay.ts before measuring usable evidence.");

const { sha256: frozenSha256 } = readFrozenSample(dir);
const baseline = read<BaselineInput>(BASELINE);
const fill = read<{ readonly decisions: readonly FillDecision[] }>(FILL).decisions;
const replay = read<readonly ReplayDecision[]>(REPLAY);
const replayByRecording = new Map(replay.map((decision) => [decision.recording, decision]));
if (fill.length !== baseline.totals.identifiedRecordings)
  fail("The fill decisions and baseline inventory disagree; rerun the pilot steps.");
if (replay.length !== baseline.totals.identifiedMissingGenre)
  fail("The replay decisions and baseline gaps disagree; rerun the pilot steps.");

const knownFamilyKeys = new Set(GENRE_FAMILIES.map((family) => family.key));
const standardStyleKeys = knownFamilyKeys;
const inventorySongs: QueueSong[] = [];
let styleEligible = 0;
let distinctStyleRecordings = 0;
const outcomeCounts: Record<GenreOutcome, number> = {
  confirmed: 0,
  provisional: 0,
  conflicting: 0,
  unknown: 0,
};

for (const row of fill) {
  const decision =
    row.before.length > 0
      ? null
      : (replayByRecording.get(row.recording) ?? fail("A baseline gap has no replay decision."));
  if (decision !== null) outcomeCounts[decision.outcome]++;
  const genres =
    row.before.length > 0 ? row.before : decision?.outcome === "confirmed" ? decision.genres : [];
  const claims = row.before.length > 0 ? row.evidence : (decision?.evidence ?? []);
  const style = genres.length > 0 ? songStyle({ genres }) : null;
  if (genres.length > 0) {
    styleEligible++;
    if (style !== null && !standardStyleKeys.has(style)) distinctStyleRecordings++;
  }

  const evidence: QueueEvidence[] = [];
  for (const origin of [...new Set(claims.map(({ origin }) => origin))]) {
    const tags = claims.some((claim) => claim.origin === origin) ? genres : [];
    const families = tags.flatMap((genre) => {
      const family = genreFamily(genre);
      return family !== null && knownFamilyKeys.has(family.key) ? [family.key] : [];
    });
    const originStyle = tags.length > 0 ? songStyle({ genres: tags }) : null;
    const isHint = decision?.outcome === "provisional";
    evidence.push({
      origin,
      ...(families[0] === undefined ? {} : { family: families[0] }),
      ...(originStyle === null || standardStyleKeys.has(originStyle) ? {} : { style: originStyle }),
      ...(isHint ? { provisional: true } : {}),
    });
  }
  // A source may have contributed a provisional hint without winning a family/style decision.
  if (decision?.outcome === "provisional")
    for (const origin of new Set(decision.evidence.map(({ origin }) => origin)))
      if (!evidence.some((item) => item.origin === origin))
        evidence.push({ origin, provisional: true });

  inventorySongs.push({ recording: String(row.recording), evidence });
}

const featureRows = existsSync(path(FEATURES))
  ? read<{ readonly features: readonly FeatureRow[] }>(FEATURES).features
  : [];
const inventoryByRecording = new Map(inventorySongs.map((song) => [Number(song.recording), song]));
for (const feature of featureRows) {
  const song = inventoryByRecording.get(feature.recording);
  if (song === undefined) continue;
  const existing = song.features ?? {};
  (song as { features?: Readonly<Record<string, SoundFeatures | null>> }).features = {
    ...existing,
    [feature.origin]: {
      energy: feature.energy,
      valence: feature.valence,
      acousticness: feature.acousticness,
      mode: feature.mode,
    },
  };
}
const librarySession: QueueSession[] = [
  { id: "private-library-inventory", batches: [{ id: "frozen", songs: inventorySongs }] },
];
const inventoryCoverage = summarizeQueues(librarySession).byOrigin;
const featureCoverage = Object.fromEntries(
  Object.entries(inventoryCoverage)
    .filter(([, counts]) => counts.soundFeatures > 0)
    .map(([origin, counts]) => [
      origin,
      { recordings: counts.soundFeatures, features: counts.soundFeatures },
    ]),
);

const radioPath = process.env.WAVE_RADIO_SAMPLE
  ? resolve(process.env.WAVE_RADIO_SAMPLE)
  : path(RADIO);
const radioAvailable = existsSync(radioPath);
let radio: ReturnType<typeof summarizeQueues> | null = null;
let radioSha256: string | null = null;
let radioSessions: QueueSession[] | null = null;
if (radioAvailable) {
  const resolved = realpathSync(radioPath);
  const repoPath = realpathSync(resolve(process.cwd()));
  const insideRepo = relative(repoPath, resolved);
  if (insideRepo === "" || (!insideRepo.startsWith(`..${sep}`) && insideRepo !== ".."))
    fail("The radio sample must be separate from the repository.");
  radioSha256 = fileSha256(resolved);
  if (radioSha256 === null) fail("The radio sample disappeared before it could be read.");
  const input = JSON.parse(readFileSync(resolved, "utf8")) as {
    readonly kind?: unknown;
    readonly authorized?: unknown;
    readonly synthetic?: unknown;
    readonly sessions?: unknown;
  };
  if (
    input.kind !== "recorded-radio-sample" ||
    input.authorized !== true ||
    input.synthetic !== false
  )
    fail("The external radio sample must declare recorded, authorized, non-synthetic data.");
  if (!Array.isArray(input.sessions)) fail("The radio sample has no sessions list.");
  radioSessions = input.sessions as QueueSession[];
  radio = summarizeQueues(radioSessions);
}

const afterHashes = Object.fromEntries(inputNames.map((name) => [name, fileSha256(path(name))]));
if (canonicalJson(beforeHashes) !== canonicalJson(afterHashes))
  fail("A frozen pilot input changed during the measurement.");
const radioAfter = radioAvailable ? fileSha256(radioPath) : null;
if (radioAvailable && radioSha256 !== radioAfter)
  fail("The radio sample changed during measurement.");

const radioTotals = (summary: ReturnType<typeof summarizeQueues> | null) =>
  summary === null
    ? null
    : {
        totals: {
          sessions: summary.sessions,
          batches: summary.batches,
          queueEntries: summary.queueEntries,
          recordings: summary.recordings,
          adjacentPairs: summary.adjacentPairs,
          comparablePairs: summary.comparablePairs,
        },
        byOrigin: summary.byOrigin,
        orders: summary.orders,
      };
const first = {
  inventory: baseline.totals,
  outcomes: outcomeCounts,
  styleComparison: { eligible: styleEligible, distinct: distinctStyleRecordings },
  inventoryCoverage: summarizeQueues(librarySession).byOrigin,
  featureCoverage: Object.fromEntries(
    Object.entries(summarizeQueues(librarySession).byOrigin)
      .filter(([, counts]) => counts.soundFeatures > 0)
      .map(([origin, counts]) => [
        origin,
        { recordings: counts.soundFeatures, features: counts.soundFeatures },
      ]),
  ),
  radio: radioTotals(radioSessions === null ? null : summarizeQueues(radioSessions)),
};
const second = {
  inventory: baseline.totals,
  outcomes: outcomeCounts,
  styleComparison: { eligible: styleEligible, distinct: distinctStyleRecordings },
  inventoryCoverage: summarizeQueues(librarySession).byOrigin,
  featureCoverage: Object.fromEntries(
    Object.entries(summarizeQueues(librarySession).byOrigin)
      .filter(([, counts]) => counts.soundFeatures > 0)
      .map(([origin, counts]) => [
        origin,
        { recordings: counts.soundFeatures, features: counts.soundFeatures },
      ]),
  ),
  radio: radioTotals(radioSessions === null ? null : summarizeQueues(radioSessions)),
};
const reproduced = canonicalJson(first) === canonicalJson(second);
if (!reproduced) fail("The same frozen inputs did not reproduce identical totals and queue order.");

const report = {
  rules: { pilot: baseline.rulesVersion, source: "offline replay" },
  inputs: {
    frozenSha256,
    baselineSha256: beforeHashes[BASELINE],
    fillSha256: beforeHashes[FILL],
    replaySha256: beforeHashes[REPLAY],
    radioSha256,
    soundFeatureSha256: existsSync(path(FEATURES)) ? fileSha256(path(FEATURES)) : null,
  },
  processedInventory: baseline.totals,
  outcomes: {
    ...outcomeCounts,
    pending: { count: null, status: "not recorded in the frozen pilot" },
    cleared: { count: null, status: "not recorded in the frozen pilot" },
  },
  familyAndStyleCoverageByOrigin: inventoryCoverage,
  styleComparison: {
    eligible: styleEligible,
    distinct: distinctStyleRecordings,
    rule: "count each recording once when its first Core style key is not any standard family key; provisional and unknown outcomes are excluded",
  },
  soundFeatureCoverageByOrigin: featureCoverage,
  radio:
    radio === null
      ? {
          available: false,
          reason:
            "No separately authorized real radio sample was supplied; the local synthetic queue simulation is excluded.",
        }
      : {
          available: true,
          totals: {
            sessions: radio.sessions,
            batches: radio.batches,
            queueEntries: radio.queueEntries,
            recordings: radio.recordings,
            adjacentPairs: radio.adjacentPairs,
            comparablePairs: radio.comparablePairs,
          },
          coverageByOrigin: radio.byOrigin,
          baselineOrdersFile: ORDERS,
        },
  reproducibility: {
    identicalTotals: reproduced,
    identicalBaselineOrders: radio === null ? null : reproduced,
    inputsUnchanged: true,
  },
};

writeFileSync(path(REPORT), `${JSON.stringify(report, null, 1)}\n`);
writeFileSync(
  path(MARKDOWN),
  [
    "# Usable musical evidence",
    "",
    "Offline replay of the frozen Library sample. Per-recording decisions and names remain in the private pilot directory.",
    "",
    `Inventory: ${baseline.totals.inputCopies} copies, ${baseline.totals.identifiedRecordings} identified recordings and ${baseline.totals.unresolvedIdentities} unresolved groups (${baseline.totals.unresolvedCopies} copies).`,
    `Family coverage by origin: ${
      Object.entries(inventoryCoverage)
        .map(([origin, row]) => `${origin} ${row.families}/${row.recordings}`)
        .join(", ") || "none"
    }.`,
    `Distinct style comparison: ${distinctStyleRecordings} of ${styleEligible} eligible recordings. Provisional and unknown rows are excluded.`,
    `Outcomes: ${outcomeCounts.confirmed} confirmed, ${outcomeCounts.provisional} provisional, ${outcomeCounts.conflicting} conflicting, ${outcomeCounts.unknown} unknown. Pending and cleared status are not recorded in this frozen pilot.`,
    `Sound feature coverage: ${featureRows.length} recorded feature rows across ${Object.keys(featureCoverage).length} origins.`,
    radio === null
      ? "No separately authorized real radio sample was supplied. The local synthetic queue simulation is excluded; adjacent-pair coverage and baseline order are therefore unavailable."
      : `Radio sample: ${radio.sessions} sessions, ${radio.batches} batches, ${radio.queueEntries} queue entries, ${radio.adjacentPairs} adjacent pairs; baseline order is in ${ORDERS}.`,
    radio === null
      ? `Reproducibility: identical totals ${reproduced ? "yes" : "no"}; baseline-order replay not checked without a radio sample; frozen inputs unchanged yes.`
      : `Reproducibility: identical totals and baseline orders ${reproduced ? "yes" : "no"}; frozen inputs unchanged yes.`,
    "",
  ].join("\n"),
);
if (radio !== null) writeFileSync(path(ORDERS), `${JSON.stringify(radio.orders, null, 1)}\n`);
process.stdout.write(
  `${JSON.stringify({
    inventory: baseline.totals,
    outcomes: outcomeCounts,
    distinctStyles: distinctStyleRecordings,
    soundFeatureRows: featureRows.length,
    radioSampleAvailable: radio !== null,
    identicalTotals: reproduced,
    identicalBaselineOrders: radio === null ? null : reproduced,
  })}\n`,
);
