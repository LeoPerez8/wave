/**
 * How a long-press menu lays out what it offers, compact enough that a
 * song's sheet is about half the screen: one row of shortcuts,
 * its common entries as its list, and its rare ones
 * behind More. Each menu's entries come from its own planner (`itemActions`,
 * `ytSongActions`, `discoverMixActions`…); this decides where each goes.
 */

import { MAX_MENU_CARDS, readSongShortcuts, type SongShortcut } from "./songShortcuts.ts";
import { en } from "./catalogueEn.ts";
import type { ItemKind } from "./itemActions.ts";

/** A play action shown as a card in a menu's row of cards, in this order. */
export type PlayCard = "play" | "playNext" | "addToQueue";

/** Whether [card] is a play card, not a quick one. */
export const isPlayCard = (card: MenuCard): card is PlayCard =>
  card === "play" || card === "playNext" || card === "addToQueue";

/** An entry a menu draws as a card after its play cards, when there's room: in this order. */
export type QuickCard = "addToPlaylist" | "favorite" | "unfavorite";

/** A collection's play or quick card, or a song shortcut. */
export type MenuCard = PlayCard | QuickCard | SongShortcut;

/** What a menu's Shuffle row does: plays the collection shuffled, as its page's Shuffle does. */
export type PlayAction = PlayCard | "shuffle";

/** What each play action says, on its row and to screen readers, in English (`strings.itemActions.playLabels`). */
export const PLAY_ACTION_LABELS: { readonly [A in PlayAction]: string } = en.itemActions.playLabels;

/** Each card's short caption in English (`strings.itemActions.cardLabels`). */
export const MENU_CARD_LABELS: { readonly [C in MenuCard]: string } = en.itemActions.cardLabels;

/**
 * What a long-press menu is about: a Library item (`ItemKind`; a track
 * covers the Library's songs and a playlist's unsearched entries), a
 * Discover mix, a YT Music album, artist or song, or a playlist's
 * unavailable entry.
 */
export type MenuSubject =
  ItemKind | "discoverMix" | "ytAlbum" | "ytArtist" | "ytSong" | "unavailableEntry";

/** A menu's cards, then its list (Shuffle first on a collection's), then what waits behind More. */
export interface MenuLayout<E> {
  readonly cards: readonly MenuCard[];
  readonly list: readonly (E | { readonly action: "shuffle" })[];
  /** Empty unless there are two or more: More never hides just one entry. */
  readonly more: readonly E[];
}

/** A subject that plays as a whole from its menu: Play and Shuffle, besides the queue. */
export type CollectionSubject =
  "album" | "artist" | "playlist" | "genre" | "discoverMix" | "ytAlbum" | "ytArtist";

/** What plays as a whole from its menu: Play and Shuffle, besides the queue. */
const COLLECTIONS: ReadonlySet<MenuSubject> = new Set<CollectionSubject>([
  "album",
  "artist",
  "playlist",
  "genre",
  "discoverMix",
  "ytAlbum",
  "ytArtist",
]);

const QUEUE_CARDS = ["playNext", "addToQueue"] as const;

/** The quick cards, in the order they join the play cards. */
const QUICK_CARDS: readonly QuickCard[] = ["addToPlaylist", "favorite", "unfavorite"];

/** Resolve the saved order against this song's actual offers, including the current star state. */
const songCards = (
  shortcuts: readonly SongShortcut[],
  entries: readonly { readonly action: string }[],
): MenuCard[] => {
  const offered = new Set(entries.map((entry) => entry.action));
  return [...new Set(shortcuts)]
    .map((id) => (id === "favorite" && offered.has("unfavorite") ? ("unfavorite" as const) : id))
    .filter((id) => offered.has(id))
    .slice(0, MAX_MENU_CARDS);
};

/** Share, and editing, maintenance and destructive entries: they wait behind More. */
const RARE: ReadonlySet<string> = new Set([
  "share",
  "dislike",
  "removeDislike",
  "fixSong",
  "fixSongs",
  "editSong",
  "releaseDate",
  "select",
  "delete",
  "removeFromLibrary",
  "deletePlaylist",
  "renamePlaylist",
  "leavePlaylist",
  "makeCollaborative",
]);

/** Within a song menu, removal from the current list comes just before permanent removal. */
const removalOrder = (action: string): number => {
  switch (action) {
    case "removeFromPlaylist":
    case "takeOut":
    case "removeFromQueue":
    case "removeFromHistory":
      return 1;
    case "delete":
    case "removeFromLibrary":
      return 2;
    default:
      return 0;
  }
};

/** The same song actions move to the end of the sheet and share a divider group. */
export const isSongRemoval = (action: string): boolean => removalOrder(action) > 0;

const collectionCards = (
  playable: boolean,
  entries: readonly { readonly action: string }[],
): MenuCard[] => {
  const cards: MenuCard[] = playable ? ["play", ...QUEUE_CARDS] : [];
  for (const card of QUICK_CARDS) {
    if (cards.length < MAX_MENU_CARDS && entries.some((entry) => entry.action === card))
      cards.push(card);
  }
  return cards;
};

const isQueueEntry = (entry: { readonly action: string }): boolean =>
  entry.action === "playNext" || entry.action === "addToQueue";

const isQuickEntry = (entry: { readonly action: string }): boolean =>
  (QUICK_CARDS as readonly string[]).includes(entry.action);

/**
 * Lays out [subject]'s menu from its [entries].
 *
 * Cards: a collection has Play, Play Next and Add to Queue, and Shuffle
 * first in its list, unless it's [empty]. Its quick actions follow until
 * the row is full. Songs use the chosen [songShortcuts] in order and
 * skip unavailable actions. Unpinned actions keep their planner order.
 *
 * Share and the rare entries (`RARE`) go behind More when there are two or more; a
 * single one stays in the list. Songs group removal last, preserving order within each group.
 *
 * Entries asked to come [last] (Library Health's Leave as Is) end the list, after every
 * entry in it (a lone rare entry included), and never go behind More: they stay in view
 * without pulling the sheet up. More keeps its own entries.
 */
export const menuLayout = <E extends { readonly action: string }>(
  subject: MenuSubject,
  entries: readonly E[],
  {
    empty = false,
    last = [],
    songShortcuts = readSongShortcuts(null),
  }: {
    readonly empty?: boolean;
    readonly last?: readonly E[];
    readonly songShortcuts?: readonly SongShortcut[] | undefined;
  } = {},
): MenuLayout<E> => {
  const collection = COLLECTIONS.has(subject) && !empty;
  const song = subject === "track" || subject === "ytSong";
  const offered = song && !empty ? entries : entries.filter((entry) => !isQueueEntry(entry));
  const cards: MenuCard[] = song
    ? songCards(songShortcuts, offered)
    : collectionCards(collection, offered);
  const rest = offered.filter((entry) => !(cards as readonly string[]).includes(entry.action));
  if (song) rest.sort((a, b) => removalOrder(a.action) - removalOrder(b.action));
  const rare = rest.filter(
    (entry) => RARE.has(entry.action) || (song && isSongRemoval(entry.action)),
  );
  const more = rare.length >= 2 ? rare : [];
  const common = rest.filter((entry) => !more.includes(entry));
  // On collections, a quick entry that did not fit leads the list.
  const list = song
    ? common
    : [...common.filter(isQuickEntry), ...common.filter((entry) => !isQuickEntry(entry))];
  const listed = [...list, ...last];
  return {
    cards,
    list: collection ? [{ action: "shuffle" }, ...listed] : listed,
    more,
  };
};
