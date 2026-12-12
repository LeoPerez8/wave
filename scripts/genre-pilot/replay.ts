// Replays the recorded Apple and Deezer answers for the pilot's gaps through Core's names and
// evidence rules, offline (#2102).
//   node scripts/genre-pilot/replay.ts
// Reads WAVE_GENRE_PILOT_DIR (default ~/.wave/genre-pilot): the fill step's decisions, the frozen
// sample, and the recorded answers in apple-check/results.json and deezer-check/results.json.
// Writes replay-decisions.json, replay-report.json and replay-report.md there and nowhere else.
// Core decides; this file reads, joins and counts.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  GENRE_DECISION_REASONS,
  GENRE_EVIDENCE_RULES,
  GENRE_FAMILIES,
  GENRE_PILOT_RULES_VERSION,
  decideGenre,
  genreFamily,
  songFamilies,
  sourceGenreLabels,
  splitCredit,
  type GenreClaim,
  type GenreDecision,
  type GenreOutcome,
} from "../../packages/core/src/index.ts";
import { fail, fileSha256, percent, pilotDir, readFrozenSample } from "./io.ts";

const APPLE = join("apple-check", "results.json");
const DEEZER = join("deezer-check", "results.json");
const FILL = "fill-decisions.json";
const DECISIONS = "replay-decisions.json";
const REPORT_JSON = "replay-report.json";
const REPORT_MD = "replay-report.md";

/** Apple's recorded answer for one gap: a strict match's genre, several, or none. */
interface AppleAnswer {
  readonly status: "genre" | "ambiguous" | "noMatch";
  readonly genreNames?: readonly string[];
}

/** Deezer's recorded answer for one gap: the matched album's genres, or why there are none. */
interface DeezerAnswer {
  readonly status: "genre" | "noGenre" | "noMatch";
  readonly genres?: readonly string[];
}

interface Recorded<A> {
  readonly recording: number;
  readonly credit: string;
  readonly apple?: A;
  readonly deezer?: A;
}

/** One recording's decision from the fill step: the Library label evidence it found. */
interface FillDecision {
  readonly recording: number;
  readonly copies: readonly number[];
  readonly before: readonly string[];
  readonly genres: readonly string[];
  readonly evidence: readonly {
    readonly source: string;
    readonly origin: string;
    readonly version: string | null;
    readonly rights: string;
    readonly scope: GenreClaim["scope"];
  }[];
}

const dir = pilotDir();
const readJson = <T>(name: string): T => {
  const path = join(dir, name);
  if (!existsSync(path)) return fail(`No ${name} in ${dir}.`);
  return JSON.parse(readFileSync(path, "utf8").replace(/^﻿/, "")) as T;
};
const inputs = [APPLE, DEEZER, FILL, "frozen-sample.json"];
const before = inputs.map((name) => fileSha256(join(dir, name)));

const { copies } = readFrozenSample(dir);
const fill = readJson<{ decisions: FillDecision[] }>(FILL).decisions;
const apple = new Map(
  readJson<{ results: Recorded<AppleAnswer>[] }>(APPLE).results.map((r) => [r.recording, r]),
);
const deezer = new Map(
  readJson<{ results: Recorded<DeezerAnswer>[] }>(DEEZER).results.map((r) => [r.recording, r]),
);
const gaps = fill.filter((d) => d.before.length === 0);
if (gaps.some((gap) => !apple.has(gap.recording) || !deezer.has(gap.recording)))
  fail("The recorded answers don't cover every gap: run the Apple and Deezer checks again.");

const BRAZILIAN_FUNK = genreFamily("Funk Carioca")!.key;
const CURATED = new Set(GENRE_FAMILIES.map((family) => family.key));
const artistKey = (artist: string) =>
  artist
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/^(mc|dj)\.?\s+/, "")
    .replace(/[^\p{L}\p{N}]/gu, "");
const artistsOf = (recording: FillDecision) => splitCredit(copies[recording.copies[0]!]!.credit);
const namesBrazilianFunk = (names: readonly string[]) =>
  songFamilies({ genres: [...names] }).some((family) => family.key === BRAZILIAN_FUNK);
const appleNames = (gap: FillDecision) => apple.get(gap.recording)!.apple?.genreNames ?? [];
const deezerNames = (gap: FillDecision) => deezer.get(gap.recording)!.deezer?.genres ?? [];

// The artists another recording shows as Brazilian funk: a Library label, or a gap's own answer.
const funkArtists = new Map<string, Set<number>>();
for (const recording of fill) {
  const own =
    recording.before.length > 0
      ? recording.before
      : [...appleNames(recording), ...deezerNames(recording), ...recording.genres];
  if (!namesBrazilianFunk(own)) continue;
  for (const artist of artistsOf(recording)) {
    const key = artistKey(artist);
    if (!funkArtists.has(key)) funkArtists.set(key, new Set());
    funkArtists.get(key)!.add(recording.recording);
  }
}
const artistLean = (gap: FillDecision) =>
  artistsOf(gap).some((artist) =>
    [...(funkArtists.get(artistKey(artist)) ?? [])].some((other) => other !== gap.recording),
  );

const VERSION = "recorded 2026-12-12";

/** A claim from one source's names: its labels, and its hints as a claim that can't confirm. */
const claimsOf = (
  base: Omit<GenreClaim, "genres">,
  labels: { genres: readonly string[]; hints: readonly string[] },
): GenreClaim[] => [
  ...(labels.genres.length > 0 ? [{ ...base, genres: labels.genres }] : []),
  ...(labels.hints.length > 0
    ? [{ ...base, reliable: false, edition: null, genres: labels.hints }]
    : []),
];

const decide = (gap: FillDecision): GenreDecision => {
  const signals = (others: readonly string[]) => ({
    artists: artistsOf(gap),
    artistLean: artistLean(gap),
    otherSource: namesBrazilianFunk(others),
  });
  const a = appleNames(gap);
  const d = deezerNames(gap);
  const library = gap.genres;
  const claims: GenreClaim[] = [];
  const dz = sourceGenreLabels(d, signals([...a, ...library]));
  claims.push(
    ...claimsOf(
      {
        source: "deezer",
        origin: "deezer-album",
        version: VERSION,
        rights: "Deezer API Terms of Use",
        scope: "albumEdition",
      },
      dz,
    ),
  );
  for (const evidence of gap.evidence)
    claims.push(
      ...claimsOf(
        { ...evidence, version: evidence.version ?? "" },
        sourceGenreLabels(library, signals([...a, ...d])),
      ),
    );
  // Apple: a strict match's primary genre is a reliable recording claim. Several matches with
  // different names claim only when their labels share one family.
  const ap = sourceGenreLabels(a, signals([...d, ...library]));
  const families = new Set(ap.genres.map((genre) => genreFamily(genre)?.key));
  if (ap.genres.length > 0 && families.size === 1)
    claims.push({
      source: "apple-search",
      origin: "apple",
      version: VERSION,
      rights: "iTunes Search API",
      scope: "recording",
      reliable: true,
      genres: ap.genres,
    });
  claims.push(
    ...claimsOf(
      {
        source: "apple-search",
        origin: "apple",
        version: VERSION,
        rights: "iTunes Search API",
        scope: "recording",
      },
      { genres: [], hints: ap.hints },
    ),
  );
  return decideGenre({ claims });
};

const familyName = (genre: string) => {
  const family = genreFamily(genre);
  return family !== null && CURATED.has(family.key) ? family.name : null;
};
/** The decision's families joined ("Pop+Rock"), or null when a genre is in none of Core's. */
const familiesOf = (decision: GenreDecision): string | null => {
  const names = decision.genres.map(familyName);
  if (names.length === 0 || names.some((name) => name === null)) return null;
  return [...new Set(names)].toSorted().join("+");
};

const decisions = gaps.map((gap) => ({ gap, decision: decide(gap) }));
const OUTCOMES: readonly GenreOutcome[] = ["confirmed", "provisional", "conflicting", "unknown"];
const count = <T>(items: readonly T[], key: (item: T) => string | null) => {
  const counts = new Map<string, number>();
  for (const item of items) {
    const k = key(item);
    if (k !== null) counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return Object.fromEntries([...counts].toSorted((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)));
};
const of = (outcome: GenreOutcome) => decisions.filter((x) => x.decision.outcome === outcome);
const outcomes = Object.fromEntries(OUTCOMES.map((outcome) => [outcome, of(outcome).length]));
const inFamily = (outcome: GenreOutcome) =>
  of(outcome).filter((x) => familiesOf(x.decision) !== null).length;
const brazilianFunk = (outcome: GenreOutcome) =>
  of(outcome).filter((x) =>
    x.decision.genres.some((genre) => genreFamily(genre)?.key === BRAZILIAN_FUNK),
  ).length;
const after = inputs.map((name) => fileSha256(join(dir, name)));
const inputUnchanged = after.every((sha, at) => sha === before[at]);

const report = {
  rules: { pilot: GENRE_PILOT_RULES_VERSION, evidence: GENRE_EVIDENCE_RULES },
  inputs: Object.fromEntries(inputs.map((name, at) => [name, before[at]])),
  inputUnchanged,
  gaps: gaps.length,
  outcomes,
  confirmedInFamily: inFamily("confirmed"),
  provisionalInFamily: inFamily("provisional"),
  brazilianFunk: {
    confirmed: brazilianFunk("confirmed"),
    provisional: brazilianFunk("provisional"),
  },
  reasons: count(decisions, (x) => `${x.decision.outcome}/${x.decision.reason}`),
  confirmedByFamily: count(of("confirmed"), (x) => familiesOf(x.decision) ?? "outside a family"),
  provisionalByFamily: count(
    of("provisional"),
    (x) => familiesOf(x.decision) ?? "outside a family",
  ),
};

writeFileSync(
  join(dir, DECISIONS),
  `${JSON.stringify(
    decisions.map(({ gap, decision }) => {
      const first = copies[gap.copies[0]!]!;
      return {
        recording: gap.recording,
        name: `${first.title} — ${first.credit}`,
        apple: appleNames(gap),
        deezer: deezerNames(gap),
        library: gap.genres,
        ...decision,
      };
    }),
    null,
    1,
  )}\n`,
);
writeFileSync(join(dir, REPORT_JSON), `${JSON.stringify(report, null, 1)}\n`);

const rows = (counts: Record<string, number>) =>
  Object.entries(counts).map(([key, n]) => `| ${key} | ${n} |`);
writeFileSync(
  join(dir, REPORT_MD),
  [
    "# Genre pilot replay",
    "",
    `Rules ${report.rules.pilot}, evidence rules ${report.rules.evidence}. Recorded Apple and Deezer answers, no network${inputUnchanged ? "; inputs unchanged by this run" : "; inputs CHANGED during this run"}.`,
    "",
    `Of the ${gaps.length} gaps:`,
    "",
    "| Outcome | Gaps | In a Wave family |",
    "| --- | ---: | ---: |",
    ...OUTCOMES.map(
      (outcome) =>
        `| ${outcome} | ${outcomes[outcome]} | ${outcome === "confirmed" || outcome === "provisional" ? inFamily(outcome) : ""} |`,
    ),
    "",
    `Confirmed in a Wave family: ${report.confirmedInFamily} of ${gaps.length} (${percent(report.confirmedInFamily, gaps.length)}).`,
    `Brazilian funk: ${report.brazilianFunk.confirmed} confirmed, ${report.brazilianFunk.provisional} provisional.`,
    "",
    "| Confirmed family | Gaps |",
    "| --- | ---: |",
    ...rows(report.confirmedByFamily),
    "",
    "| Provisional family | Gaps |",
    "| --- | ---: |",
    ...rows(report.provisionalByFamily),
    "",
    "| Outcome / reason | Gaps |",
    "| --- | ---: |",
    ...GENRE_DECISION_REASONS.flatMap((reason) =>
      OUTCOMES.flatMap((outcome) => {
        const n = report.reasons[`${outcome}/${reason}`];
        return n === undefined ? [] : [`| ${outcome} / \`${reason}\` | ${n} |`];
      }),
    ),
    "",
    `Every decision, with the names each source gave, is in \`${DECISIONS}\`. It names songs, so it stays here.`,
    "",
  ].join("\n"),
);

process.stdout.write(
  `${JSON.stringify({ inputUnchanged, outcomes, confirmedInFamily: report.confirmedInFamily })}\n`,
);
if (!inputUnchanged) process.exit(1);
