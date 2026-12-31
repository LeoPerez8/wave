import { catalogueOf, type AppLanguage } from "./localisation.ts";
import type { MenuCard } from "./menuLayout.ts";
import { linesOf, textEm } from "./textFit.ts";

/** Sizes at font scale 1: a menu card's caption (Footnote), a list action's label (Body), a tab's name (Caption). */
const CARD_SIZE = 13;
const ACTION_SIZE = 16;
const TAB_SIZE = 12;

/** Inter Regular, a card's weight, draws at most this much of `textEm`'s SemiBold width. */
const REGULAR_WIDTH = 0.97;
/*
 * Below, `fontScale` is how many times its size the phone draws that text at (`drawnTextScale`):
 * at large text, less than the phone's own font scale.
 */

/** The most a menu's cards shrink, to keep their words whole. */
const CARD_LEAST = 0.85;
/** Steps of the cards' size, looking for the largest that fits. */
const CARD_STEP = 0.05;

/** A menu's cards as they fit: a caption each, and the scale they share. */
export interface MenuCardsFit {
  readonly captions: readonly string[];
  readonly captionScale: number;
}

/**
 * Fits the captions of a menu's [cards], each with [room] for its text, on up to two lines, judged
 * from the words' widths before layout. Words stay whole while up to 15% less than the font's size
 * allows it; else they break at a syllable's hyphen (the captions then hold soft hyphens), at the
 * largest size that fits.
 */
export const fitMenuCards = (
  cards: readonly MenuCard[],
  {
    room,
    fontScale,
    language,
  }: { readonly room: number; readonly fontScale: number; readonly language: AppLanguage },
): MenuCardsFit => {
  const { cardLabels } = catalogueOf(language).itemActions;
  const hyphenated = cards.map((card) => cardLabels[card]);
  const whole = hyphenated.map((caption) => caption.replaceAll("\u00ad", ""));
  const largest = (captions: readonly string[], least: number): MenuCardsFit | null => {
    for (let step = 0; ; step++) {
      const captionScale = Math.max(least, fontScale - step * CARD_STEP);
      const size = CARD_SIZE * REGULAR_WIDTH * captionScale;
      if (captions.every((caption) => linesOf(caption, room, size) <= 2))
        return { captions, captionScale };
      if (captionScale === least) return null;
    }
  };
  const least = Math.min(fontScale, CARD_LEAST);
  return (
    largest(whole, fontScale * CARD_LEAST) ??
    largest(hyphenated, least) ?? { captions: hyphenated, captionScale: least }
  );
};

/** As much of [fontScale] as text [em] wide has [room] for on one line, never under its size at font scale 1. */
const oneLineScale = (em: number, size: number, room: number, fontScale: number): number =>
  Math.min(fontScale, Math.max(1, room / (em * size)));

/** What Play's and Shuffle's [labels] scale by, side by side with [room] for the text of both. */
export const playShuffleScale = (
  labels: readonly string[],
  { room, fontScale }: { readonly room: number; readonly fontScale: number },
): number =>
  oneLineScale(
    labels.reduce((em, label) => em + textEm(label), 0),
    ACTION_SIZE,
    room,
    fontScale,
  );

/** What the tab bar's [names] or a week's days scale by, each with [room] of its own: the longest decides for all. */
export const tabNameScale = (
  names: readonly string[],
  { room, fontScale }: { readonly room: number; readonly fontScale: number },
): number => oneLineScale(Math.max(...names.map(textEm)), TAB_SIZE, room, fontScale);
