import {
  acceptsNativeMenuCommand,
  nativeMenuPlan,
  type AppLanguage,
  type NativeMenuEntry,
  type NativeMenuPlan,
} from "@wave/core";

/**
 * A bounded Android Home shelf (#2253): Upcoming Shows' carousel or a Magic Queue page. Core and
 * the existing JS actions stay authoritative; the native shelf draws, recycles and opens each
 * card's published menu plan.
 */
export interface HomeViewportCard {
  readonly id: string;
  readonly presentation: "show" | "song";
  readonly title: string;
  readonly detail: string;
  readonly artwork: string | null;
  /**
   * What the cover's image is, besides its URI: the shelf drops its cached image when this
   * changes, even at the same URI (an artist photo fetched again keeps its path).
   */
  readonly artworkRevision?: string;
  readonly accessibilityLabel: string;
  /** What TalkBack says a tap does. */
  readonly pressLabel: string;
  /** What TalkBack says a hold does, when the card has a menu. */
  readonly menuLabel?: string;
  /** Core's whole long-press plan, published ahead of input (#2251). */
  readonly menu?: NativeMenuPlan;
  readonly selected?: boolean;
  readonly selecting?: boolean;
  readonly width?: number;
  readonly ticket?: {
    readonly day: string;
    readonly month: string;
    readonly weekday: string;
    readonly more?: string | null;
    readonly time: string | null;
    readonly city: string;
    readonly venue: string;
    readonly cardWidth: number;
    readonly stubWidth: number;
  };
}

export interface HomeViewportSection {
  readonly id: string;
  readonly presentation: HomeViewportCard["presentation"];
  readonly cards: readonly HomeViewportCard[];
  readonly columns?: number;
  readonly start?: number;
  readonly total?: number;
}

/** Home's colour tokens as `processColor` gives them, so the shelf never parses a colour. */
export interface HomeViewportColors {
  readonly background: number;
  readonly fill: number;
  readonly foreground: number;
  readonly secondary: number;
  readonly accent: number;
}

/** The native menu host's tokens, as #2251's other targets publish them. */
export interface HomeMenuTheme {
  readonly surface: number;
  readonly ink: number;
  readonly danger: number;
  readonly hairline: number;
  readonly scrim: number;
}

/** What the shelf draws, less the revision `NativeHomeViewport` gives it once it changes. */
export interface HomeViewportBody {
  readonly longPressDelayMs: number;
  readonly colors: HomeViewportColors;
  readonly menuTheme: HomeMenuTheme;
  readonly section: HomeViewportSection;
}

/** A card's long-press menu: the heading and entries its plan is made of, and what a row runs. */
export interface HomeCardMenu {
  readonly title: string;
  readonly entries: readonly NativeMenuEntry[];
  readonly run: (action: string) => void;
  /** The menu opened: a song's starts the reads of its Song Details. */
  readonly opened?: () => void;
}

const MAX_HOME_CARDS = 240;
const MAX_CARD_TEXT = 2_048;
const boundedText = (value: string, max = MAX_CARD_TEXT): boolean =>
  value.length > 0 && value.length <= max;

const validCard = (card: HomeViewportCard, section: HomeViewportSection): boolean => {
  if (
    !boundedText(card.id, 256) ||
    !boundedText(card.title, 512) ||
    card.detail.length > MAX_CARD_TEXT ||
    !boundedText(card.accessibilityLabel) ||
    !boundedText(card.pressLabel) ||
    (card.artwork !== null && card.artwork.length > 2_048) ||
    (card.artworkRevision !== undefined && !boundedText(card.artworkRevision, 128)) ||
    card.presentation !== section.presentation ||
    (card.width !== undefined &&
      (!Number.isFinite(card.width) || card.width < 1 || card.width > 1_500))
  )
    return false;
  if (
    card.menu !== undefined &&
    (card.menu.rows.length === 0 || card.menuLabel === undefined || !boundedText(card.menuLabel))
  )
    return false;
  if (card.presentation !== "show") return true;
  const ticket = card.ticket;
  return (
    ticket !== undefined &&
    ticket.cardWidth >= 1 &&
    ticket.cardWidth <= 2_000 &&
    ticket.stubWidth >= 1 &&
    ticket.stubWidth <= 500 &&
    [ticket.day, ticket.month, ticket.weekday, ticket.city, ticket.venue].every(
      (value) => value.length <= 512,
    ) &&
    (ticket.more == null || ticket.more.length <= 128) &&
    (ticket.time === null || ticket.time.length <= 128)
  );
};

/** The shelf's body, or null when it exceeds the presentation contract. */
export const homeViewportBody = (body: HomeViewportBody): HomeViewportBody | null => {
  const { section } = body;
  const start = section.start ?? 0;
  const total = section.total ?? section.cards.length;
  if (
    !boundedText(section.id, 128) ||
    section.cards.length > MAX_HOME_CARDS ||
    !Number.isSafeInteger(start) ||
    start < 0 ||
    !Number.isSafeInteger(total) ||
    total > 2_147_483_647 ||
    start + section.cards.length > total ||
    (section.columns !== undefined &&
      (!Number.isInteger(section.columns) || section.columns < 1 || section.columns > 4))
  )
    return null;
  const ids = new Set(section.cards.map(({ id }) => id));
  const items = section.cards.flatMap(({ menu }) => (menu ? [menu.item] : []));
  if (ids.size !== section.cards.length || new Set(items).size !== items.length) return null;
  return section.cards.every((card) => validCard(card, section)) ? body : null;
};

/**
 * A Library cover's revision: its content hash, which Wave's artwork files and URIs are named
 * by, so a cover edited by Fix Song or the tag editor is a new revision. None for a remote URL.
 */
export const artworkRevision = (uri: string | null): string | undefined =>
  uri?.match(/\/(?:thumbnail\/|medium\/)?([0-9a-f]{40})(?:_(?:thumb|medium))?(?:\.[a-z]+)?$/)?.[1];

/**
 * Each card's plan after [previous] (the plans the shelf published last): an unchanged menu keeps
 * its plan and revision; a selecting card or one without a menu has none.
 */
export const homeMenuPlans = (
  previous: ReadonlyMap<string, NativeMenuPlan>,
  cards: readonly HomeViewportCard[],
  menus: ReadonlyMap<string, HomeCardMenu>,
  language: AppLanguage,
): ReadonlyMap<string, NativeMenuPlan> => {
  const plans = new Map<string, NativeMenuPlan>();
  for (const card of cards) {
    const menu = menus.get(card.id);
    if (menu === undefined || card.selecting === true) continue;
    const plan = nativeMenuPlan(previous.get(card.id), {
      item: card.id,
      title: menu.title,
      entries: menu.entries,
      language,
    });
    if (plan.rows.length > 0) plans.set(card.id, plan);
  }
  return plans;
};

/** A native shelf event: a tap, or an accepted row of a card's native menu. */
export interface HomeViewportEvent {
  readonly requestId: number;
  readonly revision: number;
  readonly cardId: string;
  readonly action: string;
  readonly item?: string;
  readonly menuRevision?: number;
  readonly menuAction?: string;
  readonly gesture?: number;
}

/**
 * The menu row [event] chose, if the card's current plan in [plans] drew it and no newer
 * gesture than [lastGesture] has run: a stale revision, a waiting row or a repeat is refused.
 */
export const homeMenuCommand = (
  plans: ReadonlyMap<string, NativeMenuPlan>,
  lastGesture: number,
  event: HomeViewportEvent,
): { readonly action: string; readonly gesture: number } | null => {
  if (event.action !== "menu") return null;
  const command = {
    item: event.item ?? "",
    revision: event.menuRevision ?? -1,
    action: event.menuAction ?? "",
    gesture: event.gesture ?? -1,
  };
  return acceptsNativeMenuCommand(plans.get(event.cardId), lastGesture, command)
    ? { action: command.action, gesture: command.gesture }
    : null;
};

/**
 * The tickets published to the carousel around [first]: every one up to the shelf's bound, so
 * a fling never outruns them; past it, a window with a third of it behind the first in sight.
 */
export function showWindow(total: number, first: number) {
  if (total <= MAX_HOME_CARDS) return { start: 0, end: total };
  const start = Math.max(
    0,
    Math.min(first - Math.floor(MAX_HOME_CARDS / 3), total - MAX_HOME_CARDS),
  );
  return { start, end: start + MAX_HOME_CARDS };
}

/** The carousel's height at [fontScale]: two lines per label even while a shorter ticket scrolls past. */
export const showTicketRowHeight = (fontScale: number): number =>
  80 + Math.ceil(120 * Math.max(1, fontScale));
