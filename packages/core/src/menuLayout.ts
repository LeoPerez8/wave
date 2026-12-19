/**
 * How a long-press menu lays out what it offers, compact enough that a
 * song's sheet is about half the screen: one row of cards (the play actions,
 * then the quick ones), its common entries as its list, and its rare ones
 * behind More. Each menu's entries come from its own planner (`itemActions`,
 * `ytSongActions`, `discoverMixActions`…); this decides where each goes.
 */

import { en } from "./catalogueEn.ts";
import type { ItemKind } from "./itemActions.ts";

/** A play action shown as a card in a menu's row of cards, in this order. */
export type PlayCard = "play" | "playNext" | "addToQueue";

/** Whether [card] is a play card, not a quick one. */
export const isPlayCard = (card: MenuCard): card is PlayCard =>
  card === "play" || card === "playNext" || card === "addToQueue";

/** An entry a menu draws as a card after its play cards, when there's room: in this order. */
export type QuickCard = "addToPlaylist" | "favorite" | "unfavorite";

/** One of a menu's cards: a play card, or a quick one. */
export type MenuCard = PlayCard | QuickCard;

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
  "album" | "artist" | "playlist" | "genre" | "section" | "discoverMix" | "ytAlbum" | "ytArtist";

/** What plays as a whole from its menu: Play and Shuffle, besides the queue. */
const COLLECTIONS: ReadonlySet<MenuSubject> = new Set<CollectionSubject>([
  "album",
  "artist",
  "playlist",
  "genre",
  "section",
  "discoverMix",
  "ytAlbum",
  "ytArtist",
]);

const QUEUE_CARDS = ["playNext", "addToQueue"] as const;

/** The quick cards, in the order they join the play cards. */
const QUICK_CARDS: readonly QuickCard[] = ["addToPlaylist", "favorite", "unfavorite"];

/** The most cards a menu's row holds. */
const MAX_CARDS = 5;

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

const isQueueEntry = (entry: { readonly action: string }): boolean =>
  entry.action === "playNext" || entry.action === "addToQueue";

const isQuickEntry = (entry: { readonly action: string }): boolean =>
  (QUICK_CARDS as readonly string[]).includes(entry.action);

/**
 * Lays out [subject]'s menu from its [entries].
 *
 * Cards: a collection has Play, Play Next and Add to Queue, and Shuffle
 * first in its list, unless it's [empty] (no songs to play, as a YT Music
 * artist's page can be): then neither. A song (a tap already plays it) has
 * no Play card, and only the queue cards its entries offer (none for a
 * missing song, or an unavailable entry). The quick entries (Add to
 * Playlist, Favorite or Unfavorite) follow as cards, up to five cards in
 * all; one that doesn't fit leads the list, after Shuffle.
 *
 * Share and the rare entries (`RARE`) go behind More when there are two or more; a
 * single one stays in the list. The list and More keep the planner's order.
 *
 * Entries asked to come [last] (Library Health's Leave as Is) end the list, after every
 * entry in it (a lone rare entry included), and never go behind More: they stay in view
 * without pulling the sheet up. More keeps its own entries.
 */
export const menuLayout = <E extends { readonly action: string }>(
  subject: MenuSubject,
  entries: readonly E[],
  { empty = false, last = [] }: { readonly empty?: boolean; readonly last?: readonly E[] } = {},
): MenuLayout<E> => {
  const collection = COLLECTIONS.has(subject) && !empty;
  const playCards: readonly PlayCard[] = empty
    ? []
    : collection
      ? ["play", ...QUEUE_CARDS]
      : QUEUE_CARDS.filter((card) => entries.some((entry) => entry.action === card));
  const offered = entries.filter((entry) => !isQueueEntry(entry));
  const carded = QUICK_CARDS.filter((card) => offered.some((entry) => entry.action === card)).slice(
    0,
    Math.max(0, MAX_CARDS - playCards.length),
  );
  const rest = offered.filter((entry) => !(carded as readonly string[]).includes(entry.action));
  const rare = rest.filter((entry) => RARE.has(entry.action));
  const more = rare.length >= 2 ? rare : [];
  const common = rest.filter((entry) => !more.includes(entry));
  // A quick entry that didn't fit leads the list.
  const list = [...common.filter(isQuickEntry), ...common.filter((entry) => !isQuickEntry(entry))];
  const listed = [...list, ...last];
  return {
    cards: [...playCards, ...carded],
    list: collection ? [{ action: "shuffle" }, ...listed] : listed,
    more,
  };
};
