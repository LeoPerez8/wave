import {
  actionBarLabel,
  actionBarShortLabel,
  splitActionBar,
  type ItemAction,
} from "./itemActions.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";
import { linesOf } from "./textFit.ts";

/** A bar caption's size at font scale 1 (the Caption role). */
const CAPTION_SIZE = 12;
/** The most captions on one line grow with the font. */
const CAPTION_MAX_SCALE = 1.3;
/** The most they grow when one takes two lines: under its icon, those fill the bar's height. */
const TWO_LINES_MAX_SCALE = 1.2;
/** A step of the caption's size, looking for the largest that fits. */
const SCALE_STEP = 0.05;
/** Room on each side of a caption in its button. */
export const CAPTION_INSET = 2;

/** The selection bar as it fits the screen: its buttons, what More holds, and the captions' size. */
export interface ActionBarFit<T> {
  readonly bar: readonly { readonly entry: T; readonly caption: string }[];
  readonly more: readonly T[];
  /** What the captions scale by: `fontScale`, or as much of it as fits. */
  readonly captionScale: number;
}

/**
 * Fits [entries] into a bar [width] wide with [slots] buttons (`splitActionBar`), so no caption
 * breaks inside a word but at a syllable's hyphen, or takes over two lines. Judged from the
 * words' widths, before layout. [fontScale] is how many times its size the phone draws a caption
 * at (`drawnTextScale`). When the full captions don't fit at it, in this order:
 * every caption shortens ("A seguir"), then the actions that aren't primary move to More from
 * the last one, then the text gives up what it grew with the font, never going under its size at
 * font scale 1.
 */
export const fitActionBar = <T extends { readonly action: ItemAction }>(
  entries: readonly T[],
  {
    slots,
    width,
    fontScale,
    language,
  }: {
    readonly slots: number;
    readonly width: number;
    readonly fontScale: number;
    readonly language: AppLanguage;
  },
): ActionBarFit<T> => {
  const moreCaption = catalogueOf(language).library.more;
  const wanted = Math.min(fontScale, CAPTION_MAX_SCALE);
  const fit = (split: { bar: readonly T[]; more: readonly T[] }, short: boolean, most: number) => {
    const bar = split.bar.map((entry) => ({
      entry,
      caption: (short ? actionBarShortLabel : actionBarLabel)(entry.action, language),
    }));
    const captions = bar.map(({ caption }) => caption);
    if (split.more.length > 0) captions.push(moreCaption);
    const room = width / captions.length - CAPTION_INSET * 2;
    const within = (lines: number, scale: number) =>
      captions.every((caption) => linesOf(caption, room, CAPTION_SIZE * scale) <= lines);
    const captionScale = within(1, most) ? most : Math.min(most, TWO_LINES_MAX_SCALE);
    return { fits: within(2, captionScale), plan: { bar, more: split.more, captionScale } };
  };

  let split = splitActionBar(entries, slots);
  for (let room = slots; room > 0; room--) {
    split = splitActionBar(entries, room);
    for (const short of [false, true]) {
      const { fits, plan } = fit(split, short, wanted);
      if (fits) return plan;
    }
  }
  for (let step = 1; wanted - step * SCALE_STEP > 1; step++) {
    const scale = wanted - step * SCALE_STEP;
    for (const short of [false, true]) {
      const { fits, plan } = fit(split, short, scale);
      if (fits) return plan;
    }
  }
  const smallest = Math.min(wanted, 1);
  const full = fit(split, false, smallest);
  return full.fits ? full.plan : fit(split, true, smallest).plan;
};
