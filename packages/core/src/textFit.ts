/**
 * How text wraps, judged before layout: what has to fit a place decides its size or its words
 * without a measuring pass. Widths are Inter SemiBold's, in em, so lighter weights come out a
 * little over and text said to fit does.
 */

/** Each character's advance in Inter SemiBold, rounded up to 0.01 em. */
const ADVANCES: readonly (readonly [em: number, characters: string])[] = [
  [0.26, " \u00a0"],
  [0.27, "ijl"],
  [0.28, "I"],
  [0.32, "·.,"],
  [0.36, "t"],
  [0.39, "f"],
  [0.38, "()[]"],
  [0.4, "r"],
  [0.43, "1"],
  [0.47, "-"],
  [0.55, "s"],
  [0.57, "Lkxz"],
  [0.58, "Ja7"],
  [0.59, "Fcvy"],
  [0.6, "e"],
  [0.61, "Eo"],
  [0.62, "hnu5"],
  [0.63, "bdgpq2"],
  [0.64, "369"],
  [0.65, "P8"],
  [0.66, "BRSZ0"],
  [0.67, "T4"],
  [0.71, "K"],
  [0.72, "XY"],
  [0.73, "ADV"],
  [0.74, "CU"],
  [0.75, "GH"],
  [0.76, "N"],
  [0.77, "O"],
  [0.78, "Q"],
  [0.84, "w"],
  [0.91, "m"],
  [0.93, "M"],
  [0.96, "…"],
  [1.03, "W"],
];
/** The widest of the rest. */
const WIDEST = 1.04;
const ADVANCE = new Map(
  ADVANCES.flatMap(([em, characters]) => [...characters].map((c) => [c, em])),
);

/** About how wide [text] draws, in em: accents add nothing, nor do soft hyphens left unbroken. */
export const textEm = (text: string): number => {
  let em = 0;
  for (const character of text.normalize("NFD")) {
    if (/\p{M}|\u00ad/u.test(character)) continue;
    em += ADVANCE.get(character) ?? WIDEST;
  }
  return em;
};

/** Medium's advances over SemiBold's, a little under. */
const LIGHTER = 0.93;
/** The narrowest letters', for one of unknown width. */
const NARROWEST = 0.27;

/** A width, in em, [text] draws at least, in Inter Medium: room kept for it leaves no gap. */
export const textEmAtLeast = (text: string): number => {
  let em = 0;
  for (const character of text.normalize("NFD"))
    if (!/\p{M}|\u00ad/u.test(character)) em += ADVANCE.get(character) ?? NARROWEST;
  return em * LIGHTER;
};

/**
 * How many lines [text] takes in [width] at [fontSize], filling each line as the phone does and
 * breaking at spaces and at soft hyphens (which then draw a hyphen); Infinity when a piece that
 * can't break is wider than the line, so it would break inside a word.
 */
export const linesOf = (text: string, width: number, fontSize: number): number => {
  const room = width / fontSize;
  let lines = 1;
  let line = "";
  for (const piece of text.split(/(?<=[ \u00ad])/)) {
    const hyphen = piece.endsWith("\u00ad") ? "-" : "";
    const fits = (words: string): boolean => textEm(words.trimEnd() + hyphen) <= room;
    if (fits(line + piece)) line += piece;
    else if (fits(piece)) {
      if (line !== "") lines += 1;
      line = piece;
    } else return Number.POSITIVE_INFINITY;
  }
  return lines;
};
