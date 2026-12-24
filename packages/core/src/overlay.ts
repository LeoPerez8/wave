/**
 * Wave's dialogs and menus float as glass cards over the app. Decide where a
 * card sits on screen, given its measured height.
 */

import { resolveSkipSwipe } from "./swipe.ts";

/** Four edges, in dp: how far in each one sits (insets), or where (a rect in the window). */
interface Edges {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

/** How far system bars (and cutouts) reach in from each edge of the window. */
export type OverlayInsets = Edges;

export interface OverlayCardInput {
  /** The app window, in dp. */
  readonly window: { readonly width: number; readonly height: number };
  /** System bars (and cutouts) the card must stay clear of, in dp. */
  readonly insets: OverlayInsets;
  /** Gap kept between the card and the screen edges or system bars, in dp. */
  readonly margin: number;
  /** The card never grows wider than this, in dp (tablets, landscape). */
  readonly maxWidth: number;
  /** The card's laid-out content height, in dp. */
  readonly cardHeight: number;
  /**
   * Where the card sits: centred (the default), or near the top for a card
   * someone types into, so it stays put as the keyboard comes and goes.
   */
  readonly align?: OverlayAlign;
  /** A centred card temporarily has a focused search field. */
  readonly searching?: boolean;
  /**
   * Height of an open on-screen keyboard, in dp, measured above the bottom
   * inset (Android reports it without the navigation bar). 0 or absent when closed.
   */
  readonly keyboard?: number;
  /** Open next to this (a menu next to its row) rather than centred. */
  readonly anchor?: OverlayAnchor | undefined;
  /**
   * Dock to the window's bottom edge as a sheet (a long-press menu about one
   * thing), wherever its [anchor] is (`placeSheet`).
   */
  readonly sheet?: boolean | undefined;
  /**
   * The height of the frame the [insets] are measured in (the safe area's
   * frame: the whole screen when drawing edge to edge), in dp. The bottom bar
   * runs up `insets.bottom` from its foot, and a sheet pads its own foot only
   * by the part of the bar its [window] reaches over. The window's height when
   * absent: the window covers the whole bar.
   */
  readonly insetFrameHeight?: number | undefined;
  /**
   * The system text size against the default (Android's font scale): larger
   * text makes a card's heading and entries taller, so an anchored card needs
   * more room beside its anchor. 1 when absent.
   */
  readonly textScale?: number | undefined;
}

/** A rectangle in the app window, in dp. */
export type OverlayRect = Edges;

export interface OverlayAnchor {
  /** What the card opens next to, e.g. the long-pressed row. */
  readonly rect: OverlayRect;
  /** Space kept between the card and the anchor, in dp. */
  readonly gap: number;
  /**
   * The shortest the card gets to stay beside the anchor when it fits on
   * neither side (its content scrolls), in dp at the default text size; it
   * grows in step with larger text (`textScale`). With less room than this on
   * both sides it covers the anchor instead. 0 when absent.
   */
  readonly minHeight?: number;
}

export type OverlayAlign = "center" | "top";

export interface OverlayCardFrame {
  readonly left: number;
  readonly top: number;
  /**
   * A sheet's distance from the window's bottom edge, in dp, which places it
   * instead of `top`: content that grows (More's entries, a settling row)
   * grows it upward, its foot never leaving the edge. Absent on a floating card.
   */
  readonly bottom?: number;
  readonly width: number;
  /** The tallest the card may be; taller content scrolls inside it. */
  readonly maxHeight: number;
  /** Which side of its anchor an anchored card opened on. */
  readonly side?: "below" | "above";
  /**
   * Which way a card's entries run, first to last: "down" from its top edge,
   * or "up" from its bottom edge, so the first one is always nearest the
   * finger that opened it.
   */
  readonly flow: OverlayFlow;
  /**
   * A sheet's padding inside its foot, in dp: the gesture or navigation bar's
   * inset, which the sheet draws behind. Absent on a floating card.
   */
  readonly paddingBottom?: number;
}

/** Which way a card's entries run, first to last. */
export type OverlayFlow = "down" | "up";

/** Whether the measured entries need to scroll in their laid-out viewport. */
export const cardListOverflows = (contentHeight: number, viewportHeight: number): boolean =>
  viewportHeight > 0 && contentHeight > viewportHeight + 1;

/**
 * Whether a card keeps an open on-screen keyboard and stays clear of it. Only a
 * card someone types into (`align` "top", or one searching) does. Any other card
 * (every menu) closes an open keyboard as it opens, so the first tap on an entry
 * runs the entry rather than just closing the keyboard, and lays out as if it
 * were already gone so it doesn't jump when it goes: it needs no keyboard height.
 */
export const cardKeepsKeyboard = (input: {
  readonly align?: OverlayAlign | undefined;
  readonly searching?: boolean;
}): boolean => input.align === "top" || input.searching === true;

/**
 * A card in the space between the system bars, a margin clear of everything:
 * centred, or a margin below the top bar when `align` is "top". An open
 * keyboard takes its height off the bottom of that space. With an `anchor`,
 * next to it instead (`placeNextTo`); as a `sheet`, docked to the window's
 * bottom edge wherever its anchor is (`placeSheet`).
 */
export const placeOverlayCard = (input: OverlayCardInput): OverlayCardFrame => {
  if (input.sheet === true) return placeSheet(input);
  if (input.anchor !== undefined) return placeNextTo(input, input.anchor);
  const { window, insets, margin, maxWidth, cardHeight, align = "center", keyboard = 0 } = input;
  const areaWidth = window.width - insets.left - insets.right;
  const areaHeight = window.height - insets.top - insets.bottom - keyboard;
  const width = Math.min(areaWidth - margin * 2, maxWidth);
  const maxHeight = Math.max(0, areaHeight - margin * 2);
  const height = Math.min(cardHeight, maxHeight);
  return {
    left: Math.round(insets.left + (areaWidth - width) / 2),
    top: Math.round(
      insets.top + (align === "top" || input.searching ? margin : (areaHeight - height) / 2),
    ),
    width,
    maxHeight,
    flow: "down",
  };
};

/** Room a sheet keeps clear under the status bar, in dp, so the app shows above it. */
const SHEET_TOP_CLEARANCE = 48;

/**
 * A sheet docked to the window's bottom edge: as wide as the window between
 * any side bars, up to `maxWidth` and centred (tablets, landscape), its foot
 * on the window's bottom with the gesture bar's inset as padding inside it,
 * and as tall as its content up to the window less the status bar and 48 dp;
 * taller content scrolls. It is placed by its foot, so it grows upward. Only
 * the part of the bottom bar the window reaches over pads its foot: a window
 * that ends above the navigation bar needs none. The same place whatever
 * opened it, its entries always running down. An open keyboard changes
 * nothing: a menu closes it.
 */
const placeSheet = ({
  window,
  insets,
  maxWidth,
  cardHeight,
  insetFrameHeight = window.height,
}: OverlayCardInput): OverlayCardFrame => {
  const areaWidth = window.width - insets.left - insets.right;
  const width = Math.min(areaWidth, maxWidth);
  const maxHeight = Math.max(0, window.height - insets.top - SHEET_TOP_CLEARANCE);
  const barTop = insetFrameHeight - insets.bottom;
  return {
    left: Math.round(insets.left + (areaWidth - width) / 2),
    top: Math.round(window.height - Math.min(cardHeight, maxHeight)),
    bottom: 0,
    width,
    maxHeight,
    flow: "down",
    paddingBottom: Math.min(insets.bottom, Math.max(0, window.height - barTop)),
  };
};

/** How a drag down on a sheet's grabber or heading ended. */
export interface SheetSwipe {
  /** Distance dragged, in dp; positive is down. */
  readonly translationY: number;
  /** Speed when the finger lifted, in dp/s; positive is down. */
  readonly velocityY: number;
  /** The sheet's height, in dp. */
  readonly height: number;
}

/**
 * Whether a finished drag on a sheet closes it; otherwise it settles back.
 * Down past a third of its height, or a fling down, with the mini player's
 * thresholds; a fling back up keeps it.
 */
export const sheetSwipeCloses = ({ translationY, velocityY, height }: SheetSwipe): boolean =>
  // Down is "previous" on the mini player's axis, where positive is right.
  resolveSkipSwipe({ translationX: translationY, velocityX: velocityY, width: height }) ===
  "previous";

/** An expanded menu's sheet under a drag down. */
export interface MenuSheetDrag {
  /** Distance dragged, in dp; positive is down. */
  readonly translationY: number;
  /** The sheet's height on screen with its extra rows folded, in dp. */
  readonly reducedHeight: number;
  /** What the extra rows add to its content, in dp. */
  readonly extraHeight: number;
  /** The tallest the sheet stands, in dp; content past it scrolls. */
  readonly maxHeight: number;
}

/** How much of the extra rows is on screen when expanded: the pull that folds them away. */
const menuSheetFold = ({ reducedHeight, extraHeight, maxHeight }: MenuSheetDrag): number => {
  "worklet";
  return Math.max(0, Math.min(maxHeight, reducedHeight + extraHeight) - reducedHeight);
};

/**
 * An expanded menu's sheet under the finger: the extra rows fold away first, with the sheet's
 * foot in place, then the whole sheet moves down. With its list scrolled, folding would move the
 * rows under the finger, so the whole sheet moves from the start, as it does when expanding put
 * no more of it on screen. `reveal` is the share of the extra rows left (1 is all of them),
 * `lowered` how far the sheet sits below its place, `reduced` whether it passed its reduced height.
 */
export const menuSheetPull = (
  drag: MenuSheetDrag & { readonly scrolled: boolean },
): { readonly reveal: number; readonly lowered: number; readonly reduced: boolean } => {
  "worklet";
  const { translationY, extraHeight, scrolled } = drag;
  if (translationY <= 0) return { reveal: 1, lowered: 0, reduced: false };
  const fold = menuSheetFold(drag);
  if (scrolled || fold === 0) {
    return { reveal: 1, lowered: translationY, reduced: fold > 0 && translationY >= fold };
  }
  return translationY < fold
    ? { reveal: (fold - translationY) / extraHeight, lowered: 0, reduced: false }
    : { reveal: 0, lowered: translationY - fold, reduced: true };
};

/** How long a released sheet is taken to carry on at the finger's speed, in seconds. */
const MENU_SHEET_GLIDE = 0.2;

/** A flick up at least this fast keeps the sheet expanded, in dp/s. */
const MENU_SHEET_FLICK = 600;

/**
 * Where an expanded menu's sheet settles after a drag down: the nearest of its two heights and
 * closed to where the finger's speed would carry it. A flick back up keeps it expanded, and so
 * does a short drag when both heights are the same on screen.
 */
export const settleMenuSheet = (
  drag: MenuSheetDrag & {
    /** Speed when the finger lifted, in dp/s; positive is down. */
    readonly velocityY: number;
  },
): "expanded" | "reduced" | "closed" => {
  const { translationY, velocityY, reducedHeight } = drag;
  if (velocityY <= -MENU_SHEET_FLICK) return "expanded";
  const fold = menuSheetFold(drag);
  const rest = translationY + velocityY * MENU_SHEET_GLIDE;
  if (rest >= fold + reducedHeight / 2) return "closed";
  return fold > 0 && rest >= fold / 2 ? "reduced" : "expanded";
};

/**
 * Below the anchor, or above it when the card wouldn't fit below; always a
 * margin clear of the system bars, but free to draw over the floating chrome
 * (tab bar, mini player, selection bar), as a centred card does. Too tall for
 * either side, it shrinks into the roomier one (down to the anchor's
 * `minHeight`, scaled with the text), so it never covers the anchor, nor the
 * finger holding it.
 */
const placeNextTo = (
  { window, insets, margin, maxWidth, cardHeight, textScale = 1 }: OverlayCardInput,
  { rect, gap, minHeight: leastHeight = 0 }: OverlayAnchor,
): OverlayCardFrame => {
  // A heading and a few entries, however large the text draws them (never smaller than usual).
  const minHeight = leastHeight * Math.max(1, textScale);
  const areaWidth = window.width - insets.left - insets.right;
  const width = Math.min(areaWidth - margin * 2, maxWidth);
  const highest = insets.top + margin;
  const lowest = window.height - insets.bottom - margin;
  // The card's edges beside the anchor, kept within the space it may use: a row reaching
  // into the gesture bar leaves no more room above it than the bar's top does, and a row
  // scrolled up under the status bar no more below it than the bar's foot does.
  const below = Math.max(rect.bottom + gap, highest);
  const above = Math.min(rect.top - gap, lowest);
  const roomBelow = lowest - below;
  const roomAbove = above - highest;
  const side =
    cardHeight <= roomBelow || (cardHeight > roomAbove && roomBelow >= roomAbove)
      ? "below"
      : "above";
  const room = side === "below" ? roomBelow : roomAbove;
  // Where even the roomier side is cramped, the card may use the whole height and cover the anchor.
  const maxHeight = Math.max(0, cardHeight <= room || room >= minHeight ? room : lowest - highest);
  const height = Math.min(cardHeight, maxHeight);
  const top = Math.min(
    Math.max(side === "below" ? below : above - height, highest),
    lowest - height,
  );
  // Centred on the anchor where the card is narrower than the screen (tablets, landscape).
  const leftmost = insets.left + margin;
  const rightmost = window.width - insets.right - margin - width;
  const left = Math.min(Math.max((rect.left + rect.right - width) / 2, leftmost), rightmost);
  return {
    left: Math.round(left),
    top: Math.round(top),
    width,
    maxHeight,
    side,
    flow: side === "below" ? "down" : "up",
  };
};

/**
 * Whether entry `index` of a card's `count` entries (in their logical
 * order, first one nearest the finger) draws a hairline under it: every entry
 * but the one at the card's bottom edge, whichever way they run.
 */
export const entryDivider = (index: number, count: number, flow: OverlayFlow): boolean =>
  flow === "down" ? index < count - 1 : index > 0;

/**
 * A card's content height, for `placeOverlayCard`, from a fresh layout of it
 * (`laidOut`) under its `maxHeight`. A layout shorter than the limit is the
 * content's own height; one the limit cut short (to within a pixel) says only
 * that the content is at least that tall, so the taller height measured
 * before (`known`) still stands. A layout less than a dp from `known` keeps
 * it: edges snap to pixels, so moving the card changes its height by up to a
 * pixel, and following that would move a centred card back and forth every
 * frame (#2053).
 */
export const cardContentHeight = (input: {
  /** The content height measured before, in dp. */
  readonly known: number;
  /** The card's height in this layout, in dp. */
  readonly laidOut: number;
  /** The tallest the card was allowed to be in that layout, in dp. */
  readonly maxHeight: number;
  /** Filtering keeps the full card's height until search closes. */
  readonly searching?: boolean;
}): number =>
  input.searching || Math.abs(input.laidOut - input.known) < 1
    ? input.known
    : input.laidOut < input.maxHeight - 1
      ? input.laidOut
      : Math.max(input.known, input.laidOut);
