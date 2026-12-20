/**
 * YouTube Music's weekly global songs chart, for Made for you's Global top
 * (docs/spec.md, "Made for you"): read signed out at most once a week and kept
 * on the phone (not synced), so the page opens offline and on a cold launch
 * with the last chart. Only its top 50 places are kept, each with the place
 * the chart gave it: a row the read dropped (one YouTube Music greys out)
 * leaves a gap instead of moving the rest up.
 */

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

/** The chart's places Global top keeps. */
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
