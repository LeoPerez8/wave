/**
 * A recording's genre classification on a device (spec #2100, ticket #2104): the pure parts.
 * Each source's answer is cached per recording with the version of the source it came from;
 * the classification decides from every cached answer (`decideGenre`), so a later pass asks only
 * the sources whose answer is missing or older, and a change of rules decides again offline.
 *
 * A source is one module that turns a recording into an answer (the network part, outside Core)
 * and here, its answer into claims (`genreClaimsOf`). Adding a source adds a case to
 * `GenreSourceAnswer` and to `genreClaimsOf`; nothing else changes shape.
 */

import { appleGenreClaims, type AppleGenreFinding } from "./appleGenreSearch.ts";
import { splitCredit } from "./credits.ts";
import {
  GENRE_EVIDENCE_RULES,
  decideGenre,
  type GenreClaim,
  type GenreDecision,
} from "./genreEvidence.ts";
import {
  artistLeansToBrazilianFunk,
  derivedGenreClaims,
  guardedArtistClaim,
  type KnownSong,
} from "./genreHintClaims.ts";
import { BRAZILIAN_FUNK_FAMILY, NOISE_FAMILY, genreFamily } from "./genreMixes.ts";
import { sourceGenreLabels } from "./genreSourceNames.ts";
import { deezerAlbumGenreClaim } from "./lyricsAndGenre.ts";
import { isNoiseRecording } from "./noiseRecordings.ts";
import { recordingKeyOf, type RecordingMatchSide } from "./recordingMatch.ts";
import {
  provenArtistIds,
  supportedStyles,
  wikidataGenreLabels,
  wikidataStatedGenres,
  type CatalogueArtist,
  type MatchedArtist,
  type ProvenArtist,
  type WikidataArtistGenres,
} from "./wikidataGenres.ts";

/** A recording as its classification sees it: what Core's matcher compares. */
export type GenreRecording = RecordingMatchSide;

/**
 * The version of the classification's rules: the evidence rules and how source names are read.
 * A stored classification of another version is decided again from its cached answers.
 */
export const GENRE_CLASSIFICATION_RULES = `${GENRE_EVIDENCE_RULES}.5`;

/** What Deezer said about a recording (`deezer` source). */
export interface DeezerGenreFinding {
  /** The matched track's album; null when no track is the recording (Core's matcher). */
  readonly albumId: number | null;
  /** Every genre of that album, as Deezer names them. */
  readonly albumGenres: readonly string[];
  /**
   * The genres of each of the first credited artist's albums, as Deezer names them, read when
   * the album gave none; empty otherwise.
   */
  readonly artistAlbumGenres: readonly (readonly string[])[];
  /**
   * The titles of that artist's top songs on Deezer, read with their albums, for the homonym
   * guard (`genreHintClaims.ts`); absent from an answer older than `deezer/2`, which can't tell.
   */
  readonly artistTitles?: readonly string[] | undefined;
  /**
   * The recording's lead artist on Deezer, proven by the matched track (`catalogueArtistOf`); null
   * when no track matched or it credits someone else, absent from an answer older than `deezer/3`.
   */
  readonly artist?: MatchedArtist | null | undefined;
}

/** What Apple said about a recording's first credited artist (`apple-artist` source). */
export interface AppleArtistGenreFinding {
  /** The Apple artist of that name; null when none (or the credit is an uploader's). */
  readonly artistId: number | null;
  /** The artist's primary genre, as Apple names it; null without one. */
  readonly genre: string | null;
  /** The titles of the artist's songs on Apple, for the homonym guard. */
  readonly titles: readonly string[];
}

/** One source's cached answer for one recording, with the source version it came from. */
export type GenreSourceAnswer =
  | {
      readonly source: "deezer";
      readonly version: string;
      /** When it was asked (ms). */
      readonly checkedAt: number;
      readonly finding: DeezerGenreFinding;
    }
  | {
      readonly source: "apple";
      readonly version: string;
      /** When it was asked (ms). */
      readonly checkedAt: number;
      readonly finding: AppleGenreFinding;
    }
  | {
      readonly source: "apple-artist";
      readonly version: string;
      readonly checkedAt: number;
      readonly finding: AppleArtistGenreFinding;
    }
  | {
      /** About the recording's artist: one answer serves all their songs (`genreArtistStep`). */
      readonly source: "wikidata";
      readonly version: string;
      readonly checkedAt: number;
      readonly finding: WikidataArtistGenres;
    };

/** A source as the classification asks it: its name and the version of what it answers. */
export interface GenreSourceVersion {
  readonly source: GenreSourceAnswer["source"];
  readonly version: string;
  /** The source only gives hints: it isn't asked once another source confirms the recording. */
  readonly hint?: boolean | undefined;
  /**
   * The source answers about an artist by a catalogue id (`genreArtistIds`): its answer is kept
   * per artist, and it isn't asked for a recording without one.
   */
  readonly artist?: boolean | undefined;
}

/** The Deezer source's current version: bump it when what it asks or keeps changes. */
export const DEEZER_GENRE_SOURCE: GenreSourceVersion = { source: "deezer", version: "deezer/3" };

/** Apple's artist genre (ticket #2108): a provisional hint about the recording's artist. */
export const APPLE_ARTIST_GENRE_SOURCE: GenreSourceVersion = {
  source: "apple-artist",
  version: "apple-artist/1",
  hint: true,
};

/** The Apple source's current version (iTunes Search API, BR storefront). */
export const APPLE_GENRE_SOURCE: GenreSourceVersion = { source: "apple", version: "apple/2" };

/** Wikidata (ticket #2809): the genre stated on the song, and the artist's genres as a hint. */
export const WIKIDATA_GENRE_SOURCE: GenreSourceVersion = {
  source: "wikidata",
  version: "wikidata/1",
  artist: true,
};

/** The sources the classification asks, in the order it asks them. */
export const GENRE_SOURCES: readonly GenreSourceVersion[] = [
  DEEZER_GENRE_SOURCE,
  WIKIDATA_GENRE_SOURCE,
  APPLE_GENRE_SOURCE,
  APPLE_ARTIST_GENRE_SOURCE,
];

/**
 * The version a stored classification is current at: the rules and every source's version. A
 * classification of another one is decided again, asking only the sources whose answer is older.
 */
export const genreClassificationVersion = (
  sources: readonly GenreSourceVersion[] = GENRE_SOURCES,
): string => [GENRE_CLASSIFICATION_RULES, ...sources.map((source) => source.version)].join(" ");

const DEEZER_RIGHTS = "Deezer API Terms of Use, read on the listener's own device.";
const APPLE_RIGHTS = "iTunes Search API terms, read on the listener's own device.";

const WIKIDATA_RIGHTS = "Wikidata, CC0.";

/** An artist's genre takes at least this share of their albums; rarer ones are dropped. */
const ARTIST_SHARE = 0.5;

/** The credited artists of [recording], for the Brazilian funk signals. */
const artistsOf = (recording: GenreRecording): string[] => splitCredit(recording.credit);

/**
 * The genres most of an artist's albums carry ([albums], each a list of labels): those on at
 * least half of the albums with any, each once, in the order met.
 */
const artistGenres = (albums: readonly (readonly string[])[]): string[] => {
  const tagged = albums.filter((genres) => genres.length > 0);
  const counts = new Map<string, { label: string; albums: number }>();
  for (const genres of tagged)
    for (const label of new Set(genres)) {
      const key = label.toLowerCase();
      const entry = counts.get(key) ?? { label, albums: 0 };
      entry.albums += 1;
      counts.set(key, entry);
    }
  return [...counts.values()]
    .filter((entry) => entry.albums >= tagged.length * ARTIST_SHARE)
    .map((entry) => entry.label);
};

/** The genre names [answer] gives about the recording itself (not its artist). */
const recordingNamesOf = (
  answer: GenreSourceAnswer,
  recording: GenreRecording,
): readonly string[] => {
  switch (answer.source) {
    case "deezer":
      return answer.finding.albumId === null ? [] : answer.finding.albumGenres;
    case "apple":
      return answer.finding.genreNames;
    case "apple-artist":
      return [];
    case "wikidata":
      return wikidataStatedGenres(answer.finding.songs, recording);
  }
};

/** Whether [names] name Brazilian funk outright ("Baile Funk", "Funk Carioca"). */
const namesBrazilianFunk = (names: readonly string[]): boolean =>
  names.some((name) => genreFamily(name)?.key === BRAZILIAN_FUNK_FAMILY.key);

/**
 * The Brazilian funk signals (`BrazilianFunkSignals`) for [recording]: its credits, its artist's
 * lean in the Library, and whether another source's answer ([others]) names Brazilian funk.
 */
const funkSignalsOf = (
  recording: GenreRecording,
  library: readonly KnownSong[],
  others: readonly GenreSourceAnswer[],
) => ({
  artists: artistsOf(recording),
  artistLean: artistLeansToBrazilianFunk(recording, library),
  otherSource: others.some((other) => namesBrazilianFunk(recordingNamesOf(other, recording))),
});

const deezerClaims = (
  finding: DeezerGenreFinding,
  version: string,
  recording: GenreRecording,
  library: readonly KnownSong[],
  others: readonly GenreSourceAnswer[],
): readonly GenreClaim[] => {
  const signals = funkSignalsOf(recording, library, others);
  const claims: GenreClaim[] = [];
  if (finding.albumId !== null) {
    const album = sourceGenreLabels(finding.albumGenres, signals);
    const claim = deezerAlbumGenreClaim(finding.albumId, album, version);
    if (claim !== null) claims.push(claim);
    if (album.hints.length > 0)
      claims.push({
        source: "deezer",
        origin: "deezer-album",
        version,
        rights: DEEZER_RIGHTS,
        scope: "albumEdition",
        edition: null,
        genres: album.hints,
      });
  }
  const artist = artistGenres(
    finding.artistAlbumGenres.map((names) => {
      const labels = sourceGenreLabels(names, signals);
      return labels.genres.length > 0 ? labels.genres : labels.hints;
    }),
  );
  const [credited] = artistsOf(recording);
  const artistClaim = guardedArtistClaim(
    { source: "deezer", origin: "deezer-artist", version, rights: DEEZER_RIGHTS, genres: artist },
    credited ?? recording.credit,
    finding.artistTitles,
    recording,
    library,
  );
  if (artistClaim !== null) claims.push(artistClaim);
  return claims;
};

const appleArtistClaims = (
  finding: AppleArtistGenreFinding,
  version: string,
  recording: GenreRecording,
  library: readonly KnownSong[],
  others: readonly GenreSourceAnswer[],
): readonly GenreClaim[] => {
  if (finding.genre === null) return [];
  const labels = sourceGenreLabels([finding.genre], funkSignalsOf(recording, library, others));
  const [credited] = artistsOf(recording);
  const claim = guardedArtistClaim(
    {
      source: "apple-artist",
      origin: "apple-artist",
      version,
      rights: APPLE_RIGHTS,
      genres: labels.genres.length > 0 ? labels.genres : labels.hints,
    },
    credited ?? recording.credit,
    finding.titles,
    recording,
    library,
  );
  return claim === null ? [] : [claim];
};

/** What the ranking of an artist's styles reads (`supportedStyles`). */
type StyleSupport = Pick<GenreClassificationInput, "artistIndex" | "fileTag">;

const wikidataClaims = (
  finding: WikidataArtistGenres,
  version: string,
  recording: GenreRecording,
  library: readonly KnownSong[],
  others: readonly GenreSourceAnswer[],
  support: StyleSupport,
): readonly GenreClaim[] => {
  const signals = funkSignalsOf(recording, library, others);
  const base = { source: "wikidata", version, rights: WIKIDATA_RIGHTS } as const;
  const stated = sourceGenreLabels(
    wikidataGenreLabels(wikidataStatedGenres(finding.songs, recording)),
    signals,
  );
  const styles = sourceGenreLabels(wikidataGenreLabels(finding.genres), signals);
  // The artist's id is proven by a match, so no catalogue titles are needed to tell a homonym.
  const style = guardedArtistClaim(
    {
      ...base,
      origin: "wikidata-artist",
      genres: supportedStyles(
        styles.genres.length > 0 ? styles.genres : styles.hints,
        support.artistIndex ?? [],
        support.fileTag ?? [],
      ),
    },
    recording.credit,
    null,
    recording,
    library,
  );
  const song = { ...base, origin: "wikidata-song", scope: "recording" } as const;
  return [
    ...(stated.genres.length > 0 ? [{ ...song, reliable: true, genres: stated.genres }] : []),
    ...(stated.hints.length > 0 ? [{ ...song, genres: stated.hints }] : []),
    ...(style === null ? [] : [style]),
  ];
};

/**
 * The claims [answer] makes about [recording]'s genres, its names read as Wave's labels
 * (`sourceGenreLabels`). Deezer: every genre of the matched album edition (a provisional hint
 * when only a funk name with one signal gives one), and, when the album gave none, the genres
 * most of the artist's albums carry, about the artist. Apple: a strict match's primary genre,
 * a reliable recording claim (`appleGenreClaims`). Apple's artist: its primary genre, about the
 * artist, asked only while nothing confirms the recording. Wikidata: the genre stated on the song
 * itself, a reliable recording claim, and the artist's genres that have [support]
 * (`supportedStyles`), about the artist. An artist claim is dropped for an
 * uploader's credit or a homonym, judged against the listener's songs in [library]
 * (`genreHintClaims.ts`), which also say whether the artist leans to Brazilian funk; the
 * recording's answers from [others] (other sources) say whether another source names it.
 */
export const genreClaimsOf = (
  answer: GenreSourceAnswer,
  recording: GenreRecording,
  library: readonly KnownSong[] = [],
  others: readonly GenreSourceAnswer[] = [],
  support: StyleSupport = {},
): readonly GenreClaim[] => {
  switch (answer.source) {
    case "deezer":
      return deezerClaims(answer.finding, answer.version, recording, library, others);
    case "apple":
      return appleGenreClaims(
        answer.finding.genreNames,
        funkSignalsOf(recording, library, others),
        answer.version,
      );
    case "apple-artist":
      return appleArtistClaims(answer.finding, answer.version, recording, library, others);
    case "wikidata":
      return wikidataClaims(answer.finding, answer.version, recording, library, others, support);
  }
};

/** Everything a device knows about one recording's genre. */
export interface GenreClassificationInput {
  readonly recording: GenreRecording;
  /** The genre the listener picked by hand. */
  readonly manualPrimary?: string | null | undefined;
  /** The values of the file's genre tag (a Library copy's own genre). */
  readonly fileTag?: readonly string[] | null | undefined;
  /** Each source's cached answer. */
  readonly answers: readonly GenreSourceAnswer[];
  /**
   * The listener's songs by the recording's credited artists and, for a derived work, by the
   * artists its title names (`genreLibraryArtists`), with the genres the Library files them under.
   */
  readonly library?: readonly KnownSong[] | undefined;
  /** The label of each of the artist's songs in the Last.fm 2020 index: a style's support. */
  readonly artistIndex?: readonly string[] | undefined;
  /** The artist an `artist` source is still to be asked about (`genreArtistStep`). */
  readonly askArtist?: CatalogueArtist | null | undefined;
}

/**
 * The ids to ask an `artist` source about [recording]'s artist by, in order: the ones its own
 * Deezer and Apple answers ([answers]) proved, else the ones the listener's other songs by that
 * artist proved ([others]). None from a name alone, nor when [others] hold two homonyms.
 */
export const genreArtistIds = (
  recording: GenreRecording,
  answers: readonly GenreSourceAnswer[],
  others: readonly ProvenArtist[] = [],
): CatalogueArtist[] =>
  provenArtistIds(
    recording,
    answers.flatMap((answer): ProvenArtist[] => {
      if (answer.source !== "deezer" && answer.source !== "apple") return [];
      const { artist } = answer.finding;
      return artist == null ? [] : [{ ...artist, catalogue: answer.source }];
    }),
    others,
  );

/**
 * What an `artist` [source] says by the first of [ids] it knows somebody by, and the id to ask it
 * next: one without an answer ([answerOf]) at its version, while the ones before found nobody.
 */
export const genreArtistStep = (
  ids: readonly CatalogueArtist[],
  source: GenreSourceVersion,
  answerOf: (artist: CatalogueArtist) => GenreSourceAnswer | null,
): { readonly answer: GenreSourceAnswer | null; readonly ask: CatalogueArtist | null } => {
  for (const id of ids) {
    const answer = answerOf(id);
    if (answer === null || answer.version !== source.version) return { answer, ask: id };
    if (answer.source === "wikidata" && answer.finding.known) return { answer, ask: null };
  }
  return { answer: null, ask: null };
};

/** What to do for one recording: its decision now, and the sources still to ask. */
export interface GenreClassificationStep {
  readonly decision: GenreDecision;
  /** Sources without an answer at their current version; none once the listener's choice or a file tag decides. */
  readonly ask: readonly GenreSourceVersion[];
}

/** Sleep noise, confirmed by the names alone: a fill on this device, as a catalogue's is. */
const NOISE_DECISION: GenreDecision = {
  outcome: "confirmed",
  genres: [NOISE_FAMILY.name],
  evidence: [
    { source: "names", origin: "names", version: null, rights: "listener", scope: "recording" },
  ],
  reason: "noise",
  local: false,
};

/**
 * [input]'s classification: decided by `decideGenre` from the listener's choice, the file tag
 * and every cached answer's claims; and which of [sources] to ask next (those without an answer
 * at their version, a hint source only while nothing confirms the recording, and an artist source
 * only with an artist to ask about). The listener's choice and a file tag always win, so with either
 * nothing is asked. Without them, sleep noise (`isNoiseRecording`) is Noise whatever the sources
 * say, and nothing is asked. When nothing but an artist claim gives a genre, a derived work takes the genres of the
 * known songs its title names (`derivedGenreClaims`), a provisional hint.
 */
export const classifyGenre = (
  input: GenreClassificationInput,
  sources: readonly GenreSourceVersion[] = GENRE_SOURCES,
): GenreClassificationStep => {
  const library = input.library ?? [];
  const own = decideGenre({
    manualPrimary: input.manualPrimary,
    fileTag: input.fileTag,
    claims: [],
  });
  if (own.local) return { decision: own, ask: [] };
  if (isNoiseRecording(input.recording, library)) return { decision: NOISE_DECISION, ask: [] };
  const claims = input.answers.flatMap((answer) =>
    genreClaimsOf(
      answer,
      input.recording,
      library,
      input.answers.filter((other) => other.source !== answer.source),
      input,
    ),
  );
  const decide = (extra: readonly GenreClaim[]) => decideGenre({ claims: [...claims, ...extra] });
  let decision = decide([]);
  if (decision.outcome === "unknown" || decision.reason === "artistOnly") {
    const derived = derivedGenreClaims(input.recording, library);
    if (derived.length > 0) decision = decide(derived);
  }
  const ask = sources.filter(
    (source) =>
      !(source.hint === true && decision.outcome === "confirmed") &&
      (source.artist === true
        ? input.askArtist != null
        : !input.answers.some(
            (answer) => answer.source === source.source && answer.version === source.version,
          )),
  );
  return { decision, ask };
};

/**
 * The genres a classification gives the places Wave reads a genre (Library genres, Stats, Genre
 * mixes, Magic Queue): a confirmed catalogue decision's genres, else none. A provisional one is
 * a hint and stays out; the listener's choice and a file tag are already the recording's own.
 */
export const shownGenresOf = (decision: GenreDecision): readonly string[] =>
  decision.outcome === "confirmed" && !decision.local ? decision.genres : [];

/** The key one recording's copies share (`recordingKeyOf`); null when it can't be keyed. */
export const genreRecordingKey = (recording: GenreRecording): string | null =>
  recordingKeyOf(recording);

/** A recording the background pass may classify. */
export interface GenrePassCandidate {
  /** Counted plays over its history. */
  readonly countedPlays: number;
  /** When its latest counted play started (ms); null without one. */
  readonly lastCountedAt: number | null;
}

/**
 * [candidates] in the order the background pass classifies them: most counted plays first,
 * then the most recently played, then as given.
 */
export const genrePassOrder = <C extends GenrePassCandidate>(candidates: readonly C[]): C[] =>
  candidates
    .map((candidate, at) => ({ candidate, at }))
    .sort(
      (a, b) =>
        b.candidate.countedPlays - a.candidate.countedPlays ||
        (b.candidate.lastCountedAt ?? -1) - (a.candidate.lastCountedAt ?? -1) ||
        a.at - b.at,
    )
    .map(({ candidate }) => candidate);

/** Failed lookups in a row on one host that pause it. */
export const GENRE_HOST_FAILURES_TO_PAUSE = 3;

/** How long a host is left alone after `GENRE_HOST_FAILURES_TO_PAUSE` failures in a row. */
export const GENRE_HOST_PAUSE_MS = 10 * 60_000;

/** One host's lookups as the queue tracks them. */
export interface GenreHostState {
  readonly failures: number;
  /** Until when the host is paused (ms); null when it isn't. */
  readonly pausedUntil: number | null;
}

export const GENRE_HOST_READY: GenreHostState = { failures: 0, pausedUntil: null };

/**
 * A host's state once a lookup at [now] [succeeded] or failed: an answer resets the failures,
 * and the third failure in a row pauses the host for `GENRE_HOST_PAUSE_MS`.
 */
export const genreHostAfter = (
  state: GenreHostState,
  succeeded: boolean,
  now: number,
): GenreHostState => {
  if (succeeded) return GENRE_HOST_READY;
  const failures = state.failures + 1;
  return failures >= GENRE_HOST_FAILURES_TO_PAUSE
    ? { failures: 0, pausedUntil: now + GENRE_HOST_PAUSE_MS }
    : { failures, pausedUntil: state.pausedUntil };
};

/** Whether an HTTP [status] is a host turning lookups away (403, 429), which pauses it at once. */
export const genreHostRefusal = (status: number): boolean => status === 403 || status === 429;

/** A host's state once it turned a lookup away at [now] (`genreHostRefusal`): paused at once. */
export const genreHostRefused = (now: number): GenreHostState => ({
  failures: 0,
  pausedUntil: now + GENRE_HOST_PAUSE_MS,
});

/** Whether a host in [state] may be asked at [now]. */
export const genreHostOpen = (state: GenreHostState, now: number): boolean =>
  state.pausedUntil === null || now >= state.pausedUntil;
