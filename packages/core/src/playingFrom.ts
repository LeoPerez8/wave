/**
 * What Now Playing's header says the playing song plays from, and the page a tap on it opens
 * (docs/spec/now-playing.md, "Playing from").
 */
import { discoverMixPath } from "./discoverMixes.ts";
import { MAGIC_QUEUE_CONTEXT, isMagicQueue, type MagicSession } from "./magicQueue.ts";
import { isDetailPath, libraryPagePath, TAB_PATH } from "./navigation.ts";
import { currentEntry, linedUpByHand, type QueueState } from "./queue.ts";
import { recentlyPlayedContext } from "./recentlyPlayed.ts";

/** A page songs play from. */
export type PlayingFromPage =
  /** The Library's playlist, artist or genre. */
  | { readonly kind: "playlist" | "artist" | "genre"; readonly id: number }
  | { readonly kind: "favorites"; readonly id: null }
  /** A smart playlist (a Made for you id). */
  | { readonly kind: "smart"; readonly id: string }
  | { readonly kind: "ytPlaylist" | "ytArtist"; readonly id: string }
  /** A YouTube Music artist's page opened by name: its id is the name. */
  | { readonly kind: "ytArtistNamed"; readonly id: string }
  /** A Discover, artist or genre mix. */
  | { readonly kind: "discoverMix"; readonly id: string };

export type PlayingFrom =
  | { readonly kind: "page"; readonly page: PlayingFromPage }
  | { readonly kind: "magicQueue" }
  | { readonly kind: "addedByYou" };

const BY_NAME = "name:";

/** The page [state]'s context is, or null for an album and whatever has none. */
const contextPage = (state: QueueState, trackId: string): PlayingFromPage | null => {
  if (state.context?.kind === "favorites") return { kind: "favorites", id: null };
  // A mix played again from Recently played is still that mix.
  const { kind, id } =
    state.context?.kind === "genre"
      ? state.context
      : recentlyPlayedContext(state.context, trackId).context;
  if (id === null) return null;
  switch (kind) {
    case "playlist":
    case "artist":
    case "genre":
      return /^\d+$/.test(id) ? { kind, id: Number(id) } : null;
    case "ytArtist":
      if (!id.startsWith(BY_NAME)) return { kind, id };
      return id === BY_NAME ? null : { kind: "ytArtistNamed", id: id.slice(BY_NAME.length) };
    case "smart":
    case "ytPlaylist":
    case "discoverMix":
      return { kind, id };
    default:
      return null;
  }
};

/**
 * What the song playing in [state] plays from; null when nothing is said. [session] is the Magic
 * Queue session saved: one that continued a list says so only over the songs it picked.
 */
export const playingFrom = (
  state: QueueState,
  session: Pick<MagicSession, "id" | "picks" | "continuation" | "plainPlay"> | null,
): PlayingFrom | null => {
  const entry = currentEntry(state);
  if (entry === null) return null;
  // Wherever a drag left it in the Queue: the owner did add it.
  if (linedUpByHand(entry)) return { kind: "addedByYou" };
  // A guest's request.
  if (entry.contextIndex === null) return null;
  if (state.context?.kind === MAGIC_QUEUE_CONTEXT) {
    const own =
      session !== null &&
      isMagicQueue(session, state) &&
      session.plainPlay !== true &&
      (session.continuation !== true || session.picks?.[entry.trackId] !== undefined);
    return own ? { kind: "magicQueue" } : null;
  }
  const page = contextPage(state, entry.trackId);
  return page === null ? null : { kind: "page", page };
};

/** Whether [pathname] is [path], as it is written or decoded. */
const isPath = (pathname: string, path: string): boolean =>
  pathname === path || pathname === decodeURIComponent(path);

/**
 * Whether the screen at [pathname] is [page], so a tap only closes Now Playing over it. A YouTube
 * Music artist's page opened by name doesn't have the name in its path: never.
 */
export const isPlayingFromPage = (page: PlayingFromPage, pathname: string): boolean => {
  switch (page.kind) {
    case "playlist":
    case "artist":
    case "genre":
      return isDetailPath(pathname, page.kind, page.id);
    case "favorites":
      return (
        pathname === TAB_PATH.favorites || pathname === `${TAB_PATH.library}${TAB_PATH.favorites}`
      );
    case "ytArtistNamed":
      return false;
    case "smart":
      return isPath(pathname, libraryPagePath("smart", page.id));
    case "ytPlaylist":
      return isPath(pathname, libraryPagePath("yt-playlist", page.id));
    case "ytArtist":
      return isPath(pathname, libraryPagePath("yt-artist", page.id));
    case "discoverMix":
      return isPath(pathname, discoverMixPath(page.id));
  }
};
