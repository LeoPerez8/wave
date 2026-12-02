/**
 * One-song YT Music albums on Home (#1638): a YT Music album Home shows
 * doesn't carry its song count, so the app reads its page once and keeps the
 * count, with the song when it's the only one, so the card shows as that song
 * at once next time (`homeCardsShown` decides the rest).
 */
import type { YtAlbum } from "./ytDownload.ts";
import { ytAlbumSongs, type YtAlbumPageTrack, type YtAlbumSong } from "./ytDiscover.ts";

/** A YT Music album's song count, and its song when it holds one. */
export interface YtAlbumSongCount {
  readonly songCount: number;
  readonly song: YtAlbumSong | null;
}

/** The counts kept, by album browse id (`MPREb_…`), the latest read first. */
export type KeptYtAlbumSongCounts = Readonly<Record<string, YtAlbumSongCount>>;

/**
 * The song count of the album page [browseId] as [album] lists it, with its
 * song (on that album, with its cover) when it lists one. A page lists a
 * one-song album whole, so a longer one's count only needs to be above one.
 */
export const ytAlbumPageSongCount = (
  browseId: string,
  album: Omit<YtAlbum, "tracks"> & { readonly tracks: readonly YtAlbumPageTrack[] },
): YtAlbumSongCount => {
  const songs = ytAlbumSongs(browseId, album);
  return { songCount: songs.length, song: songs.length === 1 ? songs[0]! : null };
};

/** [kept] with [count] for [browseId] first, the oldest dropped past [cap]. */
export const keepYtAlbumSongCount = (
  kept: KeptYtAlbumSongCounts,
  browseId: string,
  count: YtAlbumSongCount,
  cap: number,
): KeptYtAlbumSongCounts => {
  const next: Record<string, YtAlbumSongCount> = { [browseId]: count };
  let size = 1;
  for (const [id, other] of Object.entries(kept)) {
    if (size >= cap) break;
    if (id === browseId) continue;
    next[id] = other;
    size++;
  }
  return next;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isSong = (value: unknown): value is YtAlbumSong =>
  isRecord(value) &&
  typeof value.videoId === "string" &&
  typeof value.title === "string" &&
  Array.isArray(value.artists) &&
  value.artists.every((artist) => typeof artist === "string");

const isCount = (value: unknown): value is YtAlbumSongCount =>
  isRecord(value) &&
  typeof value.songCount === "number" &&
  (value.song === null || isSong(value.song));

/** The counts [stored] holds (as `keepYtAlbumSongCount` wrote them), leaving out any that aren't. */
export const readKeptYtAlbumSongCounts = (stored: unknown): KeptYtAlbumSongCounts => {
  if (!isRecord(stored)) return {};
  const kept: Record<string, YtAlbumSongCount> = {};
  for (const [id, count] of Object.entries(stored)) if (isCount(count)) kept[id] = count;
  return kept;
};

/**
 * The albums of [shown] whose page to read for their count, once each: those
 * neither [kept] nor [asked] already. Only albums Home shows are ever asked.
 */
export const ytAlbumSongCountsToRead = (
  shown: readonly string[],
  kept: KeptYtAlbumSongCounts,
  asked: ReadonlySet<string>,
): string[] => [...new Set(shown)].filter((id) => !Object.hasOwn(kept, id) && !asked.has(id));
