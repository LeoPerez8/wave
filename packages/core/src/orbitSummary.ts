/**
 * Other orbits (docs/spec.md, spec #1965): the summary a phone sends of its
 * account's orbit and taste, so another account's Magic Queue can listen
 * through them. The phone builds it (`orbitSummary`), the sync service checks
 * it (`parseOrbitSummary`), and the phone that plays it turns it into a taste
 * profile of its own Library (`orbitTaste`). Everything in it is portable
 * between phones: songs go by recording key or YouTube video, never by Library id.
 */

import { IN_YOUR_ORBIT_SONGS } from "./magicQueueCarousel.ts";
import { isRecord } from "./storedJson.ts";
import { recordingKey, type RecordingTags } from "./sync.ts";
import type { TasteProfile } from "./tasteProfile.ts";
import { ytTrackId } from "./ytMusic.ts";

/** What a streamed song's key starts with (`ytTrackId`). */
const YT_PREFIX = ytTrackId("");

/** How many songs a summary's taste holds at most. */
export const ORBIT_TASTE_SONGS = 300;
/** How many artists a summary's taste holds at most. */
export const ORBIT_TASTE_ARTISTS = 200;
/** How many dislikes a summary holds at most, the most recent. */
export const ORBIT_DISLIKED = 500;
/** How big a summary can be, as JSON in UTF-8. */
export const ORBIT_SUMMARY_MAX_BYTES = 64 * 1024;
/** How long a key (a recording key, a video, an artist, a genre) can be. */
export const ORBIT_KEY_MAX = 1000;
/** How long an orbit song's title, credit, album or album artist can be; longer ones are cut. */
export const ORBIT_TEXT_MAX = 200;

/** One song of a summary's orbit, as any phone can find it. */
export interface OrbitSong {
  /** Its `recordingKey`. */
  readonly recordingKey: string;
  /** Its YouTube Music video, when known. */
  readonly videoId: string | null;
  readonly title: string;
  /** Who it's credited to, as it shows. */
  readonly credit: string;
  /** Its album, or null without one. */
  readonly album: string | null;
  readonly albumArtist: string;
  /** Its length, or null while it isn't known. */
  readonly durationMs: number | null;
}

/** An In your orbit song as the phone has it: its tags, video, credit and length. */
export interface OrbitSongSource extends RecordingTags {
  /** The key it was stored with, when it has one; otherwise its tags make it (`recordingKey`). */
  readonly recordingKey?: string;
  readonly videoId: string | null;
  readonly credit: string;
  readonly durationMs: number | null;
}

/** A Library song as a summary names it, by its queue track id (`librarySong`). */
export interface OrbitLibrarySong {
  readonly recordingKey: string;
  readonly videoId: string | null;
}

/** What a phone builds its summary from. */
export interface OrbitSummaryInput {
  /** When it's built (epoch ms). */
  readonly at: number;
  /** In your orbit's songs, in order (`inYourOrbitSongs`). */
  readonly orbit: readonly OrbitSongSource[];
  /** The account's taste profile, by queue track id. */
  readonly taste: TasteProfile;
  /** The account's dislikes, each by its dislike key (a queue track id). */
  readonly dislikes: readonly { readonly key: string; readonly dislikedAt: number }[];
  /** The Library song a queue track id names, or undefined for one it lacks. */
  readonly librarySong: (trackId: string) => OrbitLibrarySong | undefined;
}

/** A score in a summary: what it's about, and its score. */
export type OrbitScore = readonly [key: string, score: number];

/** A summary's taste: the strongest scores of the taste profile, strongest first. */
export interface OrbitTasteScores {
  /** A Library song by its recording key, a streamed one by `yt:<videoId>`. */
  readonly songs: readonly OrbitScore[];
  /** By `magicArtistKey`. */
  readonly artists: readonly OrbitScore[];
  /** By `genreKey`. */
  readonly genres: readonly OrbitScore[];
}

/** What an account shares of its listening: its orbit, its taste and its dislikes. */
export interface OrbitSummary {
  /** When it was built (epoch ms). */
  readonly at: number;
  /** In your orbit's 9 songs, in order. */
  readonly orbit: readonly OrbitSong[];
  readonly taste: OrbitTasteScores;
  /** The most recent dislikes, by `yt:<videoId>` or recording key. */
  readonly disliked: readonly string[];
}

/** A score as a summary keeps it: to the thousandth, which is all a pick can tell apart. */
const rounded = (score: number): number => Math.round(score * 1000) / 1000;

/**
 * The [limit] strongest of [scores] (either way: a skip tells as much as a
 * play), strongest first; scores of 0 say nothing and are left out. Scores
 * of one key add up.
 */
const strongest = (scores: Iterable<readonly [string, number]>, limit: number): OrbitScore[] => {
  const summed = new Map<string, number>();
  for (const [key, score] of scores) summed.set(key, (summed.get(key) ?? 0) + score);
  return (
    [...summed]
      .map(([key, score]): OrbitScore => [key, rounded(score)])
      .filter(([key, score]) => score !== 0 && Number.isFinite(score) && isKey(key))
      // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array; Hermes lacks toSorted
      .sort(([a, aScore], [b, bScore]) => Math.abs(bScore) - Math.abs(aScore) || (a < b ? -1 : 1))
      .slice(0, limit)
  );
};

/**
 * [scores], each by its song's portable key: a streamed song keeps its
 * `yt:<videoId>`, a Library song goes by its recording key, and a song the
 * Library lacks is left out.
 */
const songKeys = function* (
  scores: ReadonlyMap<string, number>,
  librarySong: OrbitSummaryInput["librarySong"],
): Generator<readonly [string, number]> {
  for (const [trackId, score] of scores) {
    if (trackId.startsWith(YT_PREFIX)) yield [trackId, score];
    else {
      const song = librarySong(trackId);
      if (song !== undefined) yield [song.recordingKey, score];
    }
  }
};

/**
 * The [limit] most recent of [dislikes], the latest first, each by its
 * song's video when known (and a key the check takes), else its recording key; one the Library lacks
 * (a Track id with no song here) is left out.
 */
const recentDislikes = (
  dislikes: OrbitSummaryInput["dislikes"],
  librarySong: OrbitSummaryInput["librarySong"],
  limit: number,
): string[] => {
  const keys = new Set<string>();
  // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array; Hermes lacks toSorted
  for (const { key } of [...dislikes].sort((a, b) => b.dislikedAt - a.dislikedAt)) {
    if (keys.size >= limit) break;
    const song = key.startsWith(YT_PREFIX) ? undefined : librarySong(key);
    const named =
      song === undefined ? key : isKey(song.videoId) ? ytTrackId(song.videoId) : song.recordingKey;
    if ((song !== undefined || key.startsWith(YT_PREFIX)) && isKey(named)) keys.add(named);
  }
  return [...keys];
};

/** Whether [key] can name something in a summary. */
export const isKey = (key: unknown): key is string =>
  typeof key === "string" && key !== "" && key.length <= ORBIT_KEY_MAX;

const cut = (text: string): string => text.slice(0, ORBIT_TEXT_MAX);

export const isLength = (value: unknown): value is number | null =>
  value === null || (typeof value === "number" && Number.isFinite(value) && value >= 0);

/** [song] as a summary holds it: a video or length the check doesn't take is left unknown. */
export const orbitSong = (song: OrbitSongSource): OrbitSong => ({
  recordingKey: song.recordingKey ?? recordingKey(song),
  videoId: isKey(song.videoId) ? song.videoId : null,
  title: cut(song.title),
  credit: cut(song.credit),
  album: song.album === null ? null : cut(song.album),
  albumArtist: cut(song.albumArtist),
  durationMs: isLength(song.durationMs) ? song.durationMs : null,
});

/** How many bytes [text] takes in UTF-8. */
const utf8Bytes = (text: string): number => {
  let bytes = 0;
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    // A surrogate pair is one 4-byte character: 2 for each half.
    else if (code >= 0xd800 && code <= 0xdfff) bytes += 2;
    else bytes += 3;
  }
  return bytes;
};

/** How many bytes [value] takes as JSON in UTF-8. */
const jsonBytes = (value: unknown): number => utf8Bytes(JSON.stringify(value));

/**
 * [summary] within 64 KiB: while it's bigger, it gives up its weakest song
 * and its oldest dislike in turn, then its weakest artists, then its weakest
 * genre families. The orbit always stays (its text is cut short already);
 * null when the orbit alone is past 64 KiB.
 */
const fitted = (summary: OrbitSummary): OrbitSummary | null => {
  let over = jsonBytes(summary) - ORBIT_SUMMARY_MAX_BYTES;
  if (over <= 0) return summary;
  const songs = [...summary.taste.songs];
  const disliked = [...summary.disliked];
  const artists = [...summary.taste.artists];
  const genres = [...summary.taste.genres];
  for (let turn = 0; over > 0; turn++) {
    const inTurn = [songs, disliked].filter((list) => list.length > 0);
    const from: unknown[] | undefined =
      inTurn[turn % Math.max(1, inTurn.length)] ??
      [artists, genres].find((list) => list.length > 0);
    if (from === undefined) return null;
    // An entry and its comma.
    over -= jsonBytes(from.pop()) + 1;
  }
  return fitted({ ...summary, taste: { songs, artists, genres }, disliked });
};

/**
 * The summary [input] makes, or null without an orbit (fewer than 9 songs
 * the check takes) or when it can't fit in 64 KiB. It holds only what
 * `parseOrbitSummary` takes, so the service never refuses it.
 */
export const orbitSummary = (input: OrbitSummaryInput): OrbitSummary | null => {
  const orbit = input.orbit
    .map(orbitSong)
    .filter((song) => parseOrbitSong(song) !== null)
    .slice(0, IN_YOUR_ORBIT_SONGS);
  if (orbit.length < IN_YOUR_ORBIT_SONGS) return null;
  return fitted({
    at: input.at,
    orbit,
    taste: {
      songs: strongest(songKeys(input.taste.songs, input.librarySong), ORBIT_TASTE_SONGS),
      artists: strongest(input.taste.artists, ORBIT_TASTE_ARTISTS),
      genres: strongest(input.taste.genres, Infinity),
    },
    disliked: recentDislikes(input.dislikes, input.librarySong, ORBIT_DISLIKED),
  });
};

export const isText = (value: unknown): value is string =>
  typeof value === "string" && value.length <= ORBIT_TEXT_MAX;

const parseOrbitSong = (value: unknown): OrbitSong | null => {
  if (!isRecord(value)) return null;
  const { recordingKey: key, videoId, title, credit, album, albumArtist, durationMs } = value;
  if (!isKey(key) || !(videoId === null || isKey(videoId))) return null;
  if (!isText(title) || !isText(credit) || !isText(albumArtist)) return null;
  if (!(album === null || isText(album)) || !isLength(durationMs)) return null;
  return { recordingKey: key, videoId, title, credit, album, albumArtist, durationMs };
};

/** [value] as up to [limit] scores, each key once, or null when it isn't. */
const parseScores = (value: unknown, limit: number): OrbitScore[] | null => {
  if (!Array.isArray(value) || value.length > limit) return null;
  const scores: OrbitScore[] = [];
  const seen = new Set<string>();
  for (const entry of value as unknown[]) {
    if (!Array.isArray(entry) || entry.length !== 2) return null;
    const [key, score] = entry as unknown[];
    if (!isKey(key) || seen.has(key) || typeof score !== "number" || !Number.isFinite(score))
      return null;
    seen.add(key);
    scores.push([key, score]);
  }
  return scores;
};

/**
 * [value] as a summary (`orbitSummary`), or null when it isn't one or goes
 * past a cap: 9 orbit songs, 300 songs, 200 artists and 500 dislikes, keys of
 * up to 1000 characters, text of up to 200, 64 KiB as JSON. What a summary
 * doesn't hold is left out. The sync service checks what a phone sends with it.
 */
export const parseOrbitSummary = (value: unknown): OrbitSummary | null => {
  if (!isRecord(value)) return null;
  const { at, orbit, taste, disliked } = value;
  if (typeof at !== "number" || !Number.isFinite(at)) return null;
  if (!Array.isArray(orbit) || orbit.length !== IN_YOUR_ORBIT_SONGS) return null;
  const songs = (orbit as unknown[]).map(parseOrbitSong);
  if (songs.some((song) => song === null)) return null;
  if (!isRecord(taste)) return null;
  const tasteSongs = parseScores(taste.songs, ORBIT_TASTE_SONGS);
  const artists = parseScores(taste.artists, ORBIT_TASTE_ARTISTS);
  const genres = parseScores(taste.genres, Infinity);
  if (tasteSongs === null || artists === null || genres === null) return null;
  if (!Array.isArray(disliked) || disliked.length > ORBIT_DISLIKED) return null;
  if (!(disliked as unknown[]).every(isKey)) return null;
  const summary: OrbitSummary = {
    at,
    orbit: songs as OrbitSong[],
    taste: { songs: tasteSongs, artists, genres },
    disliked: [...(disliked as string[])],
  };
  return jsonBytes(summary) > ORBIT_SUMMARY_MAX_BYTES ? null : summary;
};

/**
 * [summary]'s taste as a taste profile on this phone, standing at the time
 * it was built: a recording key becomes the id of this Library's song with
 * it ([libraryId]), and a song the Library lacks is left out; a streamed song
 * keeps its `yt:<videoId>`, and artists and genre families carry over.
 */
export const orbitTaste = (
  summary: OrbitSummary,
  libraryId: (recordingKey: string) => number | string | undefined,
): TasteProfile => {
  const songs = new Map<string, number>();
  for (const [key, score] of summary.taste.songs) {
    const id = key.startsWith(YT_PREFIX) ? key : libraryId(key);
    if (id !== undefined) songs.set(String(id), (songs.get(String(id)) ?? 0) + score);
  }
  return {
    at: summary.at,
    songs,
    artists: new Map(summary.taste.artists),
    genres: new Map(summary.taste.genres),
  };
};
