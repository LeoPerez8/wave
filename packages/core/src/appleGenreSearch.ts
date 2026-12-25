/**
 * Apple's track genres through the public iTunes Search API, BR storefront (spec #2100, ticket
 * #2106): the requests, how a response is read, which tracks are the recording, and the claim a
 * strict match's genre makes. The terms (`docs/research/genre-sources.md` › Apple) allow it with
 * conditions: each device asks about its own songs, under `APPLE_SEARCH_REQUESTS_PER_MINUTE`,
 * keeps the answers on the device only, and shows a Wave family or style, never Apple's text.
 */

import { splitCredit } from "./credits.ts";
import type { GenreClaim } from "./genreEvidence.ts";
import { genreFamily } from "./genreMixes.ts";
import { sourceGenreLabels, type BrazilianFunkSignals } from "./genreSourceNames.ts";
import { DISTRIBUTOR_GENRE_ORIGIN, songLookup } from "./lyricsAndGenre.ts";
import { isSameRecording, type RecordingMatchSide } from "./recordingMatch.ts";
import { isSameSpelledRecording, latinSpelling } from "./recordingSpelling.ts";
import { isRecord } from "./storedJson.ts";
import { catalogueArtistOf, type MatchedArtist } from "./wikidataGenres.ts";

/** Requests a device makes to the Search API in a minute at most: under the ~20 Apple states. */
export const APPLE_SEARCH_REQUESTS_PER_MINUTE = 18;

/** The least time between two Search API requests from one device. */
export const APPLE_SEARCH_REQUEST_GAP_MS = Math.ceil(60_000 / APPLE_SEARCH_REQUESTS_PER_MINUTE);

/** What one search asks for: a title and an artist credit. */
export interface AppleSearchQuery {
  readonly title: string;
  readonly artist: string;
}

/** The search for [query]: the BR storefront's songs, 25 results. */
export const appleSearchUrl = (query: AppleSearchQuery): string => {
  const params = new URLSearchParams({
    term: `${query.title} ${query.artist}`.replace(/\s+/g, " ").trim(),
    country: "BR",
    media: "music",
    entity: "song",
    limit: "25",
  });
  return `https://itunes.apple.com/search?${params}`;
};

/** A featured credit in brackets: "(feat. X)", "[with X]". */
const BRACKETED_GUEST = /\s*[([]\s*(?:feat|ft|featuring|with)\b\.?[^)\]]*[)\]]/giu;

/**
 * The searches for [recording], in the order to try them until one finds the recording: its
 * title and whole credit, then its title without a bracketed guest and its first credited artist
 * (when that differs), then the Latin spelling of a title or artist written in two scripts. None
 * when the title or credit gives nothing to search.
 */
export const appleSearchQueries = (recording: RecordingMatchSide): AppleSearchQuery[] => {
  const lookup = songLookup({
    title: recording.title,
    artist: recording.credit,
    album: recording.album ?? "",
    durationMs: recording.durationMs,
  });
  if (lookup === null) return [];
  const first: AppleSearchQuery = { title: lookup.title, artist: lookup.artist };
  const fallback: AppleSearchQuery = {
    title: lookup.title.replace(BRACKETED_GUEST, "").trim() || lookup.title,
    artist: splitCredit(lookup.artist)[0] ?? lookup.artist,
  };
  const latin = latinSpelling(lookup.title, lookup.artist);
  const queries = [first, fallback, ...(latin === null ? [] : [latin])];
  return queries.filter(
    (query, index) =>
      queries.findIndex((other) => other.title === query.title && other.artist === query.artist) ===
      index,
  );
};

/** A song in a Search API response, as matching compares it, with its primary genre. */
export interface AppleSearchTrack extends RecordingMatchSide {
  readonly trackId: number;
  /** Apple's id for the credited artist; absent when the response gives none. */
  readonly artistId?: number;
  /** Apple's primary genre for the track; null when it gives none. */
  readonly genreName: string | null;
}

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;

const positive = (n: unknown): n is number =>
  typeof n === "number" && Number.isSafeInteger(n) && n > 0;

/** The songs of a Search API response; null when it isn't one (a failed lookup). */
export const appleSearchTracks = (response: unknown): AppleSearchTrack[] | null => {
  if (!isRecord(response) || !Array.isArray(response.results)) return null;
  return response.results.flatMap((result: unknown): AppleSearchTrack[] => {
    if (!isRecord(result) || result.wrapperType !== "track" || result.kind !== "song") return [];
    const title = text(result.trackName);
    const credit = text(result.artistName);
    if (typeof result.trackId !== "number" || title === null || credit === null) return [];
    const durationMs = typeof result.trackTimeMillis === "number" ? result.trackTimeMillis : 0;
    return [
      {
        trackId: result.trackId,
        ...(positive(result.artistId) ? { artistId: result.artistId } : {}),
        title,
        credit,
        album: text(result.collectionName),
        durationMs,
        genreName: text(result.primaryGenreName),
      },
    ];
  });
};

/** What Apple said about a recording (`apple` source). */
export interface AppleGenreFinding {
  /** The tracks Core's matcher says are the recording; empty when none is. */
  readonly trackIds: readonly number[];
  /** Their primary genres, as Apple names them, each once. */
  readonly genreNames: readonly string[];
  /**
   * The recording's lead artist on Apple, proven by those tracks (`catalogueArtistOf`); null when
   * they name none or several, absent from an answer older than `apple/2`.
   */
  readonly artist?: MatchedArtist | null | undefined;
}

/**
 * The tracks of [tracks] that are [recording] (`isSameRecording`, or `isSameSpelledRecording` when
 * none is) and their genres.
 */
export const appleStrictGenreNames = (
  recording: RecordingMatchSide,
  tracks: readonly AppleSearchTrack[],
): AppleGenreFinding => {
  const strict = tracks.filter((track) => isSameRecording(recording, track));
  const matches =
    strict.length > 0 ? strict : tracks.filter((track) => isSameSpelledRecording(recording, track));
  const names = new Map<string, string>();
  for (const { genreName } of matches)
    if (genreName !== null && !names.has(genreName.toLowerCase()))
      names.set(genreName.toLowerCase(), genreName);
  const artists = new Map(
    matches.flatMap(({ artistId, credit }) => {
      const artist =
        artistId === undefined
          ? null
          : catalogueArtistOf(recording, { id: artistId, name: credit });
      return artist === null ? [] : [[artist.id, artist] as const];
    }),
  );
  return {
    trackIds: matches.map((track) => track.trackId),
    genreNames: [...names.values()],
    artist: artists.size === 1 ? [...artists.values()][0]! : null,
  };
};

const APPLE_RIGHTS =
  "iTunes Search API, read on the listener's own device and cached only there (docs/research/genre-sources.md).";

/**
 * The genre of Apple's best match when its strict matches disagree on the family, so
 * `appleGenreClaims` claims nothing: [names]' first, only probable. Null when they agree.
 */
export const appleSplitClaim = (
  names: readonly string[],
  signals: BrazilianFunkSignals,
  version: string,
): GenreClaim | null => {
  const [first] = sourceGenreLabels(names, signals).genres;
  return first === undefined || appleGenreClaims(names, signals, version).length > 0
    ? null
    : {
        source: "apple",
        origin: DISTRIBUTOR_GENRE_ORIGIN,
        version,
        rights: APPLE_RIGHTS,
        scope: "recording",
        genres: [first],
      };
};

/**
 * The claims Apple's [names] (a strict match's primary genres) make about the recording, read as
 * Wave's labels (`sourceGenreLabels` with [signals]). Labels that fall in one family are a
 * reliable recording claim, which confirms alone; strict matches that disagree on the family
 * claim nothing. A Brazilian funk hint is a recording claim that isn't reliable, so it stays
 * provisional. Apple's genre comes with the distributor's delivery, as Deezer's album genre does,
 * so both share one origin and never count as two votes.
 */
export const appleGenreClaims = (
  names: readonly string[],
  signals: BrazilianFunkSignals,
  version: string,
): GenreClaim[] => {
  const labels = sourceGenreLabels(names, signals);
  const base = {
    source: "apple",
    origin: DISTRIBUTOR_GENRE_ORIGIN,
    version,
    rights: APPLE_RIGHTS,
    scope: "recording",
  } as const;
  const families = new Set(labels.genres.map((genre) => genreFamily(genre)?.key ?? genre));
  return [
    ...(labels.genres.length > 0 && families.size === 1
      ? [{ ...base, reliable: true, genres: labels.genres }]
      : []),
    ...(labels.hints.length > 0 ? [{ ...base, reliable: false, genres: labels.hints }] : []),
  ];
};
