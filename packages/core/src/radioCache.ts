import { CATALOG_MOST, CATALOG_UNSEEN_MS } from "./candidateCatalog.ts";
import { readPlaylistYtSongValue } from "./playlistEntries.ts";
import type { YtAlbumSong } from "./ytDiscover.ts";

/** Artist and Genre mixes reuse an ordered radio for strictly less than seven days. */
export const RADIO_CACHE_FRESH_MS = 7 * 24 * 60 * 60 * 1000;
export const radioCacheFresh = (readAt: number | null, now: number): boolean =>
  readAt !== null &&
  Number.isFinite(readAt) &&
  readAt <= now &&
  now - readAt < RADIO_CACHE_FRESH_MS;

/** An ordered radio page as the radio cache keeps it: its songs in order and where it continues. */
export interface RadioCachePage {
  readonly songs: readonly YtAlbumSong[];
  readonly continuation: string | null;
}

/**
 * The page stored as [stored] (`writeRadioPage`), or null when it isn't one.
 * Each song is checked as parsed, so the page is parsed once; a song that
 * isn't readable is left out.
 */
export const readRadioPage = (stored: string): RadioCachePage | null => {
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null) return null;
  const { songs, continuation } = value as Record<string, unknown>;
  if (!Array.isArray(songs)) return null;
  const read: YtAlbumSong[] = [];
  for (const item of songs) {
    const song = readPlaylistYtSongValue(item);
    if (song !== null) read.push(song);
  }
  return { songs: read, continuation: typeof continuation === "string" ? continuation : null };
};

/** [page] as the radio cache stores it, without music videos, and how many songs that keeps. */
export const writeRadioPage = (page: {
  readonly songs: readonly (YtAlbumSong & { readonly video?: boolean })[];
  readonly continuation: string | null;
}): { readonly stored: string; readonly count: number } => {
  const songs = page.songs.filter((song) => song.video !== true);
  return {
    stored: JSON.stringify({ songs, continuation: page.continuation }),
    count: songs.length,
  };
};

/** A cached radio as trimming the cache sees it: when it was read and how many songs it keeps. */
export interface RadioPageRow {
  readonly id: string;
  readonly at: number;
  readonly count: number;
}

/**
 * What leaves the radio cache, given its [rows] newest first: radios unseen
 * for the catalog's time, and past the catalog's most songs the older
 * radios, the one that crosses it cut to what fits ([trim]).
 */
export const radioPagesTrim = (
  rows: readonly RadioPageRow[],
  now: number,
): { readonly remove: string[]; readonly trim: { id: string; count: number } | null } => {
  const remove: string[] = [];
  let trim: { id: string; count: number } | null = null;
  let left = CATALOG_MOST;
  for (const row of rows) {
    if (row.at <= now - CATALOG_UNSEEN_MS || left <= 0) {
      remove.push(row.id);
      continue;
    }
    if (row.count > left) trim = { id: row.id, count: left };
    left -= Math.min(row.count, left);
  }
  return { remove, trim };
};
