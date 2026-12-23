import { jumpBeforeAnimating } from "./animatedScroll.ts";
import {
  goToSuggestionsPillShown,
  type GoToSuggestionsPill,
  type playlistSuggestionsPlace,
} from "./goToSuggestions.ts";
import { isUnsearchedTrackId, queueSongTrackId, type PlaylistItem } from "./playlistEntries.ts";
import { currentEntry, type QueueState } from "./queue.ts";
import { queuePlaylistPlace } from "./queuePlaylistPlace.ts";
import type { YtSong } from "./ytMusic.ts";

/**
 * The pill that leads back to the playing song in a playlist that holds it (#2661): which row
 * that is, whether it's above or below what's in sight, and which of the playlist's two pills
 * shows. Rows are placed by their known height, since a far one isn't mounted.
 */

/** The item of playlist [playlistId] the queue is playing, or null when it plays none of its own. */
export const playingPlaylistItem = (
  queue: QueueState,
  playlistId: number | null,
): number | null => {
  const current = currentEntry(queue);
  if (current === null || playlistId === null) return null;
  const place = queuePlaylistPlace(queue, current.key);
  return place?.playlistId === playlistId ? place.itemId : null;
};

/**
 * The rows of [entries], in the order shown, that the playing song is at: the entry the queue
 * plays ([itemId], `playingPlaylistItem`) while the playlist holds it, otherwise every entry of
 * that recording ([playingIds], every id it goes by), of which `playingSongAway` takes the nearest.
 */
export const playingSongRows = <S extends YtSong>(
  entries: readonly (PlaylistItem<S, { readonly id: number }> & {
    readonly itemId?: number | undefined;
  })[],
  {
    itemId,
    playingIds,
  }: { readonly itemId: number | null; readonly playingIds: ReadonlySet<string> },
): readonly number[] => {
  if (itemId !== null) {
    const row = entries.findIndex((entry) => entry.itemId === itemId);
    if (row >= 0) return [row];
  }
  if (playingIds.size === 0) return [];
  // An unsearched song's id is built from all it lists: not worth it when none is playing.
  const unsearched = [...playingIds].some(isUnsearchedTrackId);
  return entries.flatMap((entry, row) =>
    entry.source !== "unavailable" &&
    (entry.source !== "unsearched" || unsearched) &&
    playingIds.has(queueSongTrackId(entry))
      ? [row]
      : [],
  );
};

/** The playing song's rows in the list, by their [tops], and the part of the list in sight. */
export interface PlayingSongView {
  readonly tops: readonly number[];
  readonly rowHeight: number;
  readonly listHeight: number;
  /** The floating chrome over the list's bottom: a row under it is out of sight. */
  readonly bottomInset: number;
}

/**
 * Where the playing song's nearest row is from the list's [scroll], or null while any of its
 * rows is in sight, even in part, it has none, or the list isn't laid out yet. Runs on the UI
 * thread, with the scroll.
 */
export const playingSongAway = ({
  tops,
  rowHeight,
  listHeight,
  bottomInset,
  scroll,
}: PlayingSongView & { readonly scroll: number }): {
  readonly direction: "up" | "down";
  readonly top: number;
} | null => {
  "worklet";
  if (listHeight <= 0) return null;
  const end = scroll + listHeight - bottomInset;
  let nearest: { direction: "up" | "down"; top: number } | null = null;
  let distance = Number.POSITIVE_INFINITY;
  for (const top of tops) {
    const above = scroll - (top + rowHeight);
    const below = top - end;
    if (above < 0 && below < 0) return null;
    const far = Math.max(above, below);
    if (far >= distance) continue;
    distance = far;
    nearest = { direction: above >= 0 ? "up" : "down", top };
  }
  return nearest;
};

/** The pill a playlist shows: the playing song's, pointing up or down, or Go to Suggestions. */
export type PlaylistPill = "songUp" | "songDown" | "suggestions";

/**
 * Which pill shows, one at most: both wait for the owner's scroll ([phase],
 * `goToSuggestionsPillAfter`), and the playing song's wins while it's [away]
 * (`playingSongAway`'s direction). A tap's scroll ("tapped") isn't the owner's: Go to Suggestions
 * may stay for what's left of its wait, but the song's never comes, or it would take the other's
 * place under the finger. Runs on the UI thread, with the scroll.
 */
export const playlistPillShown = (
  phase: GoToSuggestionsPill,
  away: "up" | "down" | null,
  suggestions: ReturnType<typeof playlistSuggestionsPlace>,
): PlaylistPill | null => {
  "worklet";
  if (phase === "hidden") return null;
  if (away !== null) return phase === "tapped" ? null : away === "up" ? "songUp" : "songDown";
  return goToSuggestionsPillShown(phase, suggestions) ? "suggestions" : null;
};

/**
 * Where a tap takes the list: the song's row, at [top], in the middle of what's in sight, or as
 * near as the list's ends allow. Never above [floor], where Find in Playlist hides. Animated when
 * near, a jump when far or under reduce motion, as Go to Suggestions' is.
 */
export const playingSongScroll = ({
  top,
  rowHeight,
  scroll,
  listHeight,
  bottomInset,
  floor,
  reduceMotion,
}: Omit<PlayingSongView, "tops"> & {
  readonly top: number;
  readonly scroll: number;
  readonly floor: number;
  readonly reduceMotion: boolean;
}): { readonly offset: number; readonly animated: boolean } => {
  const offset = Math.max(floor, top - (listHeight - bottomInset - rowHeight) / 2);
  return {
    offset,
    animated: !reduceMotion && jumpBeforeAnimating({ scroll, offset, listHeight }) === null,
  };
};

/**
 * The scroll offsets where `playingSongAway`'s answer changes: a row coming into sight or leaving
 * it, and the middle between two copies, where the nearest changes. For a list that reports its
 * scroll only as it crosses such marks (the native list, #2252).
 */
export const playingSongMarks = ({
  tops,
  rowHeight,
  listHeight,
  bottomInset,
}: PlayingSongView): readonly number[] => {
  const visible = listHeight - bottomInset;
  return tops.flatMap((top, at) => {
    const next = tops[at + 1];
    return [
      top - visible,
      top + rowHeight,
      ...(next === undefined ? [] : [(top + rowHeight + next - visible) / 2]),
    ];
  });
};
