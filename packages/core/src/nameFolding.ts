/**
 * Folding a name without its regular expressions: `\p{L}` and the like are slow on Hermes, and a
 * Library folds thousands of names (#2694).
 */

/** Units below this (Latin letters and their accents) are read from a table. */
const TABLE_LIMIT = 0x250;

const SPACE = 32;

/**
 * [rule] as a faster function with the same results. [rule] folds a text's letters each on its
 * own, then collapses its spaces and trims it. Below `TABLE_LIMIT` that holds for every unit, so
 * each is folded by [rule] once, when first met, and kept. A text with any other unit goes to
 * [rule] whole, as combining marks and a final sigma depend on what stands beside them.
 */
export const tableFolder = (rule: (text: string) => string): ((text: string) => string) => {
  const table: (string | undefined)[] = Array.from({ length: TABLE_LIMIT }, () => undefined);
  return (text) => {
    let folded = "";
    let spaced = false;
    for (let i = 0; i < text.length; i++) {
      const unit = text.charCodeAt(i);
      if (unit >= TABLE_LIMIT) return rule(text);
      // Between two letters, so that a unit's own spaces (`&` as ` and `) aren't trimmed.
      const piece = (table[unit] ??= rule(`x${text[i]!}x`).slice(1, -1));
      if (piece === "") continue;
      if (piece === " ") {
        spaced = true;
        continue;
      }
      const leads = piece.charCodeAt(0) === SPACE;
      const trails = piece.charCodeAt(piece.length - 1) === SPACE;
      if ((spaced || leads) && folded !== "") folded += " ";
      folded += leads || trails ? piece.trim() : piece;
      spaced = trails;
    }
    return folded;
  };
};
