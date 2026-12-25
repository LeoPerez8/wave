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
  artistSupportsGenre,
  genreCredit,
  isBroadGenre,
  isSameGenreLabel,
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
  songLookup,
  withoutGenres,
  wikidataArtistGenres,
  wikidataArtistGenresQuery,
  wikidataQueryUrl,
  type AppleArtistGenreFinding,
  type AppleGenreFinding,
  type CatalogueArtist,
  type GenreClassificationInput,
  type GenreDecision,
  type GenreHostState,
  type GenreRecording,
  type GenreSourceAnswer,
  type GenreSourceVersion,
  type LastFmSong,
  type MatchedArtist,
  type YtAlbumSong,
} from "@wave/core";
import type { LibraryDatabase } from "./db/database.ts";
import {
  genreAnswers,
  genreArtistAnswer,
  genreCopiesApart,
  moveGenreCopy,
  keepGenreAnswer,
  keepGenreArtistAnswer,
  keepGenreClassification,
  keepTaggedTrackDecision,
  genreTrackAt,
  knownSongsBy,
  latestPendingGenreStream,
  libraryArtistNames,
  parseGenreCopy,
  pendingGenreStreams,
  pendingGenreTracks,
  provenArtistsNamed,
  reopenArtistClassifications,
  trackGenreTag,
  videoGenreCopy,
  type PendingGenreCopy,
  type PendingGenreStream,
} from "./db/genreClassifications.ts";
import { streamedSongsOf } from "./db/streamedSongs.ts";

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
  /** Runs [lookup] in [host]'s turn; rejects with `GenreHostPaused` while the host is paused. */
  readonly run: <T>(host: string, lookup: (request: GenreRequest) => Promise<T>) => Promise<T>;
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
    run: (host, lookup) => {
      const entry = hostOf(host);
      const gap = gaps[host] ?? HOST_GAP_MS;
      // The wait for the host's gap comes before the timer starts: only the request is timed.
      const request: GenreRequest = async (made) => {
        if (entry.lastAt !== null) {
          const wait = entry.lastAt + gap - now();
          if (wait > 0) await sleep(wait);
        }
        entry.lastAt = now();
        return timed(made);
      };
      const result = entry.turn.then(async () => {
        if (!genreHostOpen(entry.state, now())) throw new GenreHostPaused(host);
        try {
          const value = await lookup(request);
          entry.state = genreHostAfter(entry.state, true, now());
          return value;
        } catch (cause) {
          entry.state =
            cause instanceof GenreHostRefused
              ? genreHostRefused(now())
              : genreHostAfter(entry.state, false, now());
          throw cause;
        }
      });
      entry.turn = result.catch(() => {});
      return result;
    },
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

/**
 * Only Library Health offers to replace a tag, with the label the snapshot gives the song when it
 * fits the artist. A broad one never replaces a precise one.
 */
export const healthGenreUpdates = async <
  S extends {
    title: string;
    artist: string;
    album: string;
    durationMs: number;
    year: number | null;
    genre: string | null;
    path: string;
    genreReplacement?: string | null | undefined;
  },
>(
  files: readonly S[],
  selected?: ReadonlySet<string>,
): Promise<(S & { genreReplacement?: string | null | undefined })[]> => {
  const { blocks } = await import("./lastfm2020.ts");
  return files.map((file) => {
    if (selected && !selected.has(file.path)) return { ...file, genreReplacement: undefined };
    if (
      // The genre pass found the tag wrong and knows the right one.
      file.genreReplacement ||
      !file.genre?.trim() ||
      !file.year ||
      file.year < 1 ||
      file.year > LAST_FM_YEAR
    )
      return file;
    const song = songLookup(file);
    const { label, others } = song === null ? NO_LAST_FM : lastFmSong(song, blocks);
    return label !== null &&
      !isSameGenreLabel(label, file.genre) &&
      !(isBroadGenre(label) && !isBroadGenre(file.genre)) &&
      artistSupportsGenre(label, others)
      ? { ...file, genreReplacement: label }
      : file;
  });
};

const NO_LAST_FM: LastFmSong = { label: null, others: [] };

/** The JSON an Apple request answers; a 403 or 429 is Apple turning lookups away. */
const appleJson = (
  fetch: typeof globalThis.fetch,
  url: string,
  request: GenreRequest,
  enabled?: () => boolean,
): Promise<unknown> =>
  request(async (signal) => {
    if (enabled && !enabled()) return { results: [] };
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

/**
 * What the Last.fm 2020 index has about [recording]: no label once its [year] is known to be later,
 * but still the labels of the artist's songs. Null when the recording can't be looked up.
 */
const lastFmOf = async (
  { title, credit, album, durationMs }: GenreRecording,
  year: number | null,
): Promise<LastFmSong | null> => {
  const song = songLookup({ title, artist: credit, album: album ?? "", durationMs });
  if (song === null) return null;
  const found = lastFmSong(song, (await import("./lastfm2020.ts")).blocks);
  return year !== null && year > LAST_FM_YEAR ? { ...found, label: null } : found;
};

/** One copy of a recording to classify: a Library song or a stream. */
export interface GenreCopy {
  /** `track:<id>` or `video:<id>` (`trackGenreCopy`, `videoGenreCopy`). */
  readonly copy: string;
  readonly recording: GenreRecording;
  /** Its year; null or absent when unknown. */
  readonly year?: number | null;
}

/** What the copies of one batch of the pass share. */
export interface GenreBatch {
  /** Every artist name in the Library (`libraryArtistNames`), read at most once a batch. */
  readonly libraryArtists: () => readonly string[];
  /**
   * The copies whose written genre, confirmed genres, hints or genre beside their own a
   * classification changed.
   */
  readonly edited: Set<string>;
}

/** A batch that reads the Library's artists from [db] the first time a copy needs them. */
export const genreBatch = (db: LibraryDatabase): GenreBatch => {
  let artists: readonly string[] | null = null;
  return {
    libraryArtists: () => (artists ??= libraryArtistNames(db)),
    edited: new Set(),
  };
};

export interface GenreClassifier {
  /**
   * Classifies [copy]: asks the sources Core wants (`classifyGenre`), keeps the answers, Core's
   * decision and the genre a Library song has beside its own, and gives the decision. A source that
   * fails, or whose host is paused, leaves the classification incomplete, so a later pass asks it
   * again; a paused host isn't asked at all. Puts the copies whose genres changed in [batch]'s
   * `edited`.
   */
  readonly classify: (copy: GenreCopy, batch?: GenreBatch) => Promise<GenreDecision>;
}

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
  /** Hears a lookup that failed, for the log. */
  readonly failed?: (source: string, cause: unknown) => void;
}

export const createGenreClassifier = (options: GenreClassifierOptions): GenreClassifier => {
  const { db, sources, queues } = options;
  const now = options.now ?? Date.now;
  const turn = options.turn ?? (() => Promise.resolve());
  const versions = sources.map((source) => source.source);
  const artistSource = versions.find((source) => source.artist === true);
  /** Keeps a recording's [answer]; one that proves a new artist id reopens their other songs. */
  const keepRecordingAnswer = (
    key: string,
    artistKey: string | null,
    answer: GenreSourceAnswer,
  ): void => {
    keepGenreAnswer(db, key, answer, artistKey);
    if (artistKey === null || (answer.source !== "deezer" && answer.source !== "apple")) return;
    const id = answer.finding.artist?.id;
    if (id === undefined) return;
    const others = provenArtistsNamed(db, artistKey, key);
    if (!others.some((other) => other.catalogue === answer.source && other.id === id))
      reopenArtistClassifications(db, artistKey, INCOMPLETE);
  };
  return {
    classify: async ({ copy, recording, year = null }, batch = genreBatch(db)) => {
      await turn();
      const key = genreRecordingKey(recording) ?? `copy:${copy}`;
      // A copy kept under an older key keeps its answers and the genres a classification wrote.
      moveGenreCopy(db, copy, key);
      const parsed = parseGenreCopy(copy);
      const trackId = parsed !== null && "trackId" in parsed ? parsed.trackId : null;
      const fileTag = trackId === null ? [] : trackGenreTag(db, trackId, key);
      const lastFm = await lastFmOf(recording, year);
      const versionOf = (incomplete: boolean) =>
        incomplete ? INCOMPLETE : genreClassificationVersion(versions);
      if (trackId !== null && fileTag.length > 0) {
        // Most tagged songs need nothing: they are done here, with nothing more read.
        const { decision, ask, beside } = classifyGenre(
          { recording, fileTag, answers: [], lastFm },
          versions,
        );
        if (ask.length === 0 && beside === null) {
          const rules = versionOf(false);
          if (keepTaggedTrackDecision(db, trackId, { recording: key, rules, beside }))
            batch.edited.add(copy);
          return decision;
        }
      }
      const artists = genreLibraryArtists(
        recording,
        derivedWorkKind(recording.title) === null ? [] : batch.libraryArtists(),
      );
      const artistKey = genreArtistKey(recording);
      const others = artistKey === null ? [] : provenArtistsNamed(db, artistKey, key);
      const base = {
        recording,
        manualPrimary: options.listenerGenre?.(copy) ?? null,
        fileTag,
        library: knownSongsBy(db, artists),
        lastFm,
      };
      /** What is known now: the recording's own answers, and its artist's. */
      const known = (): GenreClassificationInput => {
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
      let incomplete = false;
      const tried = new Set<string>();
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
        const wanted = classifyGenre(input, versions).ask.find((it) => !tried.has(lookup(it)));
        if (wanted === undefined) break;
        tried.add(lookup(wanted));
        const source = sources.find((it) => it.source.source === wanted.source);
        // A paused host is left alone until it reopens; the other sources go on.
        if (source === undefined || !queues.open(source.host) || options.enabled?.() === false) {
          incomplete = true;
          continue;
        }
        const artist = artistOf(wanted);
        try {
          const answer = await queues.run(source.host, (request) =>
            source.ask(recording, request, now(), artist),
          );
          await turn();
          if (artist === null) keepRecordingAnswer(key, artistKey, answer);
          else keepGenreArtistAnswer(db, artist, answer);
        } catch (cause) {
          incomplete = true;
          if (!(cause instanceof GenreHostPaused)) options.failed?.(wanted.source, cause);
          await turn();
        }
      }
      const { decision, beside, replacesTag } = classifyGenre(known(), versions);
      const rules = versionOf(incomplete);
      if (trackId !== null && fileTag.length > 0) {
        const kept = { recording: key, rules, beside, replacesTag };
        if (keepTaggedTrackDecision(db, trackId, kept)) batch.edited.add(copy);
        return decision;
      }
      const edited = keepGenreClassification(db, key, [copy], decision, rules, now(), beside);
      for (const changed of edited) batch.edited.add(changed);
      return decision;
    },
  };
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
  /** When a paused host may be asked again (`GenreHostQueues.reopensAt`): the pass wakes then. */
  readonly reopensAt?: () => number | null;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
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

const IDLE_CHECK_MS = 5_000;
/** Copies read at once; the pass reads again once they are classified. */
const BATCH = 16;

/** [stream] as a copy to classify, or null without its song. */
const streamCopy = (
  stream: PendingGenreStream,
  songs: ReadonlyMap<string, YtAlbumSong>,
): PendingGenreCopy | null => {
  const song = songs.get(stream.videoId);
  if (song === undefined) return null;
  return {
    copy: videoGenreCopy(stream.videoId),
    recording: {
      title: song.title,
      credit: song.artists.join(", "),
      album: song.album ?? null,
      durationMs: song.durationMs ?? 0,
    },
    year: null,
    countedPlays: stream.countedPlays,
    lastCountedAt: stream.lastCountedAt,
  };
};

/**
 * The background pass: classifies once every Library song and every counted stream whose decision
 * isn't current, most played first (`genrePassOrder`); a song with a precise tag asks nothing. It
 * resumes after a restart (what is pending is read from the stored classifications), never asks a
 * source again for an answer cached at its version, and works through the backlog only while the
 * app is idle; a counted stream's own recording goes without waiting. A copy that failed waits
 * for the next wake; one that waited on a paused host, for the host to reopen.
 */
export const startGenrePass = (options: GenrePassOptions): GenrePass => {
  const { db, classifier } = options;
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ??
    ((ms: number) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms);
        (timer as { unref?: () => void }).unref?.();
      }));
  const version = genreClassificationVersion(options.sources);
  let stopped = false;
  let woken: (() => void) | null = null;
  let pending = true;
  let played = false;
  /** Copies tried since the last wake: a failed one isn't tried again in a loop. */
  let tried = new Set<string>();

  /**
   * The next copies to classify, most played first: the backlog's, or ([latest]) only the stream
   * of the latest counted play. A stream's song is read only for the streams in the batch (a long
   * history isn't read whole on each batch); one without a song is stepped over until the next
   * wake.
   */
  const pendingCopies = (latest: boolean): PendingGenreCopy[] => {
    for (;;) {
      const skip = [...tried];
      let streams: PendingGenreStream[];
      let tracks: PendingGenreCopy[] = [];
      if (latest) {
        const stream = latestPendingGenreStream(db, version, skip);
        streams = stream === null ? [] : [stream];
      } else {
        streams = pendingGenreStreams(db, version, { limit: BATCH, skip });
        tracks = pendingGenreTracks(db, version, { limit: BATCH, skip });
      }
      const next = genrePassOrder<PendingGenreCopy | PendingGenreStream>([
        ...streams,
        ...tracks,
      ]).slice(0, BATCH);
      if (next.length === 0) return [];
      const videoIds = next.flatMap((copy) => ("videoId" in copy ? [copy.videoId] : []));
      const songs =
        videoIds.length === 0 ? new Map<string, YtAlbumSong>() : options.streamedSongs(videoIds);
      const copies = next.flatMap((copy): PendingGenreCopy[] => {
        if (!("videoId" in copy)) return [copy];
        const found = streamCopy(copy, songs);
        if (found === null) tried.add(videoGenreCopy(copy.videoId));
        return found === null ? [] : [found];
      });
      if (copies.length > 0) return copies;
    }
  };

  const waitForWake = () =>
    new Promise<void>((resolve) => {
      woken = resolve;
    });

  /** The copies to classify next, read again once used up or after a wake. */
  let batch: PendingGenreCopy[] = [];
  let work = genreBatch(db);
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
    work = genreBatch(db);
  };
  /** Waits for a wake or, while a host is paused, for it to reopen; then looks again. */
  const rest = async () => {
    const reopensAt = options.reopensAt?.() ?? null;
    if (reopensAt === null) return waitForWake();
    let reopened = false;
    await Promise.race([
      sleep(Math.max(0, reopensAt - now())).then(() => {
        reopened = true;
      }),
      waitForWake(),
    ]);
    if (reopened && !pending && !stopped) {
      woken = null;
      pending = true;
      tried = new Set();
      batch = [];
    }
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
          batch = pendingCopies(!idle);
        }
        const next = batch.shift();
        if (next === undefined) {
          played = false;
          if (idle) pending = false;
          continue;
        }
        tried.add(next.copy);
        // A copy that fails waits for the next wake (`tried`); the ones after it go on.
        await classifier.classify(next, work).catch((cause) => options.failed?.(cause));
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
      batch = [];
      if (afterPlay) played = true;
      tried = new Set();
      const resolve = woken;
      woken = null;
      resolve?.();
    },
    stop: async () => {
      stopped = true;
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
  readonly fetch?: typeof globalThis.fetch;
  /** The least time between two requests to a host, by host (`GenreHostQueuesOptions.gapMs`). */
  readonly gapMs?: Readonly<Record<string, number>>;
  /** Waits before each database step (the phone's free turn; `GenreClassifierOptions.turn`). */
  readonly turn?: () => Promise<void>;
  readonly sleep?: (ms: number) => Promise<void>;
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
  /** As `GenreClassifierOptions.turn`. */
  readonly turn?: () => Promise<void>;
  readonly failed?: (source: string, cause: unknown) => void;
}

/**
 * The genre Fix Songs writes into a file without one: what the background pass would decide for
 * it (and keeps), when it is confirmed. Null for a probable one, sleep noise or none.
 */
export const confirmedTrackGenre = async ({
  db,
  path,
  lookUp,
  turn,
  failed,
}: ConfirmedTrackGenreOptions): Promise<string | null> => {
  const track = genreTrackAt(db, path);
  if (track === null) return null;
  const { outcome, reason, genres } = await createGenreClassifier({
    db,
    sources: deviceSources,
    queues: deviceQueues,
    enabled: lookUp,
    ...(turn === undefined ? {} : { turn }),
    ...(failed === undefined ? {} : { failed }),
  }).classify(track);
  return outcome === "confirmed" && reason !== "noise" ? (genres[0] ?? null) : null;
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
    reopensAt: queues.reopensAt,
    ...(options.sleep === undefined ? {} : { sleep: options.sleep }),
    ...(options.edited === undefined ? {} : { edited: options.edited }),
    failed: (cause) => options.failed?.(null, cause),
  });
};
