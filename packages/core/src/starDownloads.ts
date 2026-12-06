/**
 * Favoriting never downloads (docs/spec.md, "Favorites without a file"). What
 * stays from when a star meant downloaded: the update's clean-up of what stars
 * asked for before (`starOnlyDownloadsToCancel`), on the phone and the
 * desktop; `ytSongStarred`; and the Favorites download group.
 */

import type { DownloadOrigin } from "./downloadGroups.ts";
import { readStoredSet } from "./storedJson.ts";
import type { YtDownloadStatus } from "./ytDownloads.ts";

/**
 * Where the downloads a star asked for wait in Settings › Downloads ›
 * Downloading: a group of their own, "Favorites".
 */
export const FAVORITES_DOWNLOAD_ORIGIN: DownloadOrigin = {
  kind: "favorites",
  id: "favorites",
  name: "Favorites",
};

/**
 * Where a Wave from before favoriting stopped downloading kept the downloads
 * only a star asked for, by job id (a YT Music song's video id, a missing
 * song's `missing:<id>`): a JSON array. Each device kept its own.
 */
export const STAR_ASKED_SETTING = "downloads.starAsked";

/**
 * Where a Wave from before favoriting stopped downloading kept the starred
 * missing songs it had seen; only cleared now.
 */
export const SYNCED_STARS_SETTING = "downloads.syncedStars";

/**
 * Whether a YT Music song (by [videoId]) shows starred: its favorite without
 * a file ([pending], by video), or the Library song's star once the Library
 * has it ([track]). Either, so the star stays lit while an arriving file moves
 * the favorite without a file's star to the Library song.
 */
export const ytSongStarred = (
  videoId: string,
  track: { readonly id: number } | null,
  favorites: ReadonlySet<number>,
  pending: ReadonlySet<string>,
): boolean => pending.has(videoId) || (track !== null && favorites.has(track.id));

/**
 * The downloads to cancel on the first start after favoriting stopped
 * downloading: each one only a star asked for ([stored], as kept under
 * `STAR_ASKED_SETTING`) that is still waiting or failed, as [statusOf] gives
 * its job. One already downloading or saving finishes; what can't be read
 * cancels nothing. The app then clears `STAR_ASKED_SETTING` and
 * `SYNCED_STARS_SETTING`.
 */
export const starOnlyDownloadsToCancel = (
  stored: string | null,
  statusOf: (id: string) => YtDownloadStatus | null,
): string[] =>
  [...readStoredSet(stored, (id): id is string => typeof id === "string")].filter((id) => {
    const kind = statusOf(id)?.kind;
    return kind === "queued" || kind === "failed";
  });
