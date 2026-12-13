// Replays the recorded Apple and Deezer answers for the pilot's gaps through Core's names and
// evidence rules, offline (#2102), then the genre hints (#2108): the artists' recorded genres and
// derived works' original songs.
//   node scripts/genre-pilot/replay.ts
// Reads WAVE_GENRE_PILOT_DIR (default ~/.wave/genre-pilot): the fill step's decisions, the frozen
// sample, the recorded answers in apple-check/results.json and deezer-check/results.json, and the
// recorded artist genres in more-sources/analysis.json when it is there.
// Writes replay-decisions.json, replay-report.json, replay-report.md and hints-check.md there and
// nowhere else. Core decides; this file reads, joins and counts.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  GENRE_DECISION_REASONS,
  GENRE_EVIDENCE_RULES,
  GENRE_FAMILIES,
  GENRE_PILOT_RULES_VERSION,
  decideGenre,
  derivedGenreClaims,
  genreFamily,
  guardedArtistClaim,
  isUploaderCredit,
  songFamilies,
  sourceGenreLabels,
  splitCredit,
  type GenreClaim,
  type GenreDecision,
  type GenreOutcome,
  type KnownSong,
} from "../../packages/core/src/index.ts";
import { fail, fileSha256, percent, pilotDir, readFrozenSample } from "./io.ts";

const APPLE = join("apple-check", "results.json");
const DEEZER = join("deezer-check", "results.json");
const FILL = "fill-decisions.json";
const DECISIONS = "replay-decisions.json";
const REPORT_JSON = "replay-report.json";
const REPORT_MD = "replay-report.md";
const ARTISTS = join("more-sources", "analysis.json");
const HINTS_CHECK = "hints-check.md";
/** Artist hints listed for the hand check. */
const HINTS_TO_CHECK = 20;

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
const withArtists = existsSync(join(dir, ARTISTS));
const inputs = [APPLE, DEEZER, FILL, "frozen-sample.json", ...(withArtists ? [ARTISTS] : [])];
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

const claimsOfGap = (gap: FillDecision): GenreClaim[] => {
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
  return claims;
};
const decide = (gap: FillDecision): GenreDecision => decideGenre({ claims: claimsOfGap(gap) });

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

const base = gaps.map((gap) => ({ gap, decision: decide(gap) }));

// Genre hints (#2108). The artists' genres were recorded for some gaps only (more-sources): Apple's
// primary genre of each credited artist, the first one kept as the app asks, and the majority
// genres of the Deezer artist's albums. They hold no catalogue titles, so the homonym guard
// can't run here; the uploader guard does.
interface ArtistRow {
  readonly recording: number;
  readonly ev: {
    readonly artistItunes?: { readonly genres: readonly string[] };
    readonly artistDeezer?: { readonly genres: readonly string[] };
  };
}
const artistRows = new Map(
  (withArtists ? readJson<{ rows: ArtistRow[] }>(ARTISTS).rows : []).map((row) => [
    row.recording,
    row,
  ]),
);
const recordingOf = (gap: FillDecision) => {
  const first = copies[gap.copies[0]!]!;
  return { title: first.title, credit: first.credit, album: first.album ?? null };
};
// The listener's songs with a genre: a Library label, or a gap the replay confirmed.
const confirmedGenres = new Map(
  base.flatMap(({ gap, decision }) =>
    decision.outcome === "confirmed" ? [[gap.recording, decision.genres] as const] : [],
  ),
);
const library: KnownSong[] = fill.flatMap((recording) => {
  const genres =
    recording.before.length > 0 ? recording.before : confirmedGenres.get(recording.recording);
  return genres === undefined ? [] : [{ ...recordingOf(recording), genres }];
});
const artistClaims = (gap: FillDecision): GenreClaim[] => {
  const row = artistRows.get(gap.recording);
  if (row === undefined) return [];
  const recording = recordingOf(gap);
  const [artist = recording.credit] = artistsOf(gap);
  const signals = { artists: artistsOf(gap), artistLean: artistLean(gap) };
  const read = (names: readonly string[]) => {
    const labels = sourceGenreLabels(names, signals);
    return labels.genres.length > 0 ? labels.genres : labels.hints;
  };
  const claims = [
    { origin: "apple-artist", names: (row.ev.artistItunes?.genres ?? []).slice(0, 1) },
    { origin: "deezer-artist", names: row.ev.artistDeezer?.genres ?? [] },
  ].map(({ origin, names }) =>
    guardedArtistClaim(
      { source: origin, origin, version: VERSION, rights: "recorded", genres: read(names) },
      artist,
      null,
      recording,
      library,
    ),
  );
  return claims.filter((claim) => claim !== null);
};
const withHints = (gap: FillDecision, withoutHints: GenreDecision): GenreDecision => {
  if (withoutHints.outcome === "confirmed" || withoutHints.outcome === "conflicting")
    return withoutHints;
  const claims = [...claimsOfGap(gap), ...artistClaims(gap)];
  let decision = decideGenre({ claims });
  // As Core's classifyGenre: a derived work's original fills in when only an artist knows it.
  if (decision.outcome === "unknown" || decision.reason === "artistOnly") {
    const derived = derivedGenreClaims(recordingOf(gap), library);
    if (derived.length > 0) decision = decideGenre({ claims: [...claims, ...derived] });
  }
  return decision;
};
const decisions = base.map(({ gap, decision }) => ({
  gap,
  before: decision,
  decision: withHints(gap, decision),
}));
const hintOrigin = (decision: GenreDecision, origin: string) =>
  decision.outcome === "provisional" && decision.evidence.some((used) => used.origin === origin);
const artistHint = (decision: GenreDecision) =>
  hintOrigin(decision, "apple-artist") || hintOrigin(decision, "deezer-artist");
const gained = decisions.filter(
  (x) => x.before.outcome === "unknown" && x.decision.outcome !== "unknown",
);
const hints = {
  recordedArtistAnswers: gaps.filter((gap) => artistRows.has(gap.recording)).length,
  uploaderCredits: gaps.filter(
    (gap) => artistRows.has(gap.recording) && isUploaderCredit(recordingOf(gap)),
  ).length,
  unknownBefore: decisions.filter((x) => x.before.outcome === "unknown").length,
  gainedHint: gained.length,
  gainedFromArtist: gained.filter((x) => artistHint(x.decision)).length,
  gainedFromDerived: gained.filter((x) => hintOrigin(x.decision, "original-song")).length,
  artistHints: decisions.filter((x) => artistHint(x.decision)).length,
  derivedHints: decisions.filter((x) => hintOrigin(x.decision, "original-song")).length,
  changedProvisional: decisions.filter(
    (x) =>
      x.before.outcome === "provisional" &&
      x.before.genres.join("+") !== x.decision.genres.join("+"),
  ).length,
};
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
const outcomesBeforeHints = Object.fromEntries(
  OUTCOMES.map((outcome) => [
    outcome,
    decisions.filter((x) => x.before.outcome === outcome).length,
  ]),
);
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
  outcomesBeforeHints,
  outcomes,
  hints,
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
    decisions.map(({ gap, before: withoutHints, decision }) => {
      const first = copies[gap.copies[0]!]!;
      return {
        recording: gap.recording,
        name: `${first.title} — ${first.credit}`,
        apple: appleNames(gap),
        deezer: deezerNames(gap),
        library: gap.genres,
        artist: {
          apple: artistRows.get(gap.recording)?.ev.artistItunes?.genres ?? [],
          deezer: artistRows.get(gap.recording)?.ev.artistDeezer?.genres ?? [],
        },
        withoutHints: { outcome: withoutHints.outcome, genres: withoutHints.genres },
        ...decision,
      };
    }),
    null,
    1,
  )}\n`,
);
writeFileSync(join(dir, REPORT_JSON), `${JSON.stringify(report, null, 1)}\n`);

// The hand check: artist hints spread over the gaps by a fixed stride, so each run lists the same.
const artistHinted = decisions.filter((x) => artistHint(x.decision));
const stride = Math.max(1, Math.floor(artistHinted.length / HINTS_TO_CHECK));
const toCheck = artistHinted.filter((_, at) => at % stride === 0).slice(0, HINTS_TO_CHECK);
writeFileSync(
  join(dir, HINTS_CHECK),
  [
    "# Artist hints to check by hand",
    "",
    "Mark each: right (the hint is the song's genre or family), wrong, or a homonym or uploader.",
    "",
    "| # | Recording | Song | Hint | Origins | Verdict |",
    "| ---: | ---: | --- | --- | --- | --- |",
    ...toCheck.map(({ gap, decision }, at) => {
      const first = copies[gap.copies[0]!]!;
      const origins = [...new Set(decision.evidence.map((used) => used.origin))].join(", ");
      return `| ${at + 1} | ${gap.recording} | ${first.title} — ${first.credit} | ${decision.genres.join(", ")} | ${origins} | |`;
    }),
    "",
  ].join("\n"),
);

const rows = (counts: Record<string, number>) =>
  Object.entries(counts).map(([key, n]) => `| ${key} | ${n} |`);
writeFileSync(
  join(dir, REPORT_MD),
  [
    "# Genre pilot replay",
    "",
    `Rules ${report.rules.pilot}, evidence rules ${report.rules.evidence}. Recorded Apple and Deezer answers, no network${inputUnchanged ? "; inputs unchanged by this run" : "; inputs CHANGED during this run"}.`,
    "",
    `Of the ${gaps.length} gaps, with the genre hints (#2108) and without them:`,
    "",
    "| Outcome | Gaps | In a Wave family | Without hints |",
    "| --- | ---: | ---: | ---: |",
    ...OUTCOMES.map(
      (outcome) =>
        `| ${outcome} | ${outcomes[outcome]} | ${outcome === "confirmed" || outcome === "provisional" ? inFamily(outcome) : ""} | ${outcomesBeforeHints[outcome]} |`,
    ),
    "",
    `Genre hints: ${hints.gainedHint} of the ${hints.unknownBefore} gaps no source knew gain one (${hints.gainedFromArtist} from the artist, ${hints.gainedFromDerived} from a derived work's original). ${hints.artistHints} decisions rest on an artist hint and ${hints.derivedHints} on a derived work's original; ${hints.changedProvisional} earlier hints changed. Artist genres were recorded for ${hints.recordedArtistAnswers} gaps, ${hints.uploaderCredits} of them under an uploader's credit, which gives none. The recorded artist answers hold no catalogue titles, so the homonym guard isn't applied here.`,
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
