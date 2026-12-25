/**
 * The albums found for streamed songs that were queued without one, kept on the phone so a song
 * is looked up once and not every time it plays (docs/spec/yt-music.md, Streaming).
 */

import { isFiniteNumber, readStoredTuples, storedTuples, withLatest } from "./storedJson.ts";

/** What the lookup of a streamed song's album answered. */
export interface StreamedAlbum {
  /**
   * Its browse id: null for a music video, whose album is its original's, and for a song with no
   * album.
   */
  readonly albumId: string | null;
  /** The album's title, null when none was found. */
  readonly title: string | null;
  /** When it was looked up (epoch ms). */
  readonly at: number;
}

/** The albums found, by video id, the one found longest ago first. */
export type StreamedAlbums = ReadonlyMap<string, StreamedAlbum>;

/** At most this many answers are kept; past it, the oldest goes. */
export const STREAMED_ALBUMS_KEPT = 2000;

/** How long a song found on no album waits before it is looked up again. */
const NO_ALBUM_AGAIN_MS = 30 * 24 * 60 * 60 * 1000;

/** [kept] with what the lookup of [videoId] answered, newest last. */
export const keepStreamedAlbum = (
  kept: StreamedAlbums,
  videoId: string,
  album: StreamedAlbum,
): StreamedAlbums => withLatest(kept, videoId, album, STREAMED_ALBUMS_KEPT);

/**
 * What [kept] answers for [videoId] at [now]: undefined when it must be looked up, as it never
 * was or had no album 30 days ago or more. An album found stands.
 */
export const streamedAlbumKnown = (
  kept: StreamedAlbums,
  videoId: string,
  now: number,
): StreamedAlbum | undefined => {
  const album = kept.get(videoId);
  return album?.title === null && now - album.at >= NO_ALBUM_AGAIN_MS ? undefined : album;
};

/** The albums [albums] as kept on the phone (`readStreamedAlbums`). */
export const storedStreamedAlbums = (albums: StreamedAlbums): string | null =>
  storedTuples(albums, "albums", (videoId, { albumId, title, at }) => [
    videoId,
    albumId,
    title,
    at,
  ]);

const textOrNull = (value: unknown): value is string | null =>
  value === null || (typeof value === "string" && value !== "");

/** The albums [stored] keeps (`storedStreamedAlbums`): an unreadable entry is left out. */
export const readStreamedAlbums = (stored: string | null): StreamedAlbums =>
  new Map(
    readStoredTuples(stored, "albums", ([videoId, albumId, title, at]) =>
      typeof videoId === "string" &&
      videoId !== "" &&
      textOrNull(albumId) &&
      textOrNull(title) &&
      isFiniteNumber(at)
        ? ([videoId, { albumId, title, at }] as const)
        : null,
    ),
  );
