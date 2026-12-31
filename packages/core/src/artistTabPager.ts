/**
 * The artist page's tabs as the list scrolls and the content is swiped: when the tab bar pins
 * under Back, where a tab chosen while it's pinned opens, and which tab a sideways swipe
 * settles on (docs/spec.md › Artist page).
 */

import type { ArtistTab } from "./artistTabs.ts";
import { resolveSkipSwipe, type SkipSwipe } from "./swipe.ts";

/** Where the artist page's tab bar sits, against how far its list has scrolled. */
export interface ArtistTabBarPlace {
  /** How far the list has scrolled, in dp. */
  readonly scroll: number;
  /** The tab bar's top in the list's content, in dp: 0 until it's measured. */
  readonly barTop: number;
  /** The height of Back's bar laid over the page's top, in dp. */
  readonly headerHeight: number;
}

/** The scroll at which the tab bar reaches Back's bar; null until the bar is measured. */
const pinsAt = ({ barTop, headerHeight }: Omit<ArtistTabBarPlace, "scroll">): number | null => {
  "worklet";
  return barTop > 0 ? Math.max(0, barTop - headerHeight) : null;
};

/**
 * Whether the tab bar is pinned under Back: the list has scrolled it up to Back's bar. Runs on
 * the UI thread as the list scrolls.
 */
export const artistTabBarPinned = (place: ArtistTabBarPlace): boolean => {
  "worklet";
  const at = pinsAt(place);
  return at !== null && place.scroll >= at;
};

/**
 * Where the list goes when a tab is chosen: with the bar pinned, to the new tab's top, right
 * under the pinned bar, so it doesn't open partway down; else null, and the page stays where it
 * is with the bar in its head.
 */
export const artistTabOpening = (place: ArtistTabBarPlace): number | null =>
  artistTabBarPinned(place) ? pinsAt(place) : null;

/** What the owner has open on the artist page: the tab shown and Find in artist's query in it. */
export interface ArtistTabVisit {
  readonly tab: ArtistTab;
  readonly query: string;
}

/** The owner choosing a tab: the visit after it, where the list goes and whether a selection ends. */
export interface ArtistTabChoice {
  readonly visit: ArtistTabVisit;
  /** The scroll the list goes to (`artistTabOpening`), or null to stay where it is. */
  readonly opening: number | null;
  /** Whether a selection ends: what it held isn't on screen anymore. */
  readonly endsSelection: boolean;
}

/**
 * The owner choosing tab [to] (a tap on the bar, pinned or not, or a swipe) from [visit]: another
 * tab opens with Find empty, since a query narrows the songs of the tab it was typed in and the
 * next tab's are others; a selection ends; with the bar pinned the tab opens right under it.
 * Choosing the tab already shown changes nothing.
 */
export const chooseArtistTab = (
  visit: ArtistTabVisit,
  to: ArtistTab,
  place: ArtistTabBarPlace,
): ArtistTabChoice =>
  to === visit.tab
    ? { visit, opening: null, endsSelection: false }
    : { visit: { tab: to, query: "" }, opening: artistTabOpening(place), endsSelection: true };

/**
 * The scroll that puts what is [under] dp into the tab's list right under the pinned bar: Find in
 * artist's field, clear of the keyboard. Null until the bar is measured.
 */
export const artistTabScroll = (
  place: Omit<ArtistTabBarPlace, "scroll">,
  under: number,
): number | null => {
  const at = pinsAt(place);
  return at === null ? null : at + under;
};

/**
 * The least height of the list's content: the scroll that pins the bar, or that brings what is
 * [under] dp into the tab up to it, and a screen's height under it. A tab shorter than the screen
 * still opens right under the pinned bar, and Find's field stays where it is however few songs it
 * finds. Undefined until the bar is measured.
 */
export const artistTabsMinHeight = ({
  viewportHeight,
  under = 0,
  ...place
}: Omit<ArtistTabBarPlace, "scroll"> & {
  /** The list's height on screen, in dp. */
  readonly viewportHeight: number;
  readonly under?: number;
}): number | undefined => {
  const at = artistTabScroll(place, under);
  return at === null ? undefined : at + viewportHeight;
};

/** A sideways swipe across the artist page's content, let go. */
export interface ArtistTabSwipe extends SkipSwipe {
  /** The tabs the bar offers, in order. */
  readonly tabs: readonly ArtistTab[];
  /** The tab shown as the swipe started. */
  readonly from: ArtistTab;
}

/**
 * The tab a finished swipe settles on: a swipe left moves to the next tab and a swipe right to
 * the previous one, by the travel and speed that skip a song on the mini player
 * (`resolveSkipSwipe`); anything else, or a swipe past the first or last tab, stays. A tab no
 * longer offered settles on the first.
 */
export const settleArtistTabSwipe = ({ tabs, from, ...swipe }: ArtistTabSwipe): ArtistTab => {
  const at = tabs.indexOf(from);
  if (at < 0) return tabs[0] ?? from;
  const turn = resolveSkipSwipe(swipe);
  const to = turn === "next" ? at + 1 : turn === "previous" ? at - 1 : at;
  return tabs[to] ?? from;
};
