/** Bounded presentation data for the internal Android Home viewport experiment. */
export interface HomeViewportCard {
  readonly id: string;
  readonly title: string;
  readonly detail: string;
  readonly artwork: string | null;
}

export interface HomeViewportSection {
  readonly id: string;
  readonly title: string;
  readonly cards: readonly HomeViewportCard[];
}

export interface HomeViewportSnapshot {
  readonly revision: number;
  readonly sections: readonly HomeViewportSection[];
}

const MAX_SECTIONS = 32;
const MAX_CARDS = 240;

/** Returns a native-safe snapshot or null when it exceeds the presentation contract. */
export const homeViewportSnapshot = (
  revision: number,
  sections: readonly HomeViewportSection[],
): HomeViewportSnapshot | null => {
  if (!Number.isSafeInteger(revision) || revision < 0 || sections.length > MAX_SECTIONS)
    return null;
  const sectionIds = new Set<string>();
  const cardIds = new Set<string>();
  let count = 0;
  for (const section of sections) {
    if (!section.id || !section.title || sectionIds.has(section.id)) return null;
    sectionIds.add(section.id);
    for (const card of section.cards) {
      if (!card.id || !card.title || cardIds.has(card.id)) return null;
      cardIds.add(card.id);
      count += 1;
      if (count > MAX_CARDS) return null;
    }
  }
  return { revision, sections };
};
