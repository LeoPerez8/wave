/**
 * Genre classification on a device (spec #2100, ticket #2104), shared by the desktop and the
 * phone: the per-host lookup queues, the sources that answer for a recording, the classifier
 * that asks what is missing and keeps Core's decision, and the background pass over the
 * Library's and the streams' recordings. Core decides everything (`classifyGenre`,
 * `genrePassOrder`, `genreHostAfter`); this module only asks, waits and stores.
 */
import {
  APPLE_ARTIST_GENRE_SOURCE,
  APPLE_GENRE_SOURCE,
  APPLE_SEARCH_REQUEST_GAP_MS,
  DEEZER_GENRE_SOURCE,
  LAST_FM_YEAR,
  GENRE_HOST_READY,
  WIKIDATA_GENRE_SOURCE,
  WIKIDATA_USER_AGENT,
  appleArtistCandidates,
  appleArtistSearchUrl,
  appleArtistSongTitles,
  appleArtistSongsUrl,
  appleSearchQueries,
  appleSearchTracks,
  appleSearchUrl,
  appleStrictGenreNames,
  genreCredit,
  type SongLookup,
  catalogueArtistOf,
  classifyGenre,
  deezerAlbum,
  deezerAlbumUrl,
  deezerArtistAlbumsUrl,
  deezerArtistSearchUrl,
  deezerArtistTopUrl,
  deezerTrackCandidates,
  deezerTrackSearchUrl,
  derivedWorkKind,
  genreArtistIds,
  genreArtistKey,
  genreArtistOf,
  genreArtistStep,
  genreClassificationVersion,
  genreHostAfter,
  genreLookupRetryMs,
  genreHostOpen,
  genreHostRefusal,
  genreHostRefused,
  genreLibraryArtists,
  genrePassOrder,
  genreRecordingKey,
  pickAppleArtist,
  latinSpelling,
  pickDeezerGenreRecording,
  resolveDeezerFollowArtist,
  shownGenresOf,
  songLookup,
  withoutGenres,
  wikidataArtistGenres,
  wikidataArtistGenresQuery,
  wikidataQueryUrl,
  type AppleArtistGenreFinding,
  type AppleGenreFinding,
  type CatalogueArtist,
  type GenreClassificationInput,
  type GenreClassificationStep,
  type GenreDecision,
  type GenreHostState,
  type GenrePassCandidate,
  type GenreRecording,
  type GenreSourceAnswer,
  type GenreSourceVersion,
  type LastFmSong,
  type MatchedArtist,
  type TagLookup,
  type YtAlbumSong,
} from "@wave/core";
import type { LibraryDatabase } from "./db/database.ts";
import {
  currentGenreVideos,
  genreAnswers,
  genreArtistAnswer,
  genreCopiesApart,
  moveGenreCopy,
  keepGenreAnswer,
  keepGenreArtistAnswer,
  keepGenreClassification,
  keepTaggedTrackDecision,
  genreTrack,
  genreTrackAt,
  genreTrackRange,
  knownSongsBy,
  latestPendingGenreStream,
  libraryArtistNames,
  parseGenreCopy,
  pendingGenreCopies,
  pendingGenreStreams,
  pendingGenreTracks,
  provenArtistsNamed,
  reopenArtistClassifications,
  trackGenreCopy,
  trackGenreTag,
  videoGenreCopy,
  type PendingGenreCopy,
  type PendingGenreStream,
  type PendingGenreTrack,
} from "./db/genreClassifications.ts";
import { streamedSongsOf } from "./db/streamedSongs.ts";

/** Cancelled while waiting for a host. This is not a host failure. */
class GenreLookupStopped extends Error {}

/** What a background classification gives way to began: nothing of it is kept, and it isn't a failure. */
class GenreClassificationPaused extends Error {}

/**
 * The Library song changed while it was being decided: there is no decision about what it says now,
 * and none was kept. The batch has it to be decided again (`reopened`), unless it was deleted.
 */
class GenreSongChanged extends Error {}

/** A host that failed three times in a row is left alone for a while. */
export class GenreHostPaused extends Error {
  constructor(host: string) {
    super(`${host} is paused after failed lookups`);
    this.name = "GenreHostPaused";
  }
}

/** A host turned a lookup away (HTTP 403 or 429): its queue pauses at once. */
export class GenreHostRefused extends Error {
  readonly status: number;
  constructor(host: string, status: number) {
    super(`${host} turned the lookup away (HTTP ${status})`);
    this.name = "GenreHostRefused";
    this.status = status;
  }
}

/** One request that takes longer than this has failed. */
const LOOKUP_TIMEOUT_MS = 30_000;
/** The least time between two requests to one host. */
const HOST_GAP_MS = 400;
const APPLE_HOST = "itunes.apple.com";
const WIKIDATA_HOST = "query.wikidata.org";
/** Wikidata's query service limits a client by the time its queries take. */
const WIKIDATA_GAP_MS = 1_000;

export interface GenreHostQueuesOptions {
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  /** A signal aborted after [ms]: a request's timeout. */
  readonly timeout?: (ms: number) => AbortSignal;
  readonly timeoutMs?: number;
  /**
   * The least time between two requests to a host, by host: Apple's `APPLE_SEARCH_REQUEST_GAP_MS`
   * (every Apple source shares it, so the device stays under Apple's rate), `WIKIDATA_GAP_MS` for
   * Wikidata, `HOST_GAP_MS` for the others.
   */
  readonly gapMs?: Readonly<Record<string, number>>;
}

/**
 * One request of a lookup, made in the host's turn: it waits until the host's gap since its last
 * request has passed, and only then is timed; [request] gets the signal its timeout aborts.
 */
export type GenreRequest = <T>(request: (signal: AbortSignal) => Promise<T>) => Promise<T>;

/** Lookups, one at a time per host, each request spaced and timed, paused after three failures in a row. */
export interface GenreHostQueues {
  /**
   * Runs [lookup] in [host]'s turn; rejects with `GenreHostPaused` while the host is paused. One
   * that fails is remembered by its [name] (`waiting`). A [probing] one is a background lookup: a
   * host that reopened gives those one try (`genreHostAfter`).
   */
  readonly run: <T>(
    host: string,
    lookup: (request: GenreRequest) => Promise<T>,
    name?: string,
    beforeRequest?: () => boolean,
    probing?: boolean,
  ) => Promise<T>;
  /** Whether the lookup [name] failed too recently to be made again (`genreLookupRetryMs`). */
  readonly waiting: (name: string) => boolean;
  /** From when [host] may be asked for the lookup [name]: past its pause and the lookup's own wait. */
  readonly retryAt: (host: string, name: string) => number;
  /** Whether [host] may be asked now: it isn't paused. */
  readonly open: (host: string) => boolean;
  /** When the first paused host may be asked again; null when none is paused. */
  readonly reopensAt: () => number | null;
  /** The host's state, for tests and logs. */
  readonly state: (host: string) => GenreHostState;
}

export const createGenreHostQueues = (options: GenreHostQueuesOptions = {}): GenreHostQueues => {
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const timeout = options.timeout ?? ((ms: number) => AbortSignal.timeout(ms));
  const timeoutMs = options.timeoutMs ?? LOOKUP_TIMEOUT_MS;
  const gaps: Readonly<Record<string, number>> = {
    [APPLE_HOST]: APPLE_SEARCH_REQUEST_GAP_MS,
    [WIKIDATA_HOST]: WIKIDATA_GAP_MS,
    ...options.gapMs,
  };
  const hosts = new Map<
    string,
    { state: GenreHostState; turn: Promise<unknown>; lastAt: number | null }
  >();
  const hostOf = (host: string) => {
    let entry = hosts.get(host);
    if (entry === undefined) {
      entry = { state: GENRE_HOST_READY, turn: Promise.resolve(), lastAt: null };
      hosts.set(host, entry);
    }
    return entry;
  };
  const failed = new Map<string, { readonly failures: number; readonly until: number }>();
  const timed = <T>(request: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const signal = timeout(timeoutMs);
    return new Promise<T>((resolve, reject) => {
      const timedOut = () => reject(signal.reason ?? new Error("timed out"));
      if (signal.aborted) return timedOut();
      signal.addEventListener("abort", timedOut, { once: true });
      request(signal).then(resolve, reject);
    });
  };
  return {
    run: (host, lookup, name, beforeRequest, probing = false) => {
      const entry = hostOf(host);
      const gap = gaps[host] ?? HOST_GAP_MS;
      // The wait for the host's gap comes before the timer starts: only the request is timed.
      const request: GenreRequest = async (made) => {
        if (entry.lastAt !== null) {
          const wait = entry.lastAt + gap - now();
          if (wait > 0) await sleep(wait);
        }
        if (beforeRequest?.() === false) throw new GenreLookupStopped();
        entry.lastAt = now();
        return timed(made);
      };
      const result = entry.turn.then(async () => {
        if (!genreHostOpen(entry.state, now())) throw new GenreHostPaused(host);
        try {
          const value = await lookup(request);
          entry.state = genreHostAfter(entry.state, true, now());
          if (name !== undefined) failed.delete(name);
          return value;
        } catch (cause) {
          if (cause instanceof GenreLookupStopped) throw cause;
          if (name !== undefined && !(cause instanceof GenreHostRefused)) {
            const failures = (failed.get(name)?.failures ?? 0) + 1;
            failed.set(name, { failures, until: now() + genreLookupRetryMs(failures) });
          }
          entry.state =
            cause instanceof GenreHostRefused
              ? genreHostRefused(now())
              : genreHostAfter(entry.state, false, now(), probing);
          throw cause;
        }
      });
      entry.turn = result.catch(() => {});
      return result;
    },
    waiting: (name) => (failed.get(name)?.until ?? 0) > now(),
    retryAt: (host, name) =>
      Math.max(hostOf(host).state.pausedUntil ?? 0, failed.get(name)?.until ?? 0),
    open: (host) => genreHostOpen(hostOf(host).state, now()),
    reopensAt: () => {
      const at = now();
      let first: number | null = null;
      for (const { state } of hosts.values())
        if (state.pausedUntil !== null && state.pausedUntil > at)
          first = first === null ? state.pausedUntil : Math.min(first, state.pausedUntil);
      return first;
    },
    state: (host) => hostOf(host).state,
  };
};

/** A source of genre answers: one module that turns a recording into an answer. */
export interface GenreSource {
  readonly source: GenreSourceVersion;
  /** The host its lookups go to, whose queue they wait in. */
  readonly host: string;
  /**
   * [recording]'s answer, asked at [now], each request made through [request] (its host's turn);
   * rejects when the source couldn't answer. [artist] is whom an `artist` source is asked about,
   * none for the others.
   */
  readonly ask: (
    recording: GenreRecording,
    request: GenreRequest,
    now: number,
    artist?: CatalogueArtist | null,
  ) => Promise<GenreSourceAnswer>;
}

/** A Deezer list response: `{ data: [...] }`. */
const isListing = (value: unknown): value is { readonly data: readonly unknown[] } =>
  typeof value === "object" && value !== null && Array.isArray((value as { data?: unknown }).data);

/** The most albums of an artist read for the artist's genres. */
const ARTIST_ALBUMS = 3;
/** The most of an artist's top songs read for the homonym guard. */
const ARTIST_TOP_SONGS = 100;

/** The titles in a Deezer track list. */
const trackTitles = (listing: { readonly data: readonly unknown[] }): string[] =>
  listing.data.flatMap((track) => {
    const title = (track as { title?: unknown } | null)?.title;
    return typeof title === "string" ? [title] : [];
  });

/**
 * Deezer: the album of the track Core's matcher says is the recording, with every genre; when
 * that album has none (or no track matches), the genres of the first credited artist's albums
 * and the titles of their top songs (for the homonym guard), unless the credit is an uploader's
 * (`genreArtistOf`). Only the title, credit, album and length are sent.
 */
export const deezerGenreSource = (
  fetch: typeof globalThis.fetch = globalThis.fetch,
): GenreSource => {
  const json = (url: string, request: GenreRequest): Promise<unknown> =>
    request(async (signal) => {
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
      return (await response.json()) as unknown;
    });
  const album = async (albumId: number, request: GenreRequest) => {
    const found = deezerAlbum(await json(deezerAlbumUrl(albumId), request));
    if (found === null) throw new Error("Deezer didn't answer with an album");
    return found;
  };
  const artistAlbums = async (
    recording: GenreRecording,
    request: GenreRequest,
  ): Promise<{ genres: string[][]; titles: string[] }> => {
    const none = { genres: [], titles: [] };
    const name = genreArtistOf(recording);
    if (name === null) return none;
    const id = resolveDeezerFollowArtist(await json(deezerArtistSearchUrl(name), request), name);
    if (id === null) return none;
    const albums = await json(deezerArtistAlbumsUrl(id, ARTIST_ALBUMS), request);
    const listed = isListing(albums) ? albums.data : null;
    if (listed === null) throw new Error("Deezer didn't answer with albums");
    const genres: string[][] = [];
    for (const entry of listed.slice(0, ARTIST_ALBUMS)) {
      const albumId = (entry as { id?: unknown } | null)?.id;
      if (typeof albumId === "number") genres.push([...(await album(albumId, request)).genres]);
    }
    const top = await json(deezerArtistTopUrl(id, ARTIST_TOP_SONGS), request);
    if (!isListing(top)) throw new Error("Deezer didn't answer with top songs");
    return { genres, titles: trackTitles(top) };
  };
  return {
    source: DEEZER_GENRE_SOURCE,
    host: "api.deezer.com",
    ask: async (recording, request, now) => {
      const song = songLookup({
        title: recording.title,
        artist: recording.credit,
        album: recording.album ?? "",
        durationMs: recording.durationMs,
      });
      let albumId: number | null = null;
      let albumGenres: readonly string[] = [];
      let matched: MatchedArtist | null = null;
      if (song !== null) {
        const search = async (query: SongLookup) => {
          const tracks = deezerTrackCandidates(await json(deezerTrackSearchUrl(query), request));
          if (tracks === null) throw new Error("Deezer didn't answer with search results");
          const picked = pickDeezerGenreRecording(song, tracks);
          const track = tracks.find((it) => it.trackId === picked?.trackId);
          if (track?.artistId !== undefined)
            matched = catalogueArtistOf(recording, { id: track.artistId, name: track.artist });
          return picked;
        };
        // A title or artist written in two scripts may only be found by its Latin spelling.
        const latin = latinSpelling(song.title, song.artist);
        const match =
          (await search(song)) ?? (latin === null ? null : await search({ ...song, ...latin }));
        if (match !== null) {
          albumId = match.albumId;
          albumGenres = (await album(match.albumId, request)).genres;
        }
      }
      const artist =
        albumGenres.length === 0
          ? await artistAlbums(recording, request)
          : { genres: [], titles: [] };
      return {
        source: "deezer",
        version: DEEZER_GENRE_SOURCE.version,
        checkedAt: now,
        finding: {
          albumId,
          albumGenres: [...albumGenres],
          artistAlbumGenres: artist.genres,
          artistTitles: artist.titles,
          artist: matched,
        },
      };
    },
  };
};

// Background classification and Library Health share the device's Apple request budget.
const deviceQueues = createGenreHostQueues();

const exactKey = (value: string) =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/\u2019/g, "'")
    .replace(/\s+/gu, " ")
    .trim();

/**
 * [credit]'s songs in the snapshot, each by its `exactKey` title with its label. The rows are
 * sorted, so the artist's are together: a search finds the first and only theirs are read.
 */
const lastFmSongs = (credit: string, blocks: readonly string[]): [string, string][] => {
  const artist = exactKey(genreCredit(credit)) + "\t";
  let low = 0;
  let high = blocks.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (blocks[mid]! < artist) low = mid + 1;
    else high = mid;
  }
  const songs: [string, string][] = [];
  // The artist's first row may be inside the block before. Rows are cut only where the artist is.
  for (let at = Math.max(0, low - 1); at < blocks.length; at += 1) {
    const block = blocks[at]!;
    if (at >= low && !block.startsWith(artist)) break;
    let from = at >= low ? 0 : block.indexOf("\n" + artist) + 1;
    while (block.startsWith(artist, from)) {
      const tab = block.indexOf("\t", from + artist.length);
      const end = block.indexOf("\n", tab);
      songs.push([
        block.slice(from + artist.length, tab),
        block.slice(tab + 1, end === -1 ? undefined : end),
      ]);
      if (end === -1) break;
      from = end + 1;
    }
  }
  return songs;
};

/**
 * What the snapshot has about [song]: its label, by the entire title (including edition) and credit
 * (no duration in this snapshot), and the labels of the artist's other songs, by the lead artist's
 * when the whole credit has none.
 */
const lastFmSong = (song: SongLookup, blocks: readonly string[]): LastFmSong => {
  const title = exactKey(song.title);
  let rows = lastFmSongs(song.artist, blocks);
  let label: string | null = null;
  if (rows.length > 0) label = rows.findLast(([name]) => name === title)?.[1] ?? null;
  else {
    const lead = genreArtistOf({ title: song.title, credit: song.artist });
    if (lead !== null) rows = lastFmSongs(lead, blocks);
  }
  return { label, others: rows.flatMap(([name, given]) => (name === title ? [] : [given])) };
};

/** The JSON an Apple request answers; a 403 or 429 is Apple turning lookups away. */
const appleJson = (
  fetch: typeof globalThis.fetch,
  url: string,
  request: GenreRequest,
): Promise<unknown> =>
  request(async (signal) => {
    const response = await fetch(url, { signal });
    if (genreHostRefusal(response.status)) throw new GenreHostRefused(APPLE_HOST, response.status);
    if (!response.ok) throw new Error(`HTTP ${response.status} from Apple`);
    return (await response.json()) as unknown;
  });

/**
 * Apple: the iTunes Search API on the BR storefront, by title and credit, then by the title and
 * the first credited artist when that finds no track Core's matcher says is the recording. The
 * strict matches' primary genres are the answer. Every request, a fallback too, waits its turn
 * in Apple's queue, whose gap keeps the device under `APPLE_SEARCH_REQUESTS_PER_MINUTE`; a 403 or
 * 429 pauses the host. Only the title and credit are sent, and the answer is kept on this device
 * only.
 */
export const appleGenreSource = (
  fetch: typeof globalThis.fetch = globalThis.fetch,
): GenreSource => ({
  source: APPLE_GENRE_SOURCE,
  host: APPLE_HOST,
  ask: async (recording, request, asked) => {
    let finding: AppleGenreFinding = { trackIds: [], genreNames: [], artist: null };
    for (const query of appleSearchQueries(recording)) {
      const tracks = appleSearchTracks(await appleJson(fetch, appleSearchUrl(query), request));
      if (tracks === null) throw new Error("Apple didn't answer with search results");
      finding = appleStrictGenreNames(recording, tracks);
      if (finding.trackIds.length > 0) break;
    }
    return {
      source: "apple",
      version: APPLE_GENRE_SOURCE.version,
      checkedAt: asked,
      finding,
    };
  },
});

/** Artists' answers an Apple artist source keeps in memory, so one artist is asked once a run. */
const APPLE_ARTISTS_KEPT = 500;

/**
 * Apple's artist genre (iTunes Search API, Brazilian storefront): the primary genre of the Apple
 * artist named as the recording's first credited artist, and their songs' titles for the homonym
 * guard; nothing is asked for an uploader's credit (`genreArtistOf`). Only the artist's name is
 * sent. Each artist's answer is kept for the run, so their other songs ask nothing. Its requests
 * wait their turn in Apple's queue, as the track source's do; a 403 or 429 pauses the host.
 */
export const appleArtistGenreSource = (
  fetch: typeof globalThis.fetch = globalThis.fetch,
): GenreSource => {
  const json = (url: string, request: GenreRequest) => appleJson(fetch, url, request);
  const kept = new Map<string, AppleArtistGenreFinding>();
  const none: AppleArtistGenreFinding = { artistId: null, genre: null, titles: [] };
  const findingFor = async (name: string, request: GenreRequest) => {
    const key = name.toLowerCase();
    const known = kept.get(key);
    if (known !== undefined) return known;
    const candidates = appleArtistCandidates(await json(appleArtistSearchUrl(name), request));
    if (candidates === null) throw new Error("Apple didn't answer with artists");
    const artist = pickAppleArtist(candidates, name);
    let finding = none;
    if (artist !== null) {
      const titles = appleArtistSongTitles(
        await json(appleArtistSongsUrl(artist.artistId), request),
      );
      if (titles === null) throw new Error("Apple didn't answer with songs");
      finding = { artistId: artist.artistId, genre: artist.genre, titles };
    }
    if (kept.size >= APPLE_ARTISTS_KEPT) kept.clear();
    kept.set(key, finding);
    return finding;
  };
  return {
    source: APPLE_ARTIST_GENRE_SOURCE,
    host: APPLE_HOST,
    ask: async (recording, request, now) => {
      const name = genreArtistOf(recording);
      return {
        source: "apple-artist",
        version: APPLE_ARTIST_GENRE_SOURCE.version,
        checkedAt: now,
        finding: name === null ? none : await findingFor(name, request),
      };
    },
  };
};

/**
 * Wikidata: one request by the artist's Deezer or Apple id brings their genres and the genres
 * stated on each of their songs, kept per artist. Only the id is sent. A 403 or 429 pauses the
 * host.
 */
export const wikidataGenreSource = (
  fetch: typeof globalThis.fetch = globalThis.fetch,
): GenreSource => ({
  source: WIKIDATA_GENRE_SOURCE,
  host: WIKIDATA_HOST,
  ask: async (_recording, request, now, artist) => {
    const query = artist == null ? null : wikidataArtistGenresQuery(artist);
    if (query === null) throw new Error("Wikidata needs an artist's id");
    const finding = wikidataArtistGenres(
      await request(async (signal) => {
        const response = await fetch(wikidataQueryUrl(query), {
          headers: {
            Accept: "application/sparql-results+json",
            "User-Agent": WIKIDATA_USER_AGENT,
          },
          signal,
        });
        if (genreHostRefusal(response.status))
          throw new GenreHostRefused(WIKIDATA_HOST, response.status);
        if (!response.ok) throw new Error(`HTTP ${response.status} from Wikidata`);
        return (await response.json()) as unknown;
      }),
    );
    if (finding === null) throw new Error("Wikidata didn't answer with query results");
    return {
      source: "wikidata",
      version: WIKIDATA_GENRE_SOURCE.version,
      checkedAt: now,
      finding,
    };
  },
});

/** What [blocks], the Last.fm 2020 index, have about [recording]; null when it can't be looked up. */
const lastFmIn = (
  { title, credit, album, durationMs }: GenreRecording,
  blocks: readonly string[],
): LastFmSong | null => {
  const song = songLookup({ title, artist: credit, album: album ?? "", durationMs });
  return song === null ? null : lastFmSong(song, blocks);
};

/**
 * What the Last.fm 2020 index has about [recording]: no label once its [year] is known to be later,
 * but still the labels of the artist's songs. Null when the recording can't be looked up.
 */
export const lastFmOf = async (
  recording: GenreRecording,
  year: number | null,
): Promise<LastFmSong | null> => {
  const found = lastFmIn(recording, (await import("./lastfm2020.ts")).blocks);
  if (found === null) return null;
  if (year !== null && year > LAST_FM_YEAR) return { ...found, label: null };
  return { ...found, dated: year !== null && year > 0 };
};

/**
 * Loads the Last.fm 2020 index, then tells whether its labels alone would give a recording without
 * a genre one, confirmed or probable, as Song Details decides it (`genresWithoutLookup`). It reads
 * neither the Library nor the sources' answers.
 */
export const lastFmFills = async (): Promise<(recording: GenreRecording) => boolean> => {
  const { blocks } = await import("./lastfm2020.ts");
  return (recording) => {
    const lastFm = lastFmIn(recording, blocks);
    if (lastFm === null || lastFm.label === null) return false;
    const { decision, beside } = classifyGenre({ recording, answers: [], lastFm });
    return [...decision.evidence, ...(beside === null ? [] : [beside])].some(
      ({ origin }) => origin === "last.fm",
    );
  };
};

/** One copy of a recording to classify: a Library song or a stream. */
export interface GenreCopy {
  /** `track:<id>` or `video:<id>` (`trackGenreCopy`, `videoGenreCopy`). */
  readonly copy: string;
  readonly recording: GenreRecording;
  /** Its year; null or absent when unknown. */
  readonly year?: number | null;
  /** Read from the Library as it is there: a decision is kept only while the song still says this. */
  readonly fromLibrary?: boolean;
}

/** What the copies of one batch of the pass share. */
export interface GenreBatch {
  /** Every artist name in the Library (`libraryArtistNames`), read at most once. */
  readonly libraryArtists: () => readonly string[];
  /**
   * The copies whose written genre, confirmed genres, hints or genre beside their own a
   * classification changed.
   */
  readonly edited: Set<string>;
  /** The copies some source couldn't answer for, left to a later classification. */
  readonly incomplete: Set<string>;
  /** The copies decided before something was learned of their artist: to be decided again. */
  readonly reopened: Set<string>;
  /** The lookups that failed in this round of the pass: none is made twice in one. */
  readonly failed: Set<string>;
  /**
   * The classification gives way now: looked at before each request and each database step. The
   * song is left as it was (`GenreClassificationPaused`), with the answers it already got.
   */
  readonly paused?: () => boolean;
  /** Nobody asked for it: a host that reopened is tried with one of its lookups. */
  readonly background?: boolean;
}

/** The Library's artist names, read the first time they are asked for. */
const libraryArtistsOnce = (db: LibraryDatabase): (() => readonly string[]) => {
  let artists: readonly string[] | null = null;
  return () => (artists ??= libraryArtistNames(db));
};

/**
 * A batch that reads the Library's artists from [db] the first time a copy needs them. [failed]
 * and [libraryArtists] go on from the round's batches before it.
 */
export const genreBatch = (
  db: LibraryDatabase,
  failed = new Set<string>(),
  libraryArtists = libraryArtistsOnce(db),
): GenreBatch => {
  return {
    libraryArtists,
    edited: new Set(),
    incomplete: new Set(),
    reopened: new Set(),
    failed,
  };
};

export interface GenreClassifier {
  /**
   * Classifies [copy]: asks the sources Core wants (`classifyGenre`), keeps the answers, Core's
   * decision and the genre a Library song has beside its own, and gives the decision. A source that
   * fails, or whose host is paused, leaves the classification incomplete, so a later pass asks it
   * again; a paused host isn't asked at all, nor a lookup that failed lately (`waiting`). What was
   * decided before something was learned of the artist is marked to be decided again. [batch] says
   * which copies changed (`edited`), are to be decided again (`reopened`) or are `incomplete`.
   * Rejects with `GenreSongChanged` when a Library song no longer says what it was decided from.
   */
  readonly classify: (copy: GenreCopy, batch?: GenreBatch) => Promise<GenreDecision>;
}

/**
 * What this device knows of the recording kept as [key], for Core to decide its genre from
 * (`classifyGenre`): each call reads its cached answers, and its artist's from [artistSource],
 * again. [libraryArtists] are read only for a derived work, whose title may name one.
 */
const genreInputs = (
  db: LibraryDatabase,
  key: string,
  song: Pick<GenreClassificationInput, "recording" | "manualPrimary" | "fileTag" | "lastFm">,
  artistSource: GenreSourceVersion | undefined,
  libraryArtists: () => readonly string[],
): (() => GenreClassificationInput) => {
  const { recording } = song;
  const artistKey = genreArtistKey(recording);
  const artists = genreLibraryArtists(
    recording,
    derivedWorkKind(recording.title) === null ? [] : libraryArtists(),
  );
  const others = artistKey === null ? [] : provenArtistsNamed(db, artistKey, key);
  const base = { ...song, library: knownSongsBy(db, artists) };
  return () => {
    const answers = genreAnswers(db, key);
    if (artistSource === undefined) return { ...base, answers };
    const ids = genreArtistIds(recording, answers, others);
    const { answer, ask } = genreArtistStep(ids, artistSource, (artist) =>
      genreArtistAnswer(db, artist, artistSource.source),
    );
    return {
      ...base,
      answers: answer === null ? answers : [...answers, answer],
      artistKnown: ids.length > 0,
      askArtist: ask,
    };
  };
};

/**
 * What the genre decision says of [recording], a song without a genre of its own, from what is
 * already on this device: the Last.fm 2020 index ([lastFm]) and the sources' cached answers. It
 * asks nothing online and keeps nothing. Its confirmed genres, then the one beside them.
 */
export const genresWithoutLookup = (
  db: LibraryDatabase,
  recording: GenreRecording,
  lastFm: LastFmSong | null,
): readonly { readonly name: string; readonly probable: boolean }[] => {
  const key = genreRecordingKey(recording) ?? "";
  const { decision, beside } = classifyGenre(
    genreInputs(db, key, { recording, lastFm }, WIKIDATA_GENRE_SOURCE, () =>
      libraryArtistNames(db),
    )(),
  );
  return [
    ...shownGenresOf(decision).map((name) => ({ name, probable: false })),
    ...(beside === null ? [] : [{ name: beside.genre, probable: !beside.confirmed }]),
  ];
};

/** The version a classification some source didn't answer for is kept at: never current. */
const INCOMPLETE = "incomplete";

export interface GenreClassifierOptions {
  readonly db: LibraryDatabase;
  readonly sources: readonly GenreSource[];
  readonly queues: GenreHostQueues;
  readonly now?: () => number;
  /**
   * Waits before each database step (a copy's first read, an answer's write): the phone's free
   * turn. Never inside a request's timer.
   */
  readonly turn?: () => Promise<void>;
  /**
   * The genre the listener chose for [copy] (Core's `manualPrimary`), which always wins; none
   * while the Library keeps no such choice.
   */
  readonly listenerGenre?: (copy: string) => string | null;
  /** Lookups may be made: checked before each one, so none follows a switch turned off midway. */
  readonly enabled?: () => boolean;
  /** Called after the host gap. False cancels a queued lookup without charging a failure. */
  readonly beforeRequest?: () => boolean;
  /** The listener asked for it: a lookup that failed lately is made again all the same. */
  readonly asked?: boolean;
  /** Hears a lookup that failed, for the log. */
  readonly failed?: (source: string, cause: unknown) => void;
}

/**
 * Radio, the counted-play pass and Fix Songs can meet on one artist. Wait for the previous
 * decision to be stored before asking what is missing for the next recording of that artist.
 * The map holds only live work and is shared by every classifier on this Library connection.
 */
const classifying = new WeakMap<LibraryDatabase, Map<string, Promise<void>>>();
const activeArtists = (db: LibraryDatabase) => {
  let active = classifying.get(db);
  if (active === undefined) {
    active = new Map();
    classifying.set(db, active);
  }
  return active;
};

/**
 * A copy some source didn't answer for, and what would change its decision. Kept for the run only:
 * after a restart each such copy is decided once more from what is stored.
 */
interface WaitingCopy {
  /** What it was decided from (`copyFacts`) and the rules it was decided with. */
  readonly facts: string;
  readonly version: string;
  /** From when a source it still needs may be asked; 0 once the listener chose another genre. */
  readonly readyAt: () => number;
}

/** The copies waiting for a source, for every classifier on a Library connection. */
const waitingCopies = new WeakMap<LibraryDatabase, Map<string, WaitingCopy>>();
const waitingIn = (db: LibraryDatabase) => {
  let waiting = waitingCopies.get(db);
  if (waiting === undefined) {
    waiting = new Map();
    waitingCopies.set(db, waiting);
  }
  return waiting;
};

/** What a copy is classified from besides its genres. */
const copyFacts = ({ recording, year = null }: Omit<GenreCopy, "copy">): string =>
  JSON.stringify([recording.title, recording.credit, recording.album, recording.durationMs, year]);

const artistOfCopy = (item: GenreCopy) => genreArtistKey(item.recording) ?? item.copy;

const oneAtATimeByArtist = (db: LibraryDatabase, classifier: GenreClassifier): GenreClassifier => {
  const active = activeArtists(db);
  return {
    classify: async (item, batch) => {
      const artist = artistOfCopy(item);
      while (active.has(artist)) await active.get(artist);
      const result = classifier.classify(item, batch);
      // The caller receives any error. Other waiters only need to know when the turn ends.
      active.set(
        artist,
        result.then(
          () => undefined,
          () => undefined,
        ),
      );
      try {
        return await result;
      } finally {
        active.delete(artist);
      }
    },
  };
};

export const createGenreClassifier = (options: GenreClassifierOptions): GenreClassifier => {
  const { db, sources, queues } = options;
  const now = options.now ?? Date.now;
  const turn = options.turn ?? (() => Promise.resolve());
  const versions = sources.map((source) => source.source);
  const waiting = waitingIn(db);
  const artistSource = versions.find((source) => source.artist === true);
  /** Whether [answer] about [key] is the first to prove its artist's id. */
  const provesArtist = (key: string, artistKey: string, answer: GenreSourceAnswer): boolean => {
    if (answer.source !== "deezer" && answer.source !== "apple") return false;
    const id = answer.finding.artist?.id;
    return (
      id !== undefined &&
      !provenArtistsNamed(db, artistKey, key).some(
        (other) => other.catalogue === answer.source && other.id === id,
      )
    );
  };
  return oneAtATimeByArtist(db, {
    classify: async (
      { copy, recording, year = null, fromLibrary = false },
      batch = genreBatch(db),
    ) => {
      const goOn = () => {
        if (batch.paused?.() === true) throw new GenreClassificationPaused();
      };
      const beforeRequest = () => batch.paused?.() !== true && (options.beforeRequest?.() ?? true);
      await turn();
      goOn();
      // Before anything is read: from here to a tagged song's write below nothing is awaited.
      const lastFm = await lastFmOf(recording, year);
      goOn();
      const parsed = parseGenreCopy(copy);
      const trackId = parsed !== null && "trackId" in parsed ? parsed.trackId : null;
      /** Refuses to go on once the song's facts or, when given, its tag aren't [tag] any more. */
      const unchanged = (tag?: readonly string[]) => {
        if (trackId === null) return;
        const current = genreTrack(db, trackId);
        if (current === null) {
          // Deleted: another song may have its path by now, and the batch has nothing to decide.
          if (fromLibrary) throw new GenreSongChanged();
          return;
        }
        if (
          (!fromLibrary || copyFacts(current) === copyFacts({ recording, year })) &&
          (tag === undefined ||
            JSON.stringify(trackGenreTag(db, trackId, key)) === JSON.stringify(tag))
        )
          return;
        batch.reopened.add(copy);
        throw new GenreSongChanged();
      };
      const key = genreRecordingKey(recording) ?? `copy:${copy}`;
      // It was read before its turn came.
      waiting.delete(copy);
      if (fromLibrary) unchanged();
      // A copy kept under an older key keeps its answers and the genres a classification wrote.
      moveGenreCopy(db, copy, key);
      const fileTag = trackId === null ? [] : trackGenreTag(db, trackId, key);
      const artistKey = genreArtistKey(recording);
      const versionOf = (incomplete: boolean) =>
        incomplete ? INCOMPLETE : genreClassificationVersion(versions);
      const keepTagged = (id: number, step: GenreClassificationStep, incomplete: boolean) => {
        const { beside, replacesTag, offer } = step;
        const rules = versionOf(incomplete);
        const kept = { recording: key, rules, beside, replacesTag, offer, artist: artistKey };
        if (keepTaggedTrackDecision(db, id, kept)) batch.edited.add(copy);
      };
      if (trackId !== null && fileTag.length > 0) {
        // Most tagged songs need nothing: they are done here, with nothing more read.
        const step = classifyGenre({ recording, fileTag, answers: [], lastFm }, versions);
        if (step.ask.length === 0 && step.beside === null && !step.unsettled) {
          keepTagged(trackId, step, false);
          return step.decision;
        }
      }
      const known = genreInputs(
        db,
        key,
        { recording, manualPrimary: options.listenerGenre?.(copy) ?? null, fileTag, lastFm },
        artistSource,
        batch.libraryArtists,
      );
      let incomplete = false;
      const needs: { readonly host: string; readonly name: string }[] = [];
      const tried = new Set<string>();
      let step: GenreClassificationStep;
      let skipped: GenreClassificationStep | undefined;
      // Asked again after each answer: it may prove who the artist is, or leave no more to ask.
      for (;;) {
        const input = known();
        const artistOf = (source: GenreSourceVersion) =>
          source.artist === true ? (input.askArtist ?? null) : null;
        const lookup = (source: GenreSourceVersion) => {
          const artist = artistOf(source);
          return artist === null
            ? source.source
            : `${source.source} ${artist.catalogue} ${artist.id}`;
        };
        // Only the answers and artist evidence vary between reads of this copy. A host check
        // can supply either, so reuse a skipped decision only while both reads lack both.
        const empty = input.answers.length === 0 && !input.artistKnown && input.askArtist == null;
        const current: GenreClassificationStep =
          empty && skipped !== undefined ? skipped : classifyGenre(input, versions);
        const wanted = current.ask.find((it) => !tried.has(lookup(it)));
        if (wanted === undefined) {
          step = current;
          break;
        }
        tried.add(lookup(wanted));
        const source = sources.find((it) => it.source.source === wanted.source);
        const artist = artistOf(wanted);
        const name = artist === null ? `${wanted.source} ${key}` : lookup(wanted);
        // A paused host is left alone until it reopens; the other sources go on.
        if (
          source === undefined ||
          !queues.open(source.host) ||
          options.enabled?.() === false ||
          batch.failed.has(name) ||
          (options.asked !== true && queues.waiting(name))
        ) {
          incomplete = true;
          if (source !== undefined) needs.push({ host: source.host, name });
          skipped = empty ? current : undefined;
          continue;
        }
        skipped = undefined;
        try {
          const answer = await queues.run(
            source.host,
            (request) => source.ask(recording, request, now(), artist),
            name,
            beforeRequest,
            batch.background,
          );
          await turn();
          const learned =
            artistKey !== null && (artist !== null || provesArtist(key, artistKey, answer));
          if (artist === null) keepGenreAnswer(db, key, answer, artistKey);
          else keepGenreArtistAnswer(db, artist, answer);
          if (learned)
            for (const other of reopenArtistClassifications(db, artistKey, INCOMPLETE))
              if (other !== copy) {
                waiting.delete(other);
                batch.reopened.add(other);
              }
        } catch (cause) {
          incomplete = true;
          needs.push({ host: source.host, name });
          if (!(cause instanceof GenreHostPaused || cause instanceof GenreLookupStopped)) {
            batch.failed.add(name);
            options.failed?.(wanted.source, cause);
          }
          await turn();
        }
        goOn();
      }
      if (incomplete && options.beforeRequest && options.enabled?.() === false)
        return step.decision;
      // Deciding and keeping the decision are two steps, each on a turn of its own.
      await turn();
      goOn();
      unchanged(fileTag);
      if (incomplete) {
        batch.incomplete.add(copy);
        const chosen = options.listenerGenre?.(copy) ?? null;
        if (needs.length > 0)
          waiting.set(copy, {
            facts: copyFacts({ recording, year }),
            version: genreClassificationVersion(versions),
            readyAt: () =>
              (options.listenerGenre?.(copy) ?? null) === chosen
                ? Math.min(...needs.map(({ host, name }) => queues.retryAt(host, name)))
                : 0,
          });
      }
      if (trackId !== null && fileTag.length > 0) {
        keepTagged(trackId, step, incomplete);
        return step.decision;
      }
      const { decision, beside } = step;
      const rules = versionOf(incomplete);
      const edited = keepGenreClassification(
        db,
        key,
        [copy],
        decision,
        rules,
        now(),
        beside,
        artistKey,
      );
      for (const changed of edited) batch.edited.add(changed);
      return decision;
    },
  });
};

/** The Library songs and streams whose genres a batch of the pass changed. */
export interface GenresEdited {
  readonly trackIds: readonly number[];
  readonly videoIds: readonly string[];
}

export interface GenrePassOptions {
  readonly db: LibraryDatabase;
  readonly classifier: GenreClassifier;
  /** The sources' versions a classification is current at. */
  readonly sources: readonly GenreSourceVersion[];
  /** The streams' songs, by video id (`streamedSongsOf`). */
  readonly streamedSongs: (videoIds: readonly string[]) => ReadonlyMap<string, YtAlbumSong>;
  /** Lookups may be made (Settings › Fix songs online). */
  readonly enabled: () => boolean;
  /** The app is idle: the Library's backlog waits for it. */
  readonly idle: () => boolean;
  /** The backlog gives way at once, even midway through a song; not only between songs (`idle`). */
  readonly paused?: () => boolean;
  /** When a paused host may be asked again (`GenreHostQueues.reopensAt`): the pass wakes then. */
  readonly reopensAt?: () => number | null;
  readonly now?: () => number;
  /** Waits; a wait whose [signal] aborts is no longer needed, and may never end. */
  readonly sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** How long the pass waits before it looks again whether the app is idle. */
  readonly idleCheckMs?: number;
  /**
   * Hears, once per batch, the Library songs and streams whose written genre, confirmed genres,
   * hints or genre beside their own changed: what the Library and the mixes read again.
   */
  readonly edited?: (edited: GenresEdited) => void;
  /** Hears an error that stopped a round, for the log. */
  readonly failed?: (cause: unknown) => void;
}

export interface GenrePass {
  /**
   * Something may need a classification: a scan, a download, Fix Song ([played] false), or a
   * counted stream ([played] true), whose stream is classified without waiting for idle.
   */
  readonly wake: (played?: boolean) => void;
  /** Stops after the lookup under way. */
  readonly stop: () => Promise<void>;
}

/** Waits [ms]; once [signal] aborts, the timer is gone and the wait never ends. */
export const genreTimer = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    (timer as { unref?: () => void }).unref?.();
    signal?.addEventListener("abort", () => clearTimeout(timer), { once: true });
  });

const IDLE_CHECK_MS = 5_000;
/** Copies whose songs are read at once; the pass reads more once they are classified. */
const BATCH = 16;
/** Library songs looked through for pending ones in one step. */
const READ_TRACKS = 500;

/** A copy the pass is to classify, its song read as its batch comes. */
type PendingCopy = PendingGenreStream | (Pick<PendingGenreTrack, "trackId"> & GenrePassCandidate);

/** The same recording identity for an unplayed radio song and a counted stream. */
const radioCopy = (song: YtAlbumSong) => ({
  copy: videoGenreCopy(song.videoId),
  recording: {
    title: song.title,
    credit: song.artists.join(", "),
    album: song.album ?? null,
    durationMs: song.durationMs ?? 0,
  },
  year: null,
});

/** [stream] as a copy to classify, or null without its song. */
const streamCopy = (
  stream: PendingGenreStream,
  songs: ReadonlyMap<string, YtAlbumSong>,
): PendingGenreCopy | null => {
  const song = songs.get(stream.videoId);
  if (song === undefined) return null;
  return {
    ...radioCopy(song),
    countedPlays: stream.countedPlays,
    lastCountedAt: stream.lastCountedAt,
  };
};

/**
 * The background pass: classifies once every Library song and every counted stream whose decision
 * isn't current, those whose own genre may be wrong first, then most played first
 * (`genrePassOrder`); a song with a precise tag asks nothing. It
 * resumes after a restart (what is pending is read from the stored classifications), never asks a
 * source again for an answer cached at its version, and works through the backlog only while the
 * app is idle; a counted stream's own recording goes without waiting. A copy that failed waits
 * for the next wake. One some source didn't answer for waits until that source may be asked again
 * or the copy changes: a wake leaves it alone (#2892).
 */
export const startGenrePass = (options: GenrePassOptions): GenrePass => {
  const { db, classifier } = options;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? genreTimer;
  const version = genreClassificationVersion(options.sources);
  const waiting = waitingIn(db);
  let stopped = false;
  let woken: (() => void) | null = null;
  let pending = true;
  let played = false;
  /** Copies tried since the last wake: a failed one isn't tried again in a loop. */
  let tried = new Set<string>();

  /** The copies to classify next, read again once used up or after a wake. */
  let batch: PendingGenreCopy[] = [];
  /** The round's backlog in the pass's order, read once, and how far it was taken; null: to read. */
  let backlog: readonly PendingCopy[] | null = null;
  let taken = 0;
  /** Counts the rounds: a read that a wake overtook is used once, then made again. */
  let round = 0;
  /** The plays each waiting stream had when its song was last read. */
  const readPlays = new Map<string, string>();
  /** Lookups that failed since the last wake. */
  let failed = new Set<string>();
  /** The copies decided before something was learned of their artist: read again at the end. */
  let reopened = new Set<string>();
  let libraryArtists = libraryArtistsOnce(db);
  /** When the first of the copies this round leaves waiting may be tried. */
  let retryAt = Infinity;
  /** Whether what waits as [found] says is left out of this round, which ends no later than it may. */
  const leftOut = (found: WaitingCopy | undefined): boolean => {
    if (found?.version !== version) return false;
    const at = found.readyAt();
    if (at <= now()) return false;
    retryAt = Math.min(retryAt, at);
    return true;
  };
  /** Starts a round: what is pending is read again, and tried unless it waits for a source. */
  const startRound = () => {
    round++;
    retryAt = Infinity;
    libraryArtists = libraryArtistsOnce(db);
    tried = new Set();
    failed = new Set();
    batch = [];
    backlog = null;
    reopened = new Set();
  };
  const copyOf = (next: PendingCopy) =>
    "videoId" in next ? videoGenreCopy(next.videoId) : trackGenreCopy(next.trackId);

  /** Whether [track] still waits for a source, unchanged since. A changed one waits no more. */
  const stillWaits = (track: PendingGenreTrack): boolean => {
    const found = waiting.get(track.copy);
    if (found === undefined) return false;
    if (track.sameOwn && found.version === version && found.facts === copyFacts(track))
      return leftOut(found);
    waiting.delete(track.copy);
    return false;
  };
  const playsOf = (stream: PendingGenreStream) => `${stream.countedPlays} ${stream.lastCountedAt}`;
  /** Whether [stream] still waits for a source and has no play since that may have changed its song. */
  const streamStillWaits = (stream: PendingGenreStream): boolean => {
    const copy = videoGenreCopy(stream.videoId);
    return readPlays.get(copy) === playsOf(stream) && leftOut(waiting.get(copy));
  };
  /** Whether the source [next] was queued for closed since, as when a reopened host fails again. */
  const closedSince = (next: PendingCopy): boolean => {
    if ("videoId" in next) return streamStillWaits(next);
    return leftOut(waiting.get(copyOf(next)));
  };
  /** [tracks] to classify, without what is read again as their batch comes. */
  const slim = (tracks: readonly PendingGenreTrack[]): PendingCopy[] =>
    tracks.flatMap((track) =>
      stillWaits(track)
        ? []
        : [
            {
              trackId: track.trackId,
              countedPlays: track.countedPlays,
              lastCountedAt: track.lastCountedAt,
              ownGenres: track.ownGenres ?? [],
            },
          ],
    );

  /**
   * Everything to classify, in the pass's order: the Library is read in steps, a turn each. Null
   * once the app isn't idle any more: the rest isn't read, and the next round starts over.
   */
  const readBacklog = async (): Promise<PendingCopy[] | null> => {
    const found: PendingCopy[] = pendingGenreStreams(db, version).filter(
      (stream) => !streamStillWaits(stream),
    );
    for (let from: number | null = 0; from !== null && !stopped;) {
      await sleep(0);
      if (!options.idle()) return null;
      const range = genreTrackRange(db, from, READ_TRACKS);
      for (const track of slim(pendingGenreTracks(db, version, range))) found.push(track);
      from = range.to === null ? null : range.to + 1;
    }
    return genrePassOrder(found);
  };

  /** The reopened [copies] still to classify, in the pass's order. */
  const readCopies = (copies: ReadonlySet<string>): PendingCopy[] => {
    const { trackIds, videoIds } = genreCopiesApart(copies);
    return genrePassOrder([
      ...(videoIds.length === 0 ? [] : pendingGenreStreams(db, version, videoIds)),
      ...(trackIds.length === 0 ? [] : slim(pendingGenreTracks(db, version, trackIds))),
    ]);
  };

  /** The backlog's next copies not tried since the last wake. */
  const nextInBacklog = async () => {
    if (backlog === null) {
      const reading = round;
      const read = await readBacklog();
      if (read === null) return [];
      if (reading !== round) return read.slice(0, BATCH);
      backlog = read;
      taken = 0;
    }
    const next: PendingCopy[] = [];
    for (; taken < backlog.length && next.length < BATCH; taken++) {
      const copy = backlog[taken]!;
      if (!tried.has(copyOf(copy)) && !closedSince(copy)) next.push(copy);
    }
    return next;
  };

  /**
   * The next copies to classify, most played first: the backlog's, or ([latest]) only the stream
   * of the latest counted play. A copy's song is read only as its batch comes, so a long backlog
   * is ordered once and never read whole; one decided or gone since is stepped over, and a stream
   * without a song waits for the next wake.
   */
  const pendingCopies = async (latest: boolean): Promise<PendingGenreCopy[]> => {
    for (;;) {
      let next: PendingCopy[];
      if (latest) {
        const stream = latestPendingGenreStream(db, version);
        next = stream === null || tried.has(copyOf(stream)) ? [] : [stream];
      } else next = await nextInBacklog();
      if (next.length === 0) return [];
      const videoIds = next.flatMap((copy) => ("videoId" in copy ? [copy.videoId] : []));
      const trackIds = next.flatMap((copy) => ("trackId" in copy ? [copy.trackId] : []));
      const songs =
        videoIds.length === 0 ? new Map<string, YtAlbumSong>() : options.streamedSongs(videoIds);
      const tracks = new Map(
        (trackIds.length === 0 ? [] : pendingGenreCopies(db, version, trackIds)).map((track) => [
          track.copy,
          track,
        ]),
      );
      const copies = next.flatMap((copy): PendingGenreCopy[] => {
        const found =
          "videoId" in copy ? streamCopy(copy, songs) : (tracks.get(copyOf(copy)) ?? null);
        if (found === null) tried.add(copyOf(copy));
        else if ("videoId" in copy) {
          readPlays.set(found.copy, playsOf(copy));
          const before = waiting.get(found.copy);
          if (before !== undefined && before.facts !== copyFacts(found)) waiting.delete(found.copy);
        }
        return found === null ? [] : [found];
      });
      if (copies.length > 0) return copies;
    }
  };

  const waitForWake = () =>
    new Promise<void>((resolve) => {
      woken = resolve;
    });

  let work = genreBatch(db, failed, libraryArtists);
  /** Tells what the finished batch changed, and starts the next one. */
  const flush = () => {
    if (work.edited.size > 0) {
      const edited = genreCopiesApart(work.edited);
      try {
        options.edited?.(edited);
      } catch (cause) {
        options.failed?.(cause);
      }
    }
    work = genreBatch(db, failed, libraryArtists);
  };
  /** When a lookup's own wait last started a round: many that end one by one share the next. */
  let retriedAt = -Infinity;
  /** The timer under way: wakes that leave its time as it was keep it. */
  let alarm: {
    readonly at: number;
    readonly rings: Promise<void>;
    readonly timer: AbortController;
  } | null = null;
  const cancelAlarm = () => {
    alarm?.timer.abort();
    alarm = null;
  };
  const alarmAt = (at: number): Promise<void> => {
    if (alarm?.at === at) return alarm.rings;
    cancelAlarm();
    const timer = new AbortController();
    const rings = sleep(Math.max(0, at - now()), timer.signal).then(() => {
      if (alarm?.rings === rings) alarm = null;
    });
    alarm = { at, rings, timer };
    return rings;
  };
  /**
   * Waits for a wake, or for the first source that may be asked again: a paused host's reopening
   * or the end of a lookup's own wait, the latter at most once per `genreLookupRetryMs(1)`.
   */
  const rest = async () => {
    const reopensAt = options.reopensAt?.() ?? Infinity;
    // It may have passed already: a source opened after this round left some songs out for it.
    const retry = Math.max(retryAt, retriedAt + genreLookupRetryMs(1));
    const at = Math.min(reopensAt, retry);
    if (at === Infinity) {
      cancelAlarm();
      return waitForWake();
    }
    if (at > now()) {
      await Promise.race([alarmAt(at), waitForWake()]);
      // Woken, stopped, or rung early by a clock that moved: looked at again.
      if (pending || stopped || at > now()) return;
      woken = null;
    }
    if (at < reopensAt) retriedAt = now();
    pending = true;
    startRound();
  };
  const loop = async () => {
    while (!stopped) {
      if (!pending || !options.enabled()) {
        flush();
        await (pending ? waitForWake() : rest());
        continue;
      }
      const urgent = played;
      const idle = options.idle();
      if (!idle && !urgent) {
        flush();
        await Promise.race([sleep(options.idleCheckMs ?? IDLE_CHECK_MS), waitForWake()]);
        continue;
      }
      try {
        if (batch.length === 0 || !idle) {
          flush();
          const reading = round;
          batch = await pendingCopies(!idle);
          if (stopped || !options.enabled()) continue;
          // What was read waits while the app is in use.
          if (idle && !options.idle()) {
            batch = [];
            backlog = null;
            continue;
          }
          // A wake or that overtook the read, and there is nothing from before it: read again.
          if (batch.length === 0 && (reading !== round || (idle && backlog === null))) continue;
        }
        const next = batch.shift();
        if (next === undefined) {
          played = false;
          // Songs decided before something was learned of their artist: read again at the end.
          if (idle && reopened.size > 0) {
            backlog = readCopies(reopened);
            taken = 0;
            reopened = new Set();
          } else if (idle) pending = false;
          continue;
        }
        tried.add(next.copy);
        if (leftOut(waiting.get(next.copy))) {
          await sleep(0);
          continue;
        }
        // A copy that fails waits for the next wake (`tried`); the ones after it go on.
        // What the listener just played isn't the backlog's: it gives way to nothing.
        const song = {
          ...work,
          background: true,
          ...(idle && options.paused !== undefined ? { paused: options.paused } : {}),
        };
        await classifier.classify(next, song).catch((cause) => {
          if (cause instanceof GenreClassificationPaused) tried.delete(next.copy);
          else if (!(cause instanceof GenreSongChanged)) options.failed?.(cause);
        });
        leftOut(waiting.get(next.copy));
        for (const copy of work.reopened) {
          tried.delete(copy);
          reopened.add(copy);
        }
        work.reopened.clear();
        // A decision from cached answers asks nothing: the next one waits a turn anyway.
        await sleep(0);
      } catch (cause) {
        options.failed?.(cause);
        batch = [];
        pending = false;
        played = false;
      }
    }
    flush();
  };
  const running = loop();
  return {
    wake: (afterPlay = false) => {
      pending = true;
      startRound();
      if (afterPlay) played = true;
      const resolve = woken;
      woken = null;
      resolve?.();
    },
    stop: async () => {
      stopped = true;
      cancelAlarm();
      const resolve = woken;
      woken = null;
      resolve?.();
      await running;
    },
  };
};

export interface DeviceGenresOptions {
  readonly db: LibraryDatabase;
  /** Settings › Fix songs online: without it nothing is looked up. */
  readonly enabled: () => boolean;
  /** The app is idle: the Library's backlog waits for it. */
  readonly idle: () => boolean;
  /** As `GenrePassOptions.paused`. */
  readonly paused?: () => boolean;
  readonly fetch?: typeof globalThis.fetch;
  /** The least time between two requests to a host, by host (`GenreHostQueuesOptions.gapMs`). */
  readonly gapMs?: Readonly<Record<string, number>>;
  /** Waits before each database step (the phone's free turn; `GenreClassifierOptions.turn`). */
  readonly turn?: () => Promise<void>;
  /** As `GenrePassOptions.sleep`. */
  readonly sleep?: GenrePassOptions["sleep"];
  readonly edited?: (edited: GenresEdited) => void;
  /** Hears a lookup that failed ([source] named) or a round that stopped (null). */
  readonly failed?: (source: string | null, cause: unknown) => void;
}

/**
 * Every source this device asks. The offline replay (`scripts/genre-pilot`) runs the same list, and
 * measures it with Deezer telling only who the artist is too ([deezerGenres] false).
 */
export const deviceGenreSources = ({
  fetch,
  deezerGenres = true,
}: Pick<DeviceGenresOptions, "fetch"> & {
  readonly deezerGenres?: boolean;
}): readonly GenreSource[] => {
  const deezer = deezerGenreSource(fetch);
  return [
    deezerGenres ? deezer : { ...deezer, source: withoutGenres(deezer.source) },
    wikidataGenreSource(fetch),
    appleGenreSource(fetch),
    appleArtistGenreSource(fetch),
  ];
};

/** The sources the pass and Fix Songs share, so what one keeps for the run serves the other. */
const deviceSources = deviceGenreSources({ fetch: (...args) => globalThis.fetch(...args) });

export interface ConfirmedTrackGenreOptions {
  readonly db: LibraryDatabase;
  /** The file's path in the Library. */
  readonly path: string;
  /** Lookups may be made; without them the snapshot and the cached answers decide. */
  readonly lookUp: () => boolean;
  /** Hears the songs and streams whose genres the decision changed, as the pass tells them. */
  readonly edited?: (edited: GenresEdited) => void;
  /** As `GenreClassifierOptions.turn`. */
  readonly turn?: () => Promise<void>;
  readonly failed?: (source: string, cause: unknown) => void;
}

/**
 * The genre Fix Songs writes into a file without one: what the background pass would decide for
 * it (and keeps), when it is confirmed. Null for a probable one, sleep noise or none. Not `ok` when
 * a source that was to be asked didn't answer, so there may be one yet, or when the song kept
 * changing while it was looked up.
 */
export const confirmedTrackGenre = async (
  { db, path, lookUp, turn, edited, failed }: ConfirmedTrackGenreOptions,
  {
    sources = deviceSources,
    queues = deviceQueues,
  }: Partial<Pick<GenreClassifierOptions, "sources" | "queues">> = {},
): Promise<TagLookup<string | null>> => {
  const batch = genreBatch(db);
  const classifier = createGenreClassifier({
    db,
    sources,
    queues,
    asked: true,
    enabled: lookUp,
    ...(turn === undefined ? {} : { turn }),
    ...(failed === undefined ? {} : { failed }),
  });
  const decide = async (): Promise<GenreDecision | null> => {
    const track = genreTrackAt(db, path);
    return track === null ? null : classifier.classify(track, batch);
  };
  let decision: GenreDecision | null;
  try {
    // A song edited during its lookup is decided once more, from what it says now.
    decision = await decide().catch((cause) => {
      if (cause instanceof GenreSongChanged) return decide();
      throw cause;
    });
  } catch (cause) {
    if (cause instanceof GenreSongChanged) return { ok: false };
    throw cause;
  } finally {
    if (batch.edited.size > 0) edited?.(genreCopiesApart(batch.edited));
  }
  if (decision === null) return { ok: true, value: null };
  const { outcome, reason, genres } = decision;
  // A song that got a tag meanwhile lacks no genre: its tag stays as it is.
  if (outcome === "confirmed")
    return {
      ok: true,
      value: reason === "noise" || reason === "fileTag" ? null : (genres[0] ?? null),
    };
  return batch.incomplete.size > 0 && lookUp() ? { ok: false } : { ok: true, value: null };
};

/**
 * Genre classification on this device: Deezer, Wikidata, Apple's track genre and Apple's artist
 * genre, in one queue per host (Apple's two sources share Apple's, and so its rate), and the
 * background pass over this device's Library and streams.
 */
export const startDeviceGenres = (options: DeviceGenresOptions): GenrePass => {
  const { db } = options;
  const sources = options.fetch === undefined ? deviceSources : deviceGenreSources(options);
  const queues =
    options.gapMs === undefined ? deviceQueues : createGenreHostQueues({ gapMs: options.gapMs });
  return startGenrePass({
    db,
    classifier: createGenreClassifier({
      db,
      sources,
      queues,
      enabled: options.enabled,
      ...(options.turn === undefined ? {} : { turn: options.turn }),
      failed: (source, cause) => options.failed?.(source, cause),
    }),
    sources: sources.map((source) => source.source),
    streamedSongs: (videoIds) => streamedSongsOf(db, videoIds),
    enabled: options.enabled,
    idle: options.idle,
    ...(options.paused === undefined ? {} : { paused: options.paused }),
    reopensAt: queues.reopensAt,
    ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
    ...(options.edited === undefined ? {} : { edited: options.edited }),
    failed: (cause) => options.failed?.(null, cause),
  });
};

/** Anonymous counters for one radio. Checked includes cached decisions and failed attempts. */
export interface RadioGenreProgress {
  readonly checked: number;
  readonly total: number;
  readonly openingDone: boolean;
  readonly requests: number;
  readonly failed: number;
}

export interface RadioGenreOptions extends Pick<
  DeviceGenresOptions,
  "enabled" | "edited" | "turn"
> {
  /** Seed stream and preliminary picks first. Pass only the streams, Library tracks already have genres. */
  readonly opening: readonly YtAlbumSong[];
  /** All other radio songs, in priority order. Duplicate video IDs are ignored. */
  readonly reserve: readonly YtAlbumSong[];
  readonly signal: AbortSignal;
  /** Read streamGenres at the opening boundary and the desired checkpoints. */
  readonly progress: (progress: RadioGenreProgress, videoId?: string) => void;
}

const RADIO_WORKERS = 4;

/** One pass per Library store. All lookups use the download classifier's device queues and cache. */
export const createRadioGenrePass = (
  db: LibraryDatabase,
  {
    sources = deviceSources,
    queues = deviceQueues,
  }: Partial<Pick<GenreClassifierOptions, "sources" | "queues">> = {},
) => {
  const version = genreClassificationVersion(sources.map((it) => it.source));
  const active = activeArtists(db);
  return async (options: RadioGenreOptions): Promise<RadioGenreProgress> => {
    const seen = new Set<string>();
    const unique = (songs: readonly YtAlbumSong[]) =>
      songs.filter(({ videoId }) => {
        if (seen.has(videoId)) return false;
        seen.add(videoId);
        return true;
      });
    const opening = unique(options.opening);
    const reserve = unique(options.reserve);
    let checked = 0;
    let requests = 0;
    let failed = 0;
    const snapshot = () => ({
      checked,
      total: seen.size,
      openingDone: checked >= opening.length,
      requests,
      failed,
    });
    const enabled = () => !options.signal.aborted && options.enabled();
    const batch = genreBatch(db);
    const classifier = createGenreClassifier({
      db,
      sources,
      queues,
      enabled,
      ...(options.turn === undefined ? {} : { turn: options.turn }),
      beforeRequest: () => {
        if (!enabled()) return false;
        requests++;
        return true;
      },
      failed: () => {
        failed++;
      },
    });
    if (!enabled()) return snapshot();
    await options.turn?.();
    if (!enabled()) return snapshot();
    const current = currentGenreVideos(db, [...seen], version);
    const advance = (videoId: string) => {
      checked++;
      options.progress(snapshot(), videoId);
    };
    if (opening.length === 0) options.progress(snapshot());
    const run = async (songs: readonly YtAlbumSong[]) => {
      const pending: { copy: GenreCopy; artist: string; videoId: string }[] = [];
      for (const song of songs) {
        if (!enabled()) return;
        if (current.has(song.videoId) && !batch.reopened.has(videoGenreCopy(song.videoId))) {
          advance(song.videoId);
          continue;
        }
        const copy = radioCopy(song);
        pending.push({ copy, artist: artistOfCopy(copy), videoId: song.videoId });
      }
      const worker = async () => {
        while (pending.length > 0 && enabled()) {
          const index =
            active.size < RADIO_WORKERS ? pending.findIndex((it) => !active.has(it.artist)) : -1;
          if (index === -1) {
            await Promise.race(active.values());
            continue;
          }
          const { copy, videoId } = pending.splice(index, 1)[0]!;
          await classifier.classify(copy, batch).catch(() => {
            failed++;
          });
          if (!enabled()) return;
          advance(videoId);
        }
      };
      await Promise.all(Array.from({ length: Math.min(RADIO_WORKERS, pending.length) }, worker));
    };
    // Even when a slot is free, no reserve lookup gets ahead of an opening artist's next turn.
    await run(opening);
    await run(reserve);
    if (batch.edited.size > 0) options.edited?.(genreCopiesApart(batch.edited));
    return snapshot();
  };
};
