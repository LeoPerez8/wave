/**
 * The type role of an artist circle's initial, from the circle's size: the largest of
 * these roles whose size is no more than 42% of the circle, as the letter was once drawn,
 * so a menu's 40dp circle takes Body, a list row's 48dp one Title 3 and a tile or page head takes Title 1. Share images
 * keep their own scale and draw the letter in proportion instead (`ArtistMonogram`).
 */
export const MONOGRAM_VARIANTS = [
  { variant: "title1", px: 28 },
  { variant: "title2", px: 22 },
  { variant: "title3", px: 20 },
  { variant: "body", px: 16 },
] as const;

export type MonogramVariant = (typeof MONOGRAM_VARIANTS)[number]["variant"];

/** The letter's share of the circle. */
export const MONOGRAM_SHARE = 0.42;

export function monogramVariant(size: number): MonogramVariant {
  const fits = MONOGRAM_VARIANTS.find(({ px }) => px <= size * MONOGRAM_SHARE);
  return fits?.variant ?? "body";
}
