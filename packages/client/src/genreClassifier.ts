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
  GENRE_HOST_READY,
  appleArtistCandidates,
  appleArtistSearchUrl,
  appleArtistSongTitles,
  appleArtistSongsUrl,
  appleSearchQueries,
  appleSearchTracks,
  appleSearchUrl,
  appleStrictGenreNames,
  classifyGenre,
  deezerAlbum,
  deezerAlbumUrl,
  deezerArtistSearchUrl,
  deezerTrackCandidates,
  deezerTrackSearchUrl,
  derivedWorkKind,
  genreArtistOf,
  genreClassificationVersion,
  genreHostAfter,
  genreHostOpen,
  genreHostRefusal,
  genreHostRefused,
  genreLibraryArtists,
  genrePassOrder,
  genreRecordingKey,
  pickAppleArtist,
  pickDeezerRecording,
  resolveDeezerFollowArtist,
  songLookup,
  type AppleArtistGenreFinding,
  type GenreDecision,
  type GenreHostState,
  type GenreRecording,
  type GenreSourceAnswer,
  type GenreSourceVersion,
  type YtAlbumSong,
} from "@wave/core";
import type { LibraryDatabase } from "./db/database.ts";
import {
  genreAnswers,
  moveGenreCopy,
  keepGenreAnswer,
  keepGenreClassification,
  knownSongsBy,
  libraryArtistNames,
  pendingGenreStreams,
  pendingGenreTracks,
  trackGenreTag,
  videoGenreCopy,
  type PendingGenreCopy,
} from "./db/genreClassifications.ts";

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

/** One request a lookup takes longer than this has failed. */
const LOOKUP_TIMEOUT_MS = 30_000;
/** The least time between two requests to one host. */
const HOST_GAP_MS = 400;

export interface GenreHostQueuesOptions {
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  /** A signal aborted after [ms]: the lookup's timeout. */
  readonly timeout?: (ms: number) => AbortSignal;
  readonly timeoutMs?: number;
  /** The least time between two lookups to a host, by host; `HOST_GAP_MS` for the others. */
  readonly gapMs?: Readonly<Record<string, number>>;
}

/** Lookups, one at a time per host, spaced, timed out, and paused after three failures in a row. */
export interface GenreHostQueues {
  /** Runs [lookup] in [host]'s turn; rejects with `GenreHostPaused` while the host is paused. */
  readonly run: <T>(host: string, lookup: (signal: AbortSignal) => Promise<T>) => Promise<T>;
  /** The host's state, for tests and logs. */
  readonly state: (host: string) => GenreHostState;
}

export const createGenreHostQueues = (options: GenreHostQueuesOptions = {}): GenreHostQueues => {
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const timeout = options.timeout ?? ((ms: number) => AbortSignal.timeout(ms));
  const timeoutMs = options.timeoutMs ?? LOOKUP_TIMEOUT_MS;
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
  const timed = <T>(lookup: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const signal = timeout(timeoutMs);
    return new Promise<T>((resolve, reject) => {
      const timedOut = () => reject(signal.reason ?? new Error("timed out"));
      if (signal.aborted) return timedOut();
      signal.addEventListener("abort", timedOut, { once: true });
      lookup(signal).then(resolve, reject);
    });
  };
  return {
    run: (host, lookup) => {
      const entry = hostOf(host);
      const result = entry.turn.then(async () => {
        if (!genreHostOpen(entry.state, now())) throw new GenreHostPaused(host);
        const gap = options.gapMs?.[host] ?? HOST_GAP_MS;
        if (entry.lastAt !== null) {
          const wait = entry.lastAt + gap - now();
          if (wait > 0) await sleep(wait);
        }
        entry.lastAt = now();
        try {
          const value = await timed(lookup);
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
    state: (host) => hostOf(host).state,
  };
};

/** A source of genre answers: one module that turns a recording into an answer. */
export interface GenreSource {
  readonly source: GenreSourceVersion;
  /** The host its lookups go to, whose queue they wait in. */
  readonly host: string;
  /** [recording]'s answer, asked at [now]; rejects when the source couldn't answer. */
  readonly ask: (
    recording: GenreRecording,
    signal: AbortSignal,
    now: number,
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
  const json = async (url: string, signal: AbortSignal): Promise<unknown> => {
    const response = await fetch(url, { signal });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    return (await response.json()) as unknown;
  };
  const album = async (albumId: number, signal: AbortSignal) => {
    const found = deezerAlbum(await json(deezerAlbumUrl(albumId), signal));
    if (found === null) throw new Error("Deezer didn't answer with an album");
    return found;
  };
  const artistAlbums = async (
    recording: GenreRecording,
    signal: AbortSignal,
  ): Promise<{ genres: string[][]; titles: string[] }> => {
    const none = { genres: [], titles: [] };
    const name = genreArtistOf(recording);
    if (name === null) return none;
    const id = resolveDeezerFollowArtist(await json(deezerArtistSearchUrl(name), signal), name);
    if (id === null) return none;
    const albums = await json(
      `https://api.deezer.com/artist/${id}/albums?limit=${ARTIST_ALBUMS}`,
      signal,
    );
    const listed = isListing(albums) ? albums.data : null;
    if (listed === null) throw new Error("Deezer didn't answer with albums");
    const genres: string[][] = [];
    for (const entry of listed.slice(0, ARTIST_ALBUMS)) {
      const albumId = (entry as { id?: unknown } | null)?.id;
      if (typeof albumId === "number") genres.push([...(await album(albumId, signal)).genres]);
    }
    const top = await json(
      `https://api.deezer.com/artist/${id}/top?limit=${ARTIST_TOP_SONGS}`,
      signal,
    );
    if (!isListing(top)) throw new Error("Deezer didn't answer with top songs");
    return { genres, titles: trackTitles(top) };
  };
  return {
    source: DEEZER_GENRE_SOURCE,
    host: "api.deezer.com",
    ask: async (recording, signal, now) => {
      const song = songLookup({
        title: recording.title,
        artist: recording.credit,
        album: recording.album ?? "",
        durationMs: recording.durationMs,
      });
      let albumId: number | null = null;
      let albumGenres: readonly string[] = [];
      if (song !== null) {
        const tracks = deezerTrackCandidates(await json(deezerTrackSearchUrl(song), signal));
        if (tracks === null) throw new Error("Deezer didn't answer with search results");
        const match = pickDeezerRecording(song, tracks);
        if (match !== null) {
          albumId = match.albumId;
          albumGenres = (await album(match.albumId, signal)).genres;
        }
      }
      const artist =
        albumGenres.length === 0
          ? await artistAlbums(recording, signal)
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
        },
      };
    },
  };
};

export interface AppleGenreSourceOptions {
  readonly fetch?: typeof globalThis.fetch;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
  /** The least time between two requests; `APPLE_SEARCH_REQUEST_GAP_MS` (18 a minute). */
  readonly requestGapMs?: number;
  /**
   * Waits for the next request's turn (`appleRequestSpacing`): give Apple's sources one between
   * them, so the device as a whole stays under `APPLE_SEARCH_REQUESTS_PER_MINUTE`.
   */
  readonly spacing?: () => Promise<void>;
}

const APPLE_HOST = "itunes.apple.com";

/** Spaces requests to Apple `requestGapMs` apart: one shared by every Apple source. */
export const appleRequestSpacing = (
  options: Omit<AppleGenreSourceOptions, "fetch" | "spacing"> = {},
): (() => Promise<void>) => {
  const now = options.now ?? Date.now;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const gap = options.requestGapMs ?? APPLE_SEARCH_REQUEST_GAP_MS;
  let lastAt: number | null = null;
  return async () => {
    if (lastAt !== null) {
      const wait = lastAt + gap - now();
      if (wait > 0) await sleep(wait);
    }
    lastAt = now();
  };
};

/**
 * Apple: the iTunes Search API on the BR storefront, by title and credit, then by the title and
 * the first credited artist when that finds no track Core's matcher says is the recording. The
 * strict matches' primary genres are the answer. Every request, a fallback too, waits its turn so
 * the device stays under `APPLE_SEARCH_REQUESTS_PER_MINUTE`; a 403 or 429 pauses the host. Only
 * the title and credit are sent, and the answer is kept on this device only.
 */
export const appleGenreSource = (options: AppleGenreSourceOptions = {}): GenreSource => {
  const fetch = options.fetch ?? globalThis.fetch;
  const spacing = options.spacing ?? appleRequestSpacing(options);
  const search = async (url: string, signal: AbortSignal) => {
    await spacing();
    const response = await fetch(url, { signal });
    if (genreHostRefusal(response.status)) throw new GenreHostRefused(APPLE_HOST, response.status);
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
    const tracks = appleSearchTracks((await response.json()) as unknown);
    if (tracks === null) throw new Error("Apple didn't answer with search results");
    return tracks;
  };
  return {
    source: APPLE_GENRE_SOURCE,
    host: APPLE_HOST,
    ask: async (recording, signal, asked) => {
      let finding = { trackIds: [] as readonly number[], genreNames: [] as readonly string[] };
      for (const query of appleSearchQueries(recording)) {
        finding = appleStrictGenreNames(recording, await search(appleSearchUrl(query), signal));
        if (finding.trackIds.length > 0) break;
      }
      return {
        source: "apple",
        version: APPLE_GENRE_SOURCE.version,
        checkedAt: asked,
        finding,
      };
    },
  };
};

/** Artists' answers an Apple artist source keeps in memory, so one artist is asked once a run. */
const APPLE_ARTISTS_KEPT = 500;

/**
 * Apple's artist genre (iTunes Search API, Brazilian storefront): the primary genre of the Apple
 * artist named as the recording's first credited artist, and their songs' titles for the homonym
 * guard; nothing is asked for an uploader's credit (`genreArtistOf`). Only the artist's name is
 * sent. Each artist's answer is kept for the run, so their other songs ask nothing. Its requests
 * wait their turn as Apple's track source's do (`spacing`); a 403 or 429 pauses the host.
 */
export const appleArtistGenreSource = (options: AppleGenreSourceOptions = {}): GenreSource => {
  const fetch = options.fetch ?? globalThis.fetch;
  const spacing = options.spacing ?? appleRequestSpacing(options);
  const json = async (url: string, signal: AbortSignal): Promise<unknown> => {
    await spacing();
    const response = await fetch(url, { signal });
    if (genreHostRefusal(response.status)) throw new GenreHostRefused(APPLE_HOST, response.status);
    if (!response.ok) throw new Error(`HTTP ${response.status} from Apple`);
    return (await response.json()) as unknown;
  };
  const kept = new Map<string, AppleArtistGenreFinding>();
  const none: AppleArtistGenreFinding = { artistId: null, genre: null, titles: [] };
  const findingFor = async (name: string, signal: AbortSignal) => {
    const key = name.toLowerCase();
    const known = kept.get(key);
    if (known !== undefined) return known;
    const candidates = appleArtistCandidates(await json(appleArtistSearchUrl(name), signal));
    if (candidates === null) throw new Error("Apple didn't answer with artists");
    const artist = pickAppleArtist(candidates, name);
    let finding = none;
    if (artist !== null) {
      const titles = appleArtistSongTitles(
        await json(appleArtistSongsUrl(artist.artistId), signal),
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
    ask: async (recording, signal, now) => {
      const name = genreArtistOf(recording);
      return {
        source: "apple-artist",
        version: APPLE_ARTIST_GENRE_SOURCE.version,
        checkedAt: now,
        finding: name === null ? none : await findingFor(name, signal),
      };
    },
  };
};

/** One copy of a recording to classify: a Library song or a stream. */
export interface GenreCopy {
  /** `track:<id>` or `video:<id>` (`trackGenreCopy`, `videoGenreCopy`). */
  readonly copy: string;
  readonly recording: GenreRecording;
}

export interface GenreClassifier {
  /**
   * Classifies [copy]: asks each source without a cached answer at its version, keeps the
   * answers and Core's decision, and gives the decision. A source that fails leaves the
   * classification incomplete, so a later pass asks it again.
   */
  readonly classify: (copy: GenreCopy) => Promise<GenreDecision>;
}

/** The version a classification some source didn't answer for is kept at: never current. */
const INCOMPLETE = "incomplete";

export const createGenreClassifier = (options: {
  readonly db: LibraryDatabase;
  readonly sources: readonly GenreSource[];
  readonly queues: GenreHostQueues;
  readonly now?: () => number;
  /** Hears a lookup that failed, for the log. */
  readonly failed?: (source: string, cause: unknown) => void;
}): GenreClassifier => {
  const { db, sources, queues } = options;
  const now = options.now ?? Date.now;
  const versions = sources.map((source) => source.source);
  return {
    classify: async ({ copy, recording }) => {
      const key = genreRecordingKey(recording) ?? `copy:${copy}`;
      // A copy kept under an older key keeps its answers and the genres a classification wrote.
      moveGenreCopy(db, copy, key);
      const fileTag = copy.startsWith("track:")
        ? trackGenreTag(db, Number(copy.slice(6)), key)
        : [];
      const artists = genreLibraryArtists(
        recording,
        derivedWorkKind(recording.title) === null ? [] : libraryArtistNames(db),
      );
      const input = {
        recording,
        fileTag,
        answers: genreAnswers(db, key),
        library: knownSongsBy(db, artists),
      };
      let incomplete = false;
      const tried = new Set<string>();
      // Asked again after each answer: a hint source isn't asked once another confirms.
      for (;;) {
        const wanted = classifyGenre(
          { ...input, answers: genreAnswers(db, key) },
          versions,
        ).ask.find((it) => !tried.has(it.source));
        if (wanted === undefined) break;
        tried.add(wanted.source);
        const source = sources.find((it) => it.source.source === wanted.source);
        if (source === undefined) {
          incomplete = true;
          continue;
        }
        try {
          const answer = await queues.run(source.host, (signal) =>
            source.ask(recording, signal, now()),
          );
          keepGenreAnswer(db, key, answer);
        } catch (cause) {
          // Nothing is kept while the host is paused: the copy stays pending as it was.
          if (cause instanceof GenreHostPaused) throw cause;
          incomplete = true;
          options.failed?.(wanted.source, cause);
        }
      }
      const { decision } = classifyGenre({ ...input, answers: genreAnswers(db, key) }, versions);
      keepGenreClassification(
        db,
        key,
        [copy],
        decision,
        incomplete ? INCOMPLETE : genreClassificationVersion(versions),
        now(),
      );
      return decision;
    },
  };
};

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
  readonly sleep?: (ms: number) => Promise<void>;
  /** How long the pass waits before it looks again whether the app is idle. */
  readonly idleCheckMs?: number;
  /** Hears an error that stopped a round, for the log. */
  readonly failed?: (cause: unknown) => void;
}

export interface GenrePass {
  /**
   * Something may need a classification: a scan, a download, Fix Song ([played] false), or a
   * counted stream ([played] true), whose recordings are classified without waiting for idle.
   */
  readonly wake: (played?: boolean) => void;
  /** Stops after the lookup under way. */
  readonly stop: () => Promise<void>;
}

const IDLE_CHECK_MS = 5_000;
/** Copies read at once; the pass reads again once they are classified. */
const BATCH = 16;

/**
 * The background pass: classifies once every Library song without a genre of its own and every
 * counted stream whose classification isn't current, most played first (`genrePassOrder`). It
 * resumes after a restart (what is pending is read from the stored classifications), never asks a
 * source again for an answer cached at its version, and asks only while the app is idle; a
 * counted stream's recording goes without waiting. A copy that failed waits for the next wake.
 */
export const startGenrePass = (options: GenrePassOptions): GenrePass => {
  const { db, classifier } = options;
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
   * The next copies to classify, most played first. A stream's song is read only for the
   * streams in the batch (a long history isn't read whole on each batch); one without a song is
   * stepped over until the next wake.
   */
  const pendingCopies = (streamsOnly: boolean): PendingGenreCopy[] => {
    for (;;) {
      const skip = [...tried];
      const streams = pendingGenreStreams(db, version, skip).map((stream) => ({
        ...stream,
        copy: videoGenreCopy(stream.videoId),
      }));
      const next = genrePassOrder<PendingGenreCopy | (typeof streams)[number]>(
        streamsOnly ? streams : [...streams, ...pendingGenreTracks(db, version, skip)],
      ).slice(0, BATCH);
      if (next.length === 0) return [];
      const videoIds = next.flatMap((copy) => ("videoId" in copy ? [copy.videoId] : []));
      const songs =
        videoIds.length === 0 ? new Map<string, YtAlbumSong>() : options.streamedSongs(videoIds);
      const copies = next.flatMap((copy): PendingGenreCopy[] => {
        if (!("videoId" in copy)) return [copy];
        const song = songs.get(copy.videoId);
        if (song === undefined) {
          tried.add(copy.copy);
          return [];
        }
        return [
          {
            copy: copy.copy,
            recording: {
              title: song.title,
              credit: song.artists.join(", "),
              album: song.album ?? null,
              durationMs: song.durationMs ?? 0,
            },
            countedPlays: copy.countedPlays,
            lastCountedAt: copy.lastCountedAt,
          },
        ];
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
  const loop = async () => {
    while (!stopped) {
      if (!pending || !options.enabled()) {
        await waitForWake();
        continue;
      }
      const urgent = played;
      const idle = options.idle();
      if (!idle && !urgent) {
        await Promise.race([sleep(options.idleCheckMs ?? IDLE_CHECK_MS), waitForWake()]);
        continue;
      }
      try {
        if (batch.length === 0 || !idle) batch = pendingCopies(!idle);
        const next = batch.shift();
        if (next === undefined) {
          played = false;
          if (idle) pending = false;
          continue;
        }
        tried.add(next.copy);
        await classifier.classify(next);
        // A decision from cached answers asks nothing: the next one waits a turn anyway.
        await sleep(0);
      } catch (cause) {
        // A paused host fails every lookup: the pass waits for the next wake.
        if (!(cause instanceof GenreHostPaused)) options.failed?.(cause);
        batch = [];
        pending = false;
        played = false;
      }
    }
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
