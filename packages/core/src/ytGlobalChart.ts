/**
 * YouTube Music's weekly Western ranking, for Made for you's Western top
 * (docs/spec.md, "Made for you"): read signed out at most once a week and kept
 * on the phone (not synced), so the page opens offline and on a cold launch
 * with the last chart. Only its top 50 places are kept, each with the place
 * the chart gave it: a row the read dropped (one YouTube Music greys out)
 * leaves a gap instead of moving the rest up.
 */

import { recordingMatchTitle } from "./ytMusic.ts";
import { readPlaylistYtSongValue } from "./playlistEntries.ts";
import { readStoredRecord } from "./storedJson.ts";
import { ytChartReadDue } from "./ytChart.ts";
import type { YtAlbumSong } from "./ytDiscover.ts";

/** One row of the chart: its place (1 is the top) and its song. */
export interface YtGlobalChartEntry {
  readonly position: number;
  readonly song: YtAlbumSong;
}

/** The chart as last read. */
export interface YtGlobalChartKept {
  /** When it was read (ms since the epoch). */
  readonly readAt: number;
  /** Its rows in places 1 to 50, in the chart's order. */
  readonly entries: readonly YtGlobalChartEntry[];
}

/** The chart's places Western top keeps. */
export const GLOBAL_TOP_PLACES = 50;

/**
 * Whether to read the chart at [now]: as the charts page's top artists are
 * read (`ytChartReadDue`), when none is kept or it's a week old, not within
 * ten minutes of a read that failed ([failedAt]).
 */
export const ytGlobalChartReadDue = (
  kept: YtGlobalChartKept | null,
  when: { readonly now: number; readonly failedAt?: number | null },
): boolean => ytChartReadDue(kept, when);

/**
 * What to keep after a read at [now] gave [entries]: its rows in places 1 to
 * 50, or [kept] as it was when the read found none.
 */
export const withYtGlobalChartRead = (
  kept: YtGlobalChartKept | null,
  entries: readonly YtGlobalChartEntry[],
  now: number,
): YtGlobalChartKept | null =>
  entries.length === 0
    ? kept
    : {
        readAt: now,
        entries: entries.filter((entry) => entry.position <= GLOBAL_TOP_PLACES),
      };

/** What to save for [kept]; null (nothing saved) for none. */
export const storedYtGlobalChart = (kept: YtGlobalChartKept | null): string | null =>
  kept === null ? null : JSON.stringify(kept);

/** [value] as a kept row; null when it isn't one. */
const readEntry = (value: unknown): YtGlobalChartEntry | null => {
  if (typeof value !== "object" || value === null) return null;
  const { position, song } = value as Record<string, unknown>;
  if (typeof position !== "number" || !Number.isInteger(position) || position < 1) return null;
  const read = readPlaylistYtSongValue(song);
  return read === null ? null : { position, song: read };
};

/** The chart [stored] holds; null when nothing readable is saved. */
export const parseYtGlobalChart = (stored: string | null): YtGlobalChartKept | null => {
  const { readAt, entries } = readStoredRecord(stored);
  if (typeof readAt !== "number" || !Number.isFinite(readAt) || !Array.isArray(entries))
    return null;
  return { readAt, entries: entries.flatMap((entry: unknown) => readEntry(entry) ?? []) };
};

/** Weekly Top 100 Songs playlists published by YouTube Charts. */
export const WESTERN_CHARTS = {
  US: "PL4fGSI1pDJn6O1LS0XSdF3RyO0Rq_LDeI",
  CA: "PL4fGSI1pDJn57Q7WbODbmXjyjgXi0BTyD",
  GB: "PL4fGSI1pDJn6_f5P3MnzXg9l3GDfnSlXa",
  FR: "PL4fGSI1pDJn7bK3y1Hx-qpHBqfr6cesNs",
  DE: "PL4fGSI1pDJn6KpOXlp0MH8qA9tngXaUJ-",
  ES: "PL4fGSI1pDJn6sMPCoD7PdSlEgyUylgxuT",
  IT: "PL4fGSI1pDJn5JiDypHxveEplQrd7XQMlX",
  NL: "PL4fGSI1pDJn7CXu1B1U0lYQ0qfPB9TVfa",
  BR: "PL4fGSI1pDJn7rGBE8kEC0CqTa1nMh9AKB",
  MX: "PL4fGSI1pDJn6fko1AmNa_pdGPZr5ROFvd",
  AR: "PL4fGSI1pDJn4Kd7YEG9LbUqvt64PLs9Fo",
  CO: "PL4fGSI1pDJn6CW97F1vSZOkoU7k7VsYk9",
  CL: "PL4fGSI1pDJn777t00zYu_BKjXHUdhkXH9",
} as const;

/** Each market contributes 100 to 1 points per video. Break ties by best place, then input order. */
export const westernTop = (
  charts: readonly (readonly YtGlobalChartEntry[])[],
): YtGlobalChartEntry[] => {
  const totals = new Map<string, { song: YtAlbumSong; points: number; best: number }>();
  for (const chart of charts) {
    const seen = new Set<string>();
    for (const { song, position } of chart) {
      if (position > 100 || seen.has(song.videoId)) continue;
      seen.add(song.videoId);
      const old = totals.get(song.videoId);
      totals.set(song.videoId, {
        song: old?.song.album ? old.song : song,
        points: (old?.points ?? 0) + 101 - position,
        best: Math.min(old?.best ?? 101, position),
      });
    }
  }
  return (
    [...totals.values()]
      // oxlint-disable-next-line unicorn/no-array-sort -- fresh array, Hermes lacks toSorted
      .sort((a, b) => b.points - a.points || a.best - b.best)
      .slice(0, GLOBAL_TOP_PLACES)
      .map(({ song }, index) => ({ position: index + 1, song }))
  );
};

/** Chart videos often lack album links. Keep the video and only borrow a matching song's album. */
export const chartAlbum = (song: YtAlbumSong, candidates: readonly YtAlbumSong[]): YtAlbumSong => {
  if (song.album) return song;
  const title = recordingMatchTitle(song.title);
  const match = candidates.find(
    (other) =>
      other.album &&
      other.albumId &&
      title &&
      recordingMatchTitle(other.title) === title &&
      song.artists.length > 0 &&
      song.artists.length === other.artists.length &&
      song.artists.every((artist, i) => artist === other.artists[i]),
  );
  return match ? { ...song, album: match.album, albumId: match.albumId } : song;
};
