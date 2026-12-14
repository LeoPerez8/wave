/** Bounded Android Home shelf data. Core and existing JS actions remain authoritative. */
export interface HomeViewportCard {
  readonly id: string;
  readonly presentation: "dj" | "show" | "song";
  readonly title: string;
  readonly detail: string;
  readonly artwork: string | null;
  readonly accessibilityLabel: string;
  readonly actions: readonly {
    readonly id: string;
    readonly label: string;
    readonly busy?: boolean;
  }[];
  readonly selected?: boolean;
  readonly selecting?: boolean;
  readonly width?: number;
  readonly hint?: string;
  readonly ticket?: {
    readonly day: string;
    readonly month: string;
    readonly weekday: string;
    readonly time: string | null;
    readonly city: string;
    readonly venue: string;
    readonly cardWidth: number;
    readonly stubWidth: number;
  };
}

export interface HomeViewportSection {
  readonly id: string;
  readonly title: string;
  readonly presentation: HomeViewportCard["presentation"];
  readonly cards: readonly HomeViewportCard[];
  readonly columns?: number;
  readonly start?: number;
  readonly total?: number;
  readonly height?: number;
  readonly action?: { readonly id: string; readonly label: string };
}

export interface HomeViewportSnapshot {
  readonly revision: number;
  readonly longPressDelayMs: number;
  readonly colors: {
    readonly background: string;
    readonly fill: string;
    readonly foreground: string;
    readonly secondary: string;
    readonly accent: string;
  };
  readonly sections: readonly HomeViewportSection[];
}

const MAX_SECTIONS = 32;
const MAX_CARDS = 240;
const MAX_CARD_TEXT = 2_048;
const boundedText = (value: string, max = MAX_CARD_TEXT): boolean =>
  value.length > 0 && value.length <= max;

/** Returns a native-safe snapshot or null when it exceeds the presentation contract. */
export const homeViewportSnapshot = (
  revision: number,
  sections: readonly HomeViewportSection[],
  colors: HomeViewportSnapshot["colors"],
  longPressDelayMs: number,
): HomeViewportSnapshot | null => {
  if (!Number.isSafeInteger(revision) || revision < 0 || sections.length > MAX_SECTIONS)
    return null;
  const sectionIds = new Set<string>();
  const cardIds = new Set<string>();
  let count = 0;
  if (Object.values(colors).some((color) => !boundedText(color, 64))) return null;
  for (const section of sections) {
    if (
      !boundedText(section.id, 128) ||
      (!section.title && section.presentation !== "dj") ||
      section.title.length > MAX_CARD_TEXT ||
      sectionIds.has(section.id) ||
      !Number.isSafeInteger(section.start ?? 0) ||
      (section.start ?? 0) < 0 ||
      !Number.isSafeInteger(section.total ?? section.cards.length) ||
      (section.total ?? section.cards.length) > 2_147_483_647 ||
      (section.start ?? 0) + section.cards.length > (section.total ?? section.cards.length) ||
      (section.columns !== undefined &&
        (!Number.isInteger(section.columns) || section.columns < 1 || section.columns > 4)) ||
      (section.action !== undefined &&
        (!boundedText(section.action.id, 128) || !boundedText(section.action.label)))
    )
      return null;
    sectionIds.add(section.id);
    for (const card of section.cards) {
      if (
        !boundedText(card.id, 256) ||
        !boundedText(card.title) ||
        card.title.length > 512 ||
        card.detail.length > MAX_CARD_TEXT ||
        card.accessibilityLabel.length > MAX_CARD_TEXT ||
        (card.hint !== undefined && card.hint.length > MAX_CARD_TEXT) ||
        (card.artwork !== null && card.artwork.length > 2_048) ||
        cardIds.has(card.id) ||
        card.presentation !== section.presentation ||
        (card.width !== undefined &&
          (!Number.isFinite(card.width) || card.width < 1 || card.width > 1_500))
      )
        return null;
      if (
        card.presentation === "show" &&
        (card.ticket === undefined ||
          card.ticket.cardWidth < 1 ||
          card.ticket.cardWidth > 2_000 ||
          card.ticket.stubWidth < 1 ||
          card.ticket.stubWidth > 500 ||
          [
            card.ticket.day,
            card.ticket.month,
            card.ticket.weekday,
            card.ticket.city,
            card.ticket.venue,
          ].some((value) => value.length > 512) ||
          (card.ticket.time !== null && card.ticket.time.length > 128))
      )
        return null;
      if (
        card.actions.length === 0 ||
        !card.accessibilityLabel ||
        new Set(card.actions.map(({ id }) => id)).size !== card.actions.length ||
        card.actions.some(({ id, label }) => !boundedText(id, 128) || !boundedText(label))
      )
        return null;
      cardIds.add(card.id);
      count += 1;
      if (count > MAX_CARDS) return null;
    }
  }
  return { revision, colors, sections, longPressDelayMs };
};

/** Runs only an action present in the current snapshot's per-card capability map. */
export const runHomeViewportAction = (
  actions: Readonly<Record<string, Readonly<Record<string, () => void>>>>,
  cardId: string,
  actionId: string,
): boolean => {
  if (!Object.hasOwn(actions, cardId) || !Object.hasOwn(actions[cardId]!, actionId)) return false;
  const action = actions[cardId]?.[actionId];
  if (action === undefined) return false;
  action();
  return true;
};

/** Keep a runway on either side of the first visible ticket, including after a removal. */
export function showWindow(total: number, first: number, visible: number) {
  const count = Math.max(12, visible * 5);
  const start = Math.max(0, Math.min(first - Math.floor(count / 3), total - count));
  return { start, end: Math.min(total, start + count) };
}
