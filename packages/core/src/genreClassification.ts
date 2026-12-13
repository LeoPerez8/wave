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
import { sourceGenreLabels } from "./genreSourceNames.ts";
import { deezerAlbumGenreClaim } from "./lyricsAndGenre.ts";
import { recordingKeyOf, type RecordingMatchSide } from "./recordingMatch.ts";

/** A recording as its classification sees it: what Core's matcher compares. */
export type GenreRecording = RecordingMatchSide;

/**
 * The version of the classification's rules: the evidence rules and how source names are read.
 * A stored classification of another version is decided again from its cached answers.
 */
export const GENRE_CLASSIFICATION_RULES = `${GENRE_EVIDENCE_RULES}.1`;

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
    };

/** A source as the classification asks it: its name and the version of what it answers. */
export interface GenreSourceVersion {
  readonly source: GenreSourceAnswer["source"];
  readonly version: string;
}

/** The Deezer source's current version: bump it when what it asks or keeps changes. */
export const DEEZER_GENRE_SOURCE: GenreSourceVersion = { source: "deezer", version: "deezer/1" };

/** The Apple source's current version (iTunes Search API, BR storefront). */
export const APPLE_GENRE_SOURCE: GenreSourceVersion = { source: "apple", version: "apple/1" };

/** The sources the classification asks, in the order it asks them. */
export const GENRE_SOURCES: readonly GenreSourceVersion[] = [
  DEEZER_GENRE_SOURCE,
  APPLE_GENRE_SOURCE,
];

/**
 * The version a stored classification is current at: the rules and every source's version. A
 * classification of another one is decided again, asking only the sources whose answer is older.
 */
export const genreClassificationVersion = (
  sources: readonly GenreSourceVersion[] = GENRE_SOURCES,
): string => [GENRE_CLASSIFICATION_RULES, ...sources.map((source) => source.version)].join(" ");

const DEEZER_RIGHTS = "Deezer API Terms of Use, read on the listener's own device.";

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

const deezerClaims = (
  answer: Extract<GenreSourceAnswer, { source: "deezer" }>,
  recording: GenreRecording,
): readonly GenreClaim[] => {
  const { finding, version } = answer;
  const signals = { artists: artistsOf(recording) };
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
  if (artist.length > 0)
    claims.push({
      source: "deezer",
      origin: "deezer-artist",
      version,
      rights: DEEZER_RIGHTS,
      scope: "artist",
      genres: artist,
    });
  return claims;
};

/**
 * The claims [answer] makes about [recording]'s genres, its names read as Wave's labels
 * (`sourceGenreLabels`). Deezer: every genre of the matched album edition (a provisional hint
 * when only a funk name with one signal gives one), and, when the album gave none, the genres
 * most of the artist's albums carry, about the artist. Apple: a strict match's primary genre,
 * a reliable recording claim (`appleGenreClaims`).
 */
export const genreClaimsOf = (
  answer: GenreSourceAnswer,
  recording: GenreRecording,
): readonly GenreClaim[] => {
  switch (answer.source) {
    case "deezer":
      return deezerClaims(answer, recording);
    case "apple":
      return appleGenreClaims(
        answer.finding.genreNames,
        { artists: artistsOf(recording) },
        answer.version,
      );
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
}

/** What to do for one recording: its decision now, and the sources still to ask. */
export interface GenreClassificationStep {
  readonly decision: GenreDecision;
  /** Sources without an answer at their current version; none once the listener's choice or a file tag decides. */
  readonly ask: readonly GenreSourceVersion[];
}

/**
 * [input]'s classification: decided by `decideGenre` from the listener's choice, the file tag
 * and every cached answer's claims; and which of [sources] to ask next (those without an answer
 * at their version). The listener's choice and a file tag always win, so with either nothing is
 * asked.
 */
export const classifyGenre = (
  input: GenreClassificationInput,
  sources: readonly GenreSourceVersion[] = GENRE_SOURCES,
): GenreClassificationStep => {
  const decision = decideGenre({
    manualPrimary: input.manualPrimary,
    fileTag: input.fileTag,
    claims: input.answers.flatMap((answer) => genreClaimsOf(answer, input.recording)),
  });
  const ask = decision.local
    ? []
    : sources.filter(
        (source) =>
          !input.answers.some(
            (answer) => answer.source === source.source && answer.version === source.version,
          ),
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
    // oxlint-disable-next-line unicorn/no-array-sort -- sorts the fresh array map made; Hermes lacks toSorted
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
