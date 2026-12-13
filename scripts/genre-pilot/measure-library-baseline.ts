// The whole-Library musical profile baseline (#2152), local only. See README.md.
//   node scripts/genre-pilot/measure-library-baseline.ts
// Reads the frozen pilot cohort and each device's Library read only; writes aggregates to the
// pilot directory. No title, path or recording key enters the reports.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  GENRE_FAMILIES,
  GENRE_PILOT_RULES_VERSION,
  genrePilotBaseline,
  songStyles,
  strictRecordingIdentity,
} from "../../packages/core/src/index.ts";
import {
  PROFILE_FIELDS,
  compareCohorts,
  summarizeLibraryBaseline,
  type FieldState,
  type LibraryBaseline,
  type LibraryCopy,
  type ProfileField,
} from "./library-baseline.ts";
import { FROZEN, fail, fileSha256, percent, pilotDir, readFrozenSample } from "./io.ts";
import { downloadJournalPaths, readWaveLibrary } from "./wave-library.ts";

const dir = pilotDir();
const at = (name: string) => join(dir, name);
const FAMILY_KEYS = new Set(GENRE_FAMILIES.map((family) => family.key));

// --- The frozen cohort ----------------------------------------------------------------------

interface ReplayDecision {
  readonly recording: number;
  readonly outcome: string;
  readonly genres: readonly string[];
  readonly evidence: readonly { readonly origin: string }[];
}
interface FeatureRow {
  readonly recording: number;
  readonly states?: Partial<Record<ProfileField, FieldState>>;
  readonly [field: string]: unknown;
}

const REPLAY = at("replay-decisions.json");
const FEATURES = at("dj-features.json");

/** The frozen sample as baseline copies: tag styles, confirmed replay styles and cached features. */
const frozenCohort = (): { copies: LibraryCopy[]; featureCache: boolean } => {
  const { copies } = readFrozenSample(dir);
  const recordings = genrePilotBaseline(copies, strictRecordingIdentity).recordings;
  const claims = new Map<number, { origin: string; styles: string[] }[]>();
  const replay: readonly ReplayDecision[] = existsSync(REPLAY)
    ? (JSON.parse(readFileSync(REPLAY, "utf8")) as ReplayDecision[])
    : [];
  for (const decision of replay) {
    if (decision.outcome !== "confirmed") continue;
    const styles = songStyles({ genres: [...decision.genres] }).filter((s) => !FAMILY_KEYS.has(s));
    const origins = [...new Set(decision.evidence.map(({ origin }) => origin))];
    // A decision that doesn't attribute its labels to one origin is joint support.
    const origin = origins.length === 1 ? origins[0]! : "joint-support";
    for (const index of recordings[decision.recording]?.copies ?? [])
      claims.set(index, [...(claims.get(index) ?? []), { origin, styles }]);
  }
  const featureCache = existsSync(FEATURES);
  const features = new Map<number, FeatureRow[]>();
  if (featureCache)
    for (const row of (JSON.parse(readFileSync(FEATURES, "utf8")) as { features?: FeatureRow[] })
      .features ?? [])
      for (const index of recordings[row.recording]?.copies ?? [])
        features.set(index, [...(features.get(index) ?? []), row]);

  return {
    featureCache,
    copies: copies.map((copy, index): LibraryCopy => {
      const tagStyles = songStyles({ genre: copy.genre }).filter((s) => !FAMILY_KEYS.has(s));
      const fields: Partial<Record<ProfileField, number>> = {};
      const states: Partial<Record<ProfileField, FieldState>> = {};
      for (const row of features.get(index) ?? [])
        for (const field of PROFILE_FIELDS) {
          const value = row[field];
          if (typeof value === "number" && fields[field] === undefined) fields[field] = value;
          const state = row.states?.[field];
          if (state !== undefined && states[field] === undefined) states[field] = state;
        }
      return {
        ...copy,
        // The frozen aggregate keeps no acquisition origin: nothing is inferred.
        source: "unknown",
        styleClaims: [
          ...(tagStyles.length > 0 ? [{ origin: "library-tag", styles: tagStyles }] : []),
          ...(claims.get(index) ?? []),
        ],
        ...(Object.keys(fields).length > 0 ? { fields } : {}),
        ...(Object.keys(states).length > 0 ? { states } : {}),
      };
    }),
  };
};

const inputHashes = () => ({
  frozenSample: fileSha256(at(FROZEN)),
  replayDecisions: fileSha256(REPLAY),
  featureCache: fileSha256(FEATURES),
});

const hashesBefore = inputHashes();
const frozen = frozenCohort();
const frozenResult = summarizeLibraryBaseline(frozen.copies, { featureCache: frozen.featureCache });
const secondRun = frozenCohort();
const secondResult = summarizeLibraryBaseline(secondRun.copies, {
  featureCache: secondRun.featureCache,
});
const secondRunIdentical = JSON.stringify(frozenResult) === JSON.stringify(secondResult);
if (!secondRunIdentical) fail("A second run over the frozen cohort gave another baseline.");

// --- The growing Library, per device ----------------------------------------------------------

const appData = process.env.APPDATA ?? join(process.env.HOME ?? "", "AppData", "Roaming");
const devices = [
  {
    name: "desktop",
    database: process.env.WAVE_DESKTOP_DB ?? join(appData, "Wave", "wave.db"),
    journal:
      process.env.WAVE_DESKTOP_JOURNAL ?? join(appData, "Wave", "kotlin", "download-jobs-v1"),
  },
  // A copy of the phone's database, when the owner supplies one; never fetched from the phone.
  { name: "phone", database: process.env.WAVE_PHONE_DB, journal: process.env.WAVE_PHONE_JOURNAL },
];

interface DeviceReport {
  readonly status: "measured" | "unavailable";
  readonly downloadJournal?: "read" | "unavailable";
  readonly featureCache?: "available" | "unavailable";
  readonly aggregate?: LibraryBaseline;
  readonly comparedWithFrozen?: ReturnType<typeof compareCohorts>;
}

const measureDevice = (database: string | undefined, journal: string | undefined): DeviceReport => {
  if (database === undefined || !existsSync(database)) return { status: "unavailable" };
  const journalPaths =
    journal !== undefined && existsSync(journal)
      ? downloadJournalPaths(readFileSync(journal))
      : null;
  const db = new DatabaseSync(database, { readOnly: true });
  try {
    // One read transaction: the app may write while this reads.
    db.exec("BEGIN");
    const { copies, featureCache } = readWaveLibrary(db, journalPaths);
    db.exec("COMMIT");
    return {
      status: "measured",
      downloadJournal: journalPaths === null ? "unavailable" : "read",
      featureCache: featureCache ? "available" : "unavailable",
      aggregate: summarizeLibraryBaseline(copies, { featureCache }),
      comparedWithFrozen: compareCohorts(frozen.copies, copies),
    };
  } finally {
    db.close();
  }
};

const deviceReports = Object.fromEntries(
  devices.map(({ name, database, journal }) => [name, measureDevice(database, journal)]),
);

const hashesAfter = inputHashes();
if (JSON.stringify(hashesBefore) !== JSON.stringify(hashesAfter))
  fail("A frozen input changed during the measurement.");

// --- Reports ----------------------------------------------------------------------------------

const report = {
  schemaVersion: 2,
  rulesVersion: GENRE_PILOT_RULES_VERSION,
  inputs: hashesBefore,
  frozenCohort: {
    method:
      "the #2082 frozen sample of the account Library aggregate, grouped by Core's strict recording identity",
    featureCache: frozen.featureCache ? "available" : "unavailable",
    secondRunIdentical,
    aggregate: frozenResult,
  },
  devices: deviceReports,
  notes: [
    "Field states: available has a value; miss is a cached lookup without the field; pending and cleared need an explicit state; unknown is a recording the cache holds nothing about; unavailable means the device has no feature cache.",
    "Complete profile: energy, acousticness and valence together. The lower bound counts each unresolved copy as a recording without one; the upper bound counts each unresolved copy and each identified recording without a miss or clear as potentially complete.",
    "Sources: download is a file the device's download journal names, import a file it doesn't name (a pruned journal entry would also count here), file a file on a device without a journal, saved-stream a Library song without a file on that device, unknown a copy from a source that keeps no origin.",
    "Styles are specific (family keys aside) and supported by the recording's tag or a confirmed recording-level decision; never by artist or album.",
  ],
};
writeFileSync(at("library-profile-baseline.json"), `${JSON.stringify(report, null, 1)}\n`);

const line = (name: string, result: LibraryBaseline): string[] => {
  const core = result.completeCoreProfile;
  const bound = (value: number | null) => (value === null ? "n/a" : `${(value * 100).toFixed(1)}%`);
  return [
    `## ${name}`,
    "",
    `- ${result.copies} copies; ${result.identifiedRecordings} identified recordings (${result.duplicateCopies} duplicate copies); ${result.unresolvedGroups} unresolved groups holding ${result.unresolvedCopies} copies.`,
    `- By source (copies / recordings / unresolved groups): ${
      Object.entries(result.bySource)
        .map(([source, s]) => `${source} ${s.copies}/${s.recordings}/${s.unresolvedGroups}`)
        .join("; ") || "none"
    }.`,
    `- Source overlaps (recordings): ${
      Object.entries(result.sourceOverlaps)
        .map(([sources, n]) => `${sources} ${n}`)
        .join("; ") || "none"
    }.`,
    `- Version-marked recordings: ${
      Object.entries(result.versionMarked)
        .map(([version, n]) => `${version} ${n}`)
        .join("; ") || "none"
    }.`,
    `- Complete energy + acousticness + valence: ${core.recordings} (${percent(core.recordings, result.identifiedRecordings)} of identified); bounds ${bound(core.lowerBound)} (of ${core.lowerDenominator}) to ${bound(core.upperBound)} (of ${core.upperDenominator}).`,
    `- Fields (available/miss/pending/cleared/unknown/unavailable): ${PROFILE_FIELDS.map(
      (field) => {
        const c = result.fields[field];
        return `${field} ${c.available}/${c.miss}/${c.pending}/${c.cleared}/${c.unknown}/${c.unavailable}`;
      },
    ).join("; ")}.`,
    `- Supported specific style: ${result.styles.recordings} (${percent(result.styles.recordings, result.identifiedRecordings)} of identified); by origin (recordings / style names): ${
      Object.entries(result.styles.byOrigin)
        .map(([origin, s]) => `${origin} ${s.recordings}/${s.styles}`)
        .join("; ") || "none"
    }; ${result.styles.multipleOrigins} with more than one origin.`,
    "",
  ];
};

writeFileSync(
  at("library-profile-baseline.md"),
  [
    "# Library profile baseline (#2152)",
    "",
    `Rules ${GENRE_PILOT_RULES_VERSION}. Frozen sample SHA-256 ${hashesBefore.frozenSample}. A second run over the frozen cohort gave the identical baseline: ${secondRunIdentical ? "yes" : "no"}.`,
    "",
    ...line(`Frozen cohort (feature cache ${report.frozenCohort.featureCache})`, frozenResult),
    ...Object.entries(deviceReports).flatMap(([name, device]) =>
      device.aggregate === undefined
        ? [`## ${name}`, "", "- Unavailable: no database on this machine.", ""]
        : [
            ...line(
              `${name} Library now (download journal ${device.downloadJournal}, feature cache ${device.featureCache})`,
              device.aggregate,
            ),
            `- Against the frozen cohort: ${device.comparedWithFrozen!.shared} recordings in both, ${device.comparedWithFrozen!.onlyCurrent} only here, ${device.comparedWithFrozen!.onlyFrozen} only in the cohort, ${device.comparedWithFrozen!.unresolvedGroups} unresolved groups.`,
            "",
          ],
    ),
    ...report.notes.map((note) => `- ${note}`),
    "",
  ].join("\n"),
);
process.stdout.write(`Wrote library-profile-baseline.json and .md to ${dir}.\n`);
