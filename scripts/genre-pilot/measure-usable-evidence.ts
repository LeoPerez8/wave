// Offline evidence-coverage replay for spec #2142, ticket #2143.
//   node scripts/genre-pilot/measure-usable-evidence.ts
// Reads private pilot inputs only and writes aggregate reports plus optional baseline orders only
// under WAVE_GENRE_PILOT_DIR (~/.wave/genre-pilot by default). It never decodes or uploads audio.
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { randomInt } from "node:crypto";
import { relative, resolve, sep, join } from "node:path";
import {
  GENRE_FAMILIES,
  songFamilies,
  songStyle,
  songStyles,
  type GenreEvidenceUsed,
  type GenreOutcome,
} from "../../packages/core/src/index.ts";
import {
  canonicalJson,
  summarizeQueues,
  type QueueEvidence,
  type QueueSession,
  type KnownRecording,
  type CapturedPage,
  replayPage,
  type SoundFeatures,
  compareTransitions,
  randomizedBlindPairs,
  scoreBlindResponses,
  type TransitionVariant,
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
const BLIND = "transition-listening-plan.json";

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
  readonly copies: readonly number[];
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

const { copies, sha256: frozenSha256 } = readFrozenSample(dir);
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
const inventorySongs: KnownRecording[] = [];
let styleEligible = 0;
let firstStyleDistinctRecordings = 0;
let allStyleDistinctRecordings = 0;
let distinctStyleClaims = 0;
let recordingsWithSeveralStyles = 0;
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
  const styles = genres.length > 0 ? songStyles({ genres }) : [];
  const distinctStyles = styles.filter((style) => !standardStyleKeys.has(style));
  const firstStyle = genres.length > 0 ? songStyle({ genres }) : null;
  if (genres.length > 0) {
    styleEligible++;
    if (firstStyle !== null && !standardStyleKeys.has(firstStyle)) firstStyleDistinctRecordings++;
    if (distinctStyles.length > 0) allStyleDistinctRecordings++;
    distinctStyleClaims += distinctStyles.length;
    if (distinctStyles.length > 1) recordingsWithSeveralStyles++;
  }

  const family = songFamilies({ genres }).find((item) => knownFamilyKeys.has(item.key));
  // Stored decisions have no per-label lineage. Do not credit each contributor with the union.
  const origins = [...new Set(claims.map(({ origin }) => origin))];
  const evidence: QueueEvidence[] = (origins.length > 1 ? ["joint-support"] : origins).map(
    (origin) => ({
      origin,
      ...(family ? { family: family.key } : {}),
      ...(distinctStyles[0] === undefined
        ? {}
        : { style: distinctStyles[0], styles: distinctStyles }),
      ...(decision?.outcome === "provisional" ? { provisional: true } : {}),
    }),
  );
  inventorySongs.push({
    recording: String(row.recording),
    genres,
    evidence,
    ...(decision?.outcome === "provisional" ? { genreHints: decision.genres } : {}),
  });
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

// Opt in to the previously captured, hash-pinned radio pages from the private catalog study.
const capture = process.env.WAVE_REPLAY_CAPTURE === "1";
const manifest = "open-check/queue-eval/frozen-inputs.json";
const capturePages: [string, CapturedPage][] = [];
const known = new Map<string, KnownRecording>();
if (capture) {
  if (process.env.WAVE_RADIO_SAMPLE) fail("Choose one radio input.");
  const hashes = read<Record<string, string>>(manifest);
  for (const name of Object.keys(hashes)
    .filter((file) => /^pool\d+\.json$/.test(file))
    .toSorted()) {
    const file = "open-check/queue-eval/" + name;
    if (fileSha256(path(file)) !== hashes[name]) fail("Radio capture hash mismatch.");
    capturePages.push([name, read<CapturedPage>(file)]);
    beforeHashes[file] = hashes[name]!;
    inputNames.push(file);
  }
  if (!capturePages.length) fail("No radio pages in the frozen manifest.");
  for (const row of fill) {
    const song = inventoryByRecording.get(row.recording)!;
    for (const index of row.copies) {
      const id = copies[index]?.videoId;
      if (!id) continue;
      if (known.has(id) && known.get(id) !== song) fail("Ambiguous recording in radio join.");
      known.set(id, song);
    }
  }
}
const radioPath = capture
  ? path(manifest)
  : process.env.WAVE_RADIO_SAMPLE
    ? resolve(process.env.WAVE_RADIO_SAMPLE)
    : path(RADIO);
const radioAvailable = existsSync(radioPath);
let radio: ReturnType<typeof summarizeQueues> | null = null;
let radioSha256: string | null = null;
let radioSessions: QueueSession[] | null = null;
if (capture) {
  radioSha256 = fileSha256(radioPath);
} else if (radioAvailable) {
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
}

function measure() {
  const sessions = capture
    ? capturePages.map(([id, pool]) => replayPage(id, pool, known))
    : radioSessions;
  return {
    cases:
      sessions?.flatMap((session) => (session.transitionCase ? [session.transitionCase] : [])) ??
      [],
    inventory: summarizeQueues(librarySession).byOrigin,
    radio: sessions === null ? null : summarizeQueues(sessions),
  };
}
const first = measure();
const second = measure();
radio = first.radio;
const transitionResults =
  radio === null || !capture
    ? []
    : (["baseline", "styles", "features", "combined"] as const).map((variant) =>
        compareTransitions(first.cases, variant),
      );
const blindSeed = randomInt(1, 2 ** 31);
let blindRandomState = blindSeed | 0;
const blindRandom = () => {
  blindRandomState ^= blindRandomState << 13;
  blindRandomState ^= blindRandomState >>> 17;
  blindRandomState ^= blindRandomState << 5;
  return (blindRandomState >>> 0) / 2 ** 32;
};
const blindPlan = randomizedBlindPairs(transitionResults, blindRandom);
// Keep the broad category out of ordering. Reserve examples for a separate private listening audit.
const ambient = replay.filter(
  (row) => row.outcome === "confirmed" && row.genres.includes("Ambiente"),
);
const audit = [true, false].flatMap((single) => {
  const group = ambient.filter((row) => (row.genres.length === 1) === single);
  const count = Math.min(group.length, 20);
  return Array.from(
    { length: count },
    (_, i) => group[Math.floor((i * group.length) / count)]!.recording,
  );
});
writeFileSync(path("ambiente-audit.json"), JSON.stringify(audit, null, 1) + "\n");
const artistGroups = new Set(capturePages.map(([, page]) => page.seed.artists[0]).filter(Boolean));
const reproduced = canonicalJson(first) === canonicalJson(second);
if (!reproduced) fail("The same frozen inputs did not reproduce identical totals and queue order.");

const afterHashes = Object.fromEntries(inputNames.map((name) => [name, fileSha256(path(name))]));
if (canonicalJson(beforeHashes) !== canonicalJson(afterHashes))
  fail("A frozen pilot input changed during the measurement.");
const radioAfter = radioAvailable ? fileSha256(radioPath) : null;
if (radioAvailable && radioSha256 !== radioAfter)
  fail("The radio sample changed during measurement.");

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
    firstStyleDistinct: firstStyleDistinctRecordings,
    anyStyleDistinct: allStyleDistinctRecordings,
    distinctStyleClaims,
    recordingsWithSeveralStyles,
    incrementalRecordings: allStyleDistinctRecordings - firstStyleDistinctRecordings,
    rule: "count a recording once when at least one supported Core style key is not any standard family key; provisional and unknown outcomes are excluded",
  },
  soundFeatureCoverageByOrigin: existsSync(path(FEATURES)) ? featureCoverage : null,
  radio:
    radio === null
      ? {
          available: false,
          reason:
            "No separately authorized real radio sample was supplied; the local synthetic queue simulation is excluded.",
        }
      : {
          available: true,
          source: capture
            ? "Core replay of captured first pages with frozen Library evidence"
            : "recorded sessions",
          totals: {
            sessions: radio.sessions,
            batches: radio.batches,
            queueEntries: radio.queueEntries,
            recordings: radio.recordings,
            adjacentPairs: radio.adjacentPairs,
            comparablePairs:
              capture && !existsSync(path(FEATURES))
                ? { ...radio.comparablePairs, soundFeatures: null }
                : radio.comparablePairs,
          },
          coverageByOrigin: radio.byOrigin,
          baselineOrdersFile: ORDERS,
          transitionComparison: transitionResults.length
            ? {
                scoreTolerance: 0.05,
                improvementThreshold: 0.05,
                artistSplit: {
                  unit: "primary seed artist",
                  heldOutArtistGroups: artistGroups.size,
                  calibrationArtistGroups: 0,
                  calibrationSessions: 0,
                  status: "all captured sessions are held out; no calibration sample was available",
                },
                calibrationSessions: 0,
                variants: transitionResults.map(
                  ({ sessions: _sessions, ...aggregate }) => aggregate,
                ),
                blindPairs: blindPlan.length,
                blindPlanFile: BLIND,
                votesRecorded: false,
                listening: scoreBlindResponses(
                  [],
                  transitionResults.reduce((sum, x) => sum + x.constraintViolations, 0),
                ),
                rollout:
                  "off; inconclusive until 40 changed transitions receive blinded listening votes",
              }
            : null,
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
    `Distinct style comparison: first-style ${firstStyleDistinctRecordings}, any supported style ${allStyleDistinctRecordings} of ${styleEligible} eligible recordings (${distinctStyleClaims} distinct style claims; ${recordingsWithSeveralStyles} recordings have several). Provisional and unknown rows are excluded.`,
    `Outcomes: ${outcomeCounts.confirmed} confirmed, ${outcomeCounts.provisional} provisional, ${outcomeCounts.conflicting} conflicting, ${outcomeCounts.unknown} unknown. Pending and cleared status are not recorded in this frozen pilot.`,
    !existsSync(path(FEATURES))
      ? "Sound feature coverage unavailable (no cache supplied)."
      : `Sound feature coverage: ${featureRows.length} recorded feature rows across ${Object.keys(featureCoverage).length} origins.`,
    radio === null
      ? "No separately authorized real radio sample was supplied. The local synthetic queue simulation is excluded; adjacent-pair coverage and baseline order are therefore unavailable."
      : `Radio sample: ${radio.sessions} sessions, ${radio.batches} batches, ${radio.queueEntries} queue entries, ${radio.adjacentPairs} adjacent pairs; baseline order is in ${ORDERS}.`,
    ...(radio
      ? [
          `Comparable pairs: family ${radio.comparablePairs.family}, style ${radio.comparablePairs.style}, provisional hints ${radio.comparablePairs.provisionalHint}.`,
        ]
      : []),
    ...(transitionResults.length
      ? transitionResults.map(
          (row) =>
            `${row.variant}: ${row.changedTransitions} changed transitions of ${row.candidateTransitions} (${(row.changedShare * 100).toFixed(1)}%); displacement ${row.displacedCandidates}; jumps above 0.5 ${row.comparableTransitions ? `${row.jumpsAboveHalfBefore} → ${row.jumpsAboveHalfAfter}` : "unavailable (0 comparable edges)"}; adjacent artist repeats ${row.adjacentArtistRepeatsBefore} → ${row.adjacentArtistRepeatsAfter}; invariant violations ${row.constraintViolations}; measured ordering time ${row.elapsedMs.toFixed(3)} ms.`,
        )
      : []),
    ...(transitionResults.length
      ? [
          `Listening check: ${blindPlan.length} changed transitions were prepared with randomized A/B labels in ${BLIND}; no votes or playback were recorded. The result is inconclusive, and rollout stays off. Calibration data and append seams are unavailable in this capture.`,
        ]
      : []),
    radio === null
      ? `Reproducibility: identical totals ${reproduced ? "yes" : "no"}; baseline-order replay not checked without a radio sample; frozen inputs unchanged yes.`
      : `Reproducibility: identical totals and baseline orders ${reproduced ? "yes" : "no"}; frozen inputs unchanged yes.`,
    "",
  ].join("\n"),
);
if (radio !== null) writeFileSync(path(ORDERS), `${JSON.stringify(radio.orders, null, 1)}\n`);
if (transitionResults.length > 0) {
  // The administrator keeps this answer key separate from the listener's ballot.
  const ballot = blindPlan.map(({ id, smoothness, seedFit }) => ({ id, smoothness, seedFit }));
  writeFileSync(path("transition-ballot.json"), JSON.stringify(ballot, null, 1) + "\n");
  writeFileSync(path(BLIND), `${JSON.stringify({ seed: blindSeed, pairs: blindPlan }, null, 1)}\n`);
}
process.stdout.write(
  `${JSON.stringify({
    inventory: baseline.totals,
    outcomes: outcomeCounts,
    styleComparison: report.styleComparison,
    soundFeatureRows: featureRows.length,
    radioSampleAvailable: radio !== null,
    changedTransitions:
      transitionResults.find((row) => row.variant === "combined")?.changedTransitions ?? null,
    listeningPlan: blindPlan.length,
    identicalTotals: reproduced,
    identicalBaselineOrders: radio === null ? null : reproduced,
  })}\n`,
);
