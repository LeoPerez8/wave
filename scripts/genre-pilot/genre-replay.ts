/**
 * Runs Wave's genre classifier over a frozen sample with recorded source answers (#2806): the
 * app's own sources, queues and store, with the network replaced by the recording. See README.md.
 */
import {
  createGenreClassifier,
  createGenreHostQueues,
  deviceGenreSources,
  genreBatch,
} from "../../packages/client/src/genreClassifier.ts";
import { creditSplits } from "../../packages/client/src/db/credits.ts";
import {
  trackGenreCopy,
  trackGenreDecision,
} from "../../packages/client/src/db/genreClassifications.ts";
import { saveBatch } from "../../packages/client/src/db/save.ts";
import { closeTestDatabase, openTestDatabase } from "../../packages/client/src/db/testDatabase.ts";
import {
  genreClassificationVersion,
  normalizeTrack,
  type GenreDecision,
  type PreciseGenre,
} from "../../packages/core/src/index.ts";

/** One Library copy in the frozen sample. */
export interface SampleSong {
  /** Which Library it is in: a number that names no account. */
  readonly library: number;
  readonly videoId: string | null;
  readonly title: string;
  readonly credit: string;
  readonly album: string | null;
  readonly durationMs: number;
  readonly year: number | null;
  /** The genre it had when the sample was frozen, as tagged; null without one. */
  readonly genre: string | null;
  /** The first credited artist's proven Deezer id, a key of the reference; null when unproven. */
  readonly artistId: string | null;
}

/** One recorded answer: a line of an `answers*.jsonl` file. */
export interface RecordedAnswer {
  /** `requestKey` of the request it answers. */
  readonly request: string;
  readonly status: number;
  readonly body: unknown;
}

/** What names a request: its method, URL and, when it has one, its body. */
export const requestKey = (input: string | URL | Request, init?: RequestInit): string => {
  const url = input instanceof Request ? input.url : String(input);
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const body = init?.body == null ? "" : ` ${String(init.body)}`;
  return `${method} ${url}${body}`;
};

class UnrecordedRequest extends Error {}

/** The network as recorded: answers what [answers] hold, and fails and counts everything else. */
export const recordedNetwork = (answers: ReadonlyMap<string, RecordedAnswer>) => {
  const missing = new Set<string>();
  const fetch = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const request = requestKey(input, init);
    const answer = answers.get(request);
    if (answer === undefined) {
      missing.add(request);
      throw new UnrecordedRequest();
    }
    return Response.json(answer.body, { status: answer.status });
  };
  return { fetch, missing: missing as ReadonlySet<string> };
};

/** What the classifier decided for one song. */
export interface ReplayedSong {
  readonly song: SampleSong;
  readonly decision: GenreDecision;
  /** The genre stored beside the song's own: confirmed, or probable. */
  readonly beside: PreciseGenre | null;
  /** A source didn't answer, so the decision may still change. */
  readonly incomplete: boolean;
}

export interface GenreReplay {
  readonly songs: readonly ReplayedSong[];
  /** The requests with no recorded answer, each once (`requestKey`). */
  readonly missing: readonly string[];
  /** Lookups that failed on a recorded answer, by source. */
  readonly failed: Readonly<Record<string, number>>;
}

/** Songs saved in one transaction. */
const SAVED_AT_ONCE = 500;

const replayLibrary = async (
  songs: readonly SampleSong[],
  fetch: typeof globalThis.fetch,
  failed: (source: string) => void,
  deezerGenres: boolean,
): Promise<ReplayedSong[]> => {
  const db = await openTestDatabase();
  try {
    const files = songs.map((song, at) => ({
      ...normalizeTrack({
        path: `/sample/${at}.mp3`,
        title: song.title,
        artist: song.credit,
        album: song.album,
        durationMs: song.durationMs,
        year: song.year === null ? null : String(song.year),
        genre: song.genre,
      }),
      sizeBytes: 1,
      modifiedAt: 0,
      sampleRate: null,
      bitrateKbps: null,
      artworkHash: null,
      hasLyrics: false,
      explicit: "unknown" as const,
      videoId: song.videoId,
    }));
    const splits = creditSplits();
    const ids: number[] = [];
    for (let at = 0; at < files.length; at += SAVED_AT_ONCE)
      ids.push(...saveBatch(db, splits, files.slice(at, at + SAVED_AT_ONCE), [], [], 0).trackIds);

    const sources = deviceGenreSources({ fetch, deezerGenres });
    const version = genreClassificationVersion(sources.map((source) => source.source));
    // An hour passes between any two readings, so no queue waits or stays paused.
    let clock = 0;
    const now = () => (clock += 3_600_000);
    const classifier = createGenreClassifier({
      db,
      sources,
      queues: createGenreHostQueues({ now, sleep: async () => {} }),
      now,
      failed: (source, cause) => {
        if (!(cause instanceof UnrecordedRequest)) failing.push(source);
      },
    });
    const batch = genreBatch(db);
    const decisions: GenreDecision[] = [];
    /** The sources that failed each song the last time it was classified. */
    const failures: string[][] = [];
    let failing: string[] = [];
    const isDecided = (at: number) => trackGenreDecision(db, ids[at]!)?.rules === version;
    // Twice, as the pass comes back to a song once a later one proves who its artist is.
    for (const at of [...songs.keys(), ...songs.keys()]) {
      if (isDecided(at)) continue;
      const song = songs[at]!;
      const { year } = song;
      const recording = {
        title: song.title,
        credit: song.credit,
        album: song.album,
        durationMs: song.durationMs,
      };
      failures[at] = failing = [];
      decisions[at] = await classifier.classify(
        { copy: trackGenreCopy(ids[at]!), recording, year },
        batch,
      );
    }
    for (const source of failures.flat()) failed(source);
    return songs.map((song, at) => {
      const stored = trackGenreDecision(db, ids[at]!);
      const { genre = null, confirmed = false } = stored ?? {};
      return {
        song,
        decision: decisions[at]!,
        beside: genre === null ? null : { genre, confirmed, origin: stored?.origin ?? "" },
        incomplete: !isDecided(at),
      };
    });
  } finally {
    closeTestDatabase(db);
  }
};

/**
 * Classifies every song of [sample], each Library in a store of its own, as its device would.
 * Without [deezerGenres], Deezer only tells who an artist is.
 */
export const replayGenres = async (
  sample: readonly SampleSong[],
  answers: ReadonlyMap<string, RecordedAnswer>,
  { deezerGenres = true }: { readonly deezerGenres?: boolean } = {},
): Promise<GenreReplay> => {
  const network = recordedNetwork(answers);
  const failed: Record<string, number> = {};
  const songs: ReplayedSong[] = [];
  // A source that forgot the fetch it was given must not reach the network either.
  const realFetch = globalThis.fetch;
  globalThis.fetch = network.fetch;
  try {
    for (const library of Map.groupBy(sample, (song) => song.library).values())
      songs.push(
        ...(await replayLibrary(
          library,
          network.fetch,
          (source) => {
            failed[source] = (failed[source] ?? 0) + 1;
          },
          deezerGenres,
        )),
      );
  } finally {
    globalThis.fetch = realFetch;
  }
  return { songs, missing: [...network.missing], failed };
};

/** [requests] counted by the host they go to. */
export const requestsByHost = (requests: readonly string[]): Record<string, number> => {
  const hosts: Record<string, number> = {};
  for (const request of requests) {
    const { host } = new URL(request.split(" ")[1]!);
    hosts[host] = (hosts[host] ?? 0) + 1;
  }
  return hosts;
};
