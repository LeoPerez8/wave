/**
 * The order of the Playlists list (Library › Playlists, the Playlists tab and
 * Android Auto's Playlists alike), picked under Sort by on the Playlists
 * title's card: by name, newest first, most recently played first, most songs
 * first, or the owner's own order (Custom), arranged by dragging.
 */

import { en } from "./catalogueEn.ts";
import { compareStrings } from "./library.ts";
import { moveItem } from "./playlists.ts";
import { withinDragGroup } from "./reorder.ts";
import { readStoredRecord } from "./storedJson.ts";

/** A way to order playlists. */
export type PlaylistSort = "name" | "added" | "played" | "songs" | "custom";

/** The sorts in the order the card offers them, each with its entry's label. */
export const PLAYLIST_SORTS: readonly {
  readonly sort: PlaylistSort;
  readonly label: string;
}[] = [
  { sort: "name", label: en.playlists.sorts.name },
  { sort: "added", label: en.playlists.sorts.added },
  { sort: "played", label: en.playlists.sorts.played },
  { sort: "songs", label: en.playlists.sorts.songs },
  { sort: "custom", label: en.playlists.sorts.custom },
];

/**
 * The list's order as the owner left it: the sort, and the order they
 * arranged by hand (Custom's), kept while another sort shows so picking
 * Custom again brings it back. Playlist ids, first to last.
 */
export interface PlaylistOrder {
  readonly sort: PlaylistSort;
  readonly order: readonly number[];
}

/** Where the order is kept, on the phone and the computer alike (each its own; it doesn't sync). */
export const PLAYLIST_ORDER_SETTING = "settings.playlistOrder";

/** Whether [a] and [b] are the same sort and the same arranged order. */
export const samePlaylistOrder = (a: PlaylistOrder, b: PlaylistOrder): boolean =>
  a.sort === b.sort &&
  a.order.length === b.order.length &&
  a.order.every((id, index) => id === b.order[index]);

/** The order of an install that never picked one: by name, as the list always was. */
const DEFAULT_PLAYLIST_ORDER: PlaylistOrder = { sort: "name", order: [] };

/**
 * The order a stored value holds: nothing stored, or anything unreadable, is
 * by name; a sort this Wave doesn't know is by name, keeping the arranged order.
 */
export const parsePlaylistOrder = (stored: string | null): PlaylistOrder => {
  const record = readStoredRecord(stored);
  const sort =
    PLAYLIST_SORTS.find((choice) => choice.sort === record.sort)?.sort ??
    DEFAULT_PLAYLIST_ORDER.sort;
  const order = Array.isArray(record.order)
    ? record.order.filter((id): id is number => Number.isSafeInteger(id))
    : [];
  return { sort, order };
};

/** What to store for [order]: null (nothing) for the default. */
export const storedPlaylistOrder = ({ sort, order }: PlaylistOrder): string | null =>
  sort === DEFAULT_PLAYLIST_ORDER.sort && order.length === 0
    ? null
    : JSON.stringify({ sort, order });

/** What ordering a playlist takes. */
export interface SortablePlaylist {
  readonly id: number;
  /** Core's `sortKey` of its name. */
  readonly sort: string;
  /** When it was made, in ms since the epoch. */
  readonly createdAt: number;
  /** How many songs it holds, its unavailable entries counted, as its row says (Most songs). */
  readonly trackCount: number;
}

/** What orders the list besides the playlists themselves. */
export interface PlaylistOrdering extends PlaylistOrder {
  /** When a song last played from each playlist, by playlist id (Recently Played). */
  readonly lastPlayed: ReadonlyMap<number, number>;
}

const byName = (a: SortablePlaylist, b: SortablePlaylist): number =>
  compareStrings(a.sort, b.sort) || a.id - b.id;

const mostSongsFirst = (a: SortablePlaylist, b: SortablePlaylist): number =>
  b.trackCount - a.trackCount || byName(a, b);

const newestFirst = (a: SortablePlaylist, b: SortablePlaylist): number =>
  b.createdAt - a.createdAt || byName(a, b);

/**
 * [playlists] in the owner's [order]: those it doesn't hold yet (made or
 * imported since it was arranged) on top, newest first, then the rest as
 * arranged. Ids of playlists gone since are passed over.
 */
const customOrder = <P extends SortablePlaylist>(
  playlists: readonly P[],
  order: readonly number[],
): P[] => {
  const byId = new Map(playlists.map((playlist) => [playlist.id, playlist]));
  const arranged: P[] = [];
  for (const id of order) {
    const playlist = byId.get(id);
    if (playlist === undefined) continue;
    arranged.push(playlist);
    // An id stored twice keeps its first place.
    byId.delete(id);
  }
  const unarranged = [...byId.values()].sort(newestFirst);
  return [...unarranged, ...arranged];
};

/** [playlists] in the order [ordering] gives them. */
export const sortPlaylists = <P extends SortablePlaylist>(
  playlists: readonly P[],
  ordering: PlaylistOrdering,
): P[] => {
  const { sort, order, lastPlayed } = ordering;
  if (sort === "custom") return customOrder(playlists, order);
  // Never played sorts after any play.
  const playedAt = (playlist: SortablePlaylist): number =>
    lastPlayed.get(playlist.id) ?? Number.NEGATIVE_INFINITY;
  const latestPlayFirst = (a: SortablePlaylist, b: SortablePlaylist): number =>
    playedAt(b) - playedAt(a) || byName(a, b);
  const compares = {
    name: byName,
    added: newestFirst,
    played: latestPlayFirst,
    songs: mostSongsFirst,
  };
  return [...playlists].sort(compares[sort]);
};

/**
 * The order once the owner picks [chosen] on the card, [current] being what
 * the list shows [playlists] by now. Custom brings back the order arranged
 * before; with none (or none of its playlists left) it starts from the order
 * [current] shows them in.
 */
export const choosePlaylistSort = (
  current: PlaylistOrdering,
  chosen: PlaylistSort,
  playlists: readonly SortablePlaylist[],
): PlaylistOrder => {
  if (chosen !== "custom") return { sort: chosen, order: current.order };
  const arranged = new Set(current.order);
  if (playlists.some((playlist) => arranged.has(playlist.id))) {
    return { sort: chosen, order: current.order };
  }
  return { sort: chosen, order: sortPlaylists(playlists, current).map((playlist) => playlist.id) };
};

/**
 * The order after the playlist at [from] of [shown] (the ids in the order on
 * screen) is moved to [to]: Custom, from the order on screen whatever the sort
 * was. Null when it moves nothing (its own place, or past either end).
 */
export const movePlaylist = (
  shown: readonly number[],
  from: number,
  to: number,
): PlaylistOrder | null => {
  const inList = (index: number) => index >= 0 && index < shown.length;
  if (from === to || !inList(from) || !inList(to)) return null;
  return { sort: "custom", order: moveItem(shown, from, to) };
};

/** Where the pinned playlists are kept, beside the order: on this phone, never synced. */
export const PINNED_PLAYLISTS_SETTING = "settings.pinnedPlaylists";

/** The pinned playlists' ids a stored value holds; anything unreadable is none. */
export const parsePinnedPlaylists = (stored: string | null): readonly number[] => {
  const { pinned } = readStoredRecord(stored);
  return Array.isArray(pinned)
    ? [...new Set(pinned.filter((id): id is number => Number.isSafeInteger(id)))]
    : [];
};

/** What to store for [pinned]: null (nothing) for none. */
export const storedPinnedPlaylists = (pinned: readonly number[]): string | null =>
  pinned.length === 0 ? null : JSON.stringify({ pinned });

/** [pinned] with the playlist [id] pinned, or unpinned; the same array when it already is. */
export const pinPlaylist = (
  pinned: readonly number[],
  id: number,
  pin: boolean,
): readonly number[] => {
  if (pinned.includes(id) === pin) return pinned;
  return pin ? [...pinned, id] : pinned.filter((other) => other !== id);
};

/**
 * [pinned] without the playlists that are gone: neither listed ([playlists]) nor deleted with
 * Undo still offered ([undoable]). The same array when none is.
 */
export const keepPinnedPlaylists = (
  pinned: readonly number[],
  playlists: readonly { readonly id: number }[],
  undoable: ReadonlySet<number>,
): readonly number[] => {
  if (pinned.length === 0) return pinned;
  const listed = new Set(playlists.map((playlist) => playlist.id));
  const kept = pinned.filter((id) => listed.has(id) || undoable.has(id));
  return kept.length === pinned.length ? pinned : kept;
};

/** The Playlists list as it shows. */
export interface ShownPlaylists<P extends { readonly id: number } = SortablePlaylist> {
  /** In the order on screen: the pinned ones, then the rest, each group in the current sort. */
  readonly playlists: readonly P[];
  /** In the current sort alone, pins aside: what Find in Playlists narrows. */
  readonly sorted: readonly P[];
  /** How many are pinned: the first ones of [playlists]. */
  readonly pinnedCount: number;
}

/** [playlists] as the list shows them under [ordering], those of [pinned] on top. */
export const showPlaylists = <P extends SortablePlaylist>(
  playlists: readonly P[],
  ordering: PlaylistOrdering,
  pinned: readonly number[],
): ShownPlaylists<P> => {
  const sorted = sortPlaylists(playlists, ordering);
  if (pinned.length === 0) return { playlists: sorted, sorted, pinnedCount: 0 };
  const pins = new Set(pinned);
  const onTop = sorted.filter((playlist) => pins.has(playlist.id));
  const rest = sorted.filter((playlist) => !pins.has(playlist.id));
  return { playlists: [...onTop, ...rest], sorted, pinnedCount: onTop.length };
};

/**
 * The order after the playlist at [from] of the list [shown] is moved to [to], inside its own
 * group (the pinned ones, or the rest). Its group trades places in the order without pins, so
 * the other group keeps its own and an unpinned playlist goes back to where the order has it.
 * Null when it moves nothing, or would leave its group.
 */
export const moveShownPlaylist = (
  { playlists, sorted, pinnedCount }: ShownPlaylists<{ readonly id: number }>,
  from: number,
  to: number,
): PlaylistOrder | null => {
  if (withinDragGroup(from, to, pinnedCount) !== to) return null;
  const moved = movePlaylist(
    playlists.map((playlist) => playlist.id),
    from,
    to,
  );
  if (moved === null) return null;
  const group =
    from < pinnedCount ? moved.order.slice(0, pinnedCount) : moved.order.slice(pinnedCount);
  const members = new Set(group);
  let next = 0;
  return {
    sort: moved.sort,
    order: sorted.map(({ id }) => (members.has(id) ? (group[next++] ?? id) : id)),
  };
};
