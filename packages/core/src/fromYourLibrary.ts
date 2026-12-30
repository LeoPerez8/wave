/**
 * Home's Your playlists: every playlist the owner has, by its plays of all
 * time. A play counts for a playlist when it is a counted play whose play
 * context is that playlist, streamed songs' plays included.
 */
import type { PlayEvent } from "./playEvents.ts";
import { isRecent } from "./recentWindow.ts";

/** How many playlists the Library's single row holds. */
export const FROM_YOUR_LIBRARY_PLAYLISTS = 10;

/** What From your library reads of a play. */
export type PlaylistPlayEvent = Pick<PlayEvent, "context" | "startedAt" | "counted">;

/** A playlist's counted plays, as From your library ranks them. */
export interface PlaylistPlays {
  /** The playlist's id. */
  readonly id: number;
  /** Its counted plays in the recent window. */
  readonly recentPlays: number;
  /** Its counted plays of all time, the recent ones among them. */
  readonly plays: number;
  /** When its latest counted play started. */
  readonly latestPlayAt: number;
}

/**
 * The playlist a play context's id names, or null: playlists are known by
 * their number, so anything else names none.
 */
export const playlistOfContextId = (id: string | null): number | null => {
  if (id === null || id.trim() === "") return null;
  const playlistId = Number(id);
  return Number.isSafeInteger(playlistId) ? playlistId : null;
};

/**
 * Each playlist's counted plays among [events], with those inside the recent
 * window that ends at [now] counted apart, in playlist id order. A play that
 * isn't counted, or whose play context isn't a playlist, adds nothing.
 */
export const playlistPlays = (
  events: Iterable<PlaylistPlayEvent>,
  now: number,
): PlaylistPlays[] => {
  const byPlaylist = new Map<number, PlaylistPlays>();
  for (const { context, startedAt, counted } of events) {
    if (!counted || context?.kind !== "playlist") continue;
    const id = playlistOfContextId(context.id);
    if (id === null) continue;
    const so = byPlaylist.get(id);
    byPlaylist.set(id, {
      id,
      recentPlays: (so?.recentPlays ?? 0) + (isRecent(startedAt, now) ? 1 : 0),
      plays: (so?.plays ?? 0) + 1,
      latestPlayAt: Math.max(so?.latestPlayAt ?? startedAt, startedAt),
    });
  }
  return [...byPlaylist.values()].sort((a, b) => a.id - b.id);
};

/**
 * Every one of the [playlists] the owner has, by its [plays] (`playlistPlays`):
 * the most played of all time first. Equal plays fall back to the latest play,
 * the name and the id, so the order never depends on how either list arrived,
 * and the never played come last by name. Plays of a playlist the owner no
 * longer has show nothing.
 */
export const fromYourLibrary = <P extends { readonly id: number; readonly sort: string }>(
  playlists: readonly P[],
  plays: readonly PlaylistPlays[],
): P[] => {
  const playsOf = new Map(plays.map((entry) => [entry.id, entry]));
  return playlists
    .map((playlist) => ({ playlist, entry: playsOf.get(playlist.id) }))
    .sort(
      (a, b) =>
        (b.entry?.plays ?? 0) - (a.entry?.plays ?? 0) ||
        (b.entry?.latestPlayAt ?? 0) - (a.entry?.latestPlayAt ?? 0) ||
        (a.playlist.sort < b.playlist.sort ? -1 : a.playlist.sort > b.playlist.sort ? 1 : 0) ||
        a.playlist.id - b.playlist.id,
    )
    .map(({ playlist }) => playlist);
};
