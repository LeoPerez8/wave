import { keptVersionNote } from "./songVersion.ts";

/** Search's lead song's title: its name on the large line, its notes on a smaller one (#2675). */
export interface LeadTitle {
  readonly name: string;
  /** The notes ending the title, without their brackets ("feat. SZA · Live"); null for none. */
  readonly note: string | null;
}

const LAST_BRACKET = /\s*(?:\(([^()]*)\)|\[([^[\]]*)\])\s*$/;
const FEATURE = /^(?:feat|ft|featuring|with|part|com)\b/i;

/** A version is what tells two results apart, so it leads the line; then the guests, then the rest. */
const rank = (note: string): number =>
  keptVersionNote(`- (${note})`) !== null ? 0 : FEATURE.test(note) ? 1 : 2;

/**
 * [title] split into its name and the notes that end it: every closing bracket, and a dashed note
 * that names a version ("Oceano - Ao Vivo"). A title that is all notes stays whole.
 */
export const leadTitle = (title: string): LeadTitle => {
  let name = title.trim();
  const notes: string[] = [];
  for (let found = LAST_BRACKET.exec(name); found !== null; found = LAST_BRACKET.exec(name)) {
    const rest = name.slice(0, found.index);
    if (rest === "") break;
    const note = (found[1] ?? found[2] ?? "").trim();
    if (note !== "") notes.unshift(note);
    name = rest;
  }
  const dashed = /^(.*\S)\s+[-–—|]\s+(\S.*)$/.exec(name);
  if (dashed !== null && rank(dashed[2]!) === 0) {
    name = dashed[1]!;
    notes.unshift(dashed[2]!);
  }
  if (notes.length === 0) return { name, note: null };
  return { name, note: notes.sort((a, b) => rank(a) - rank(b)).join(" · ") };
};

/**
 * About how wide [text] draws in Inter Medium, in em: a little over for nearly every title (5% of
 * the owner's Library came out under), so text said to fit does.
 */
const widthInEm = (text: string): number => {
  let width = 0;
  for (const letter of text.normalize("NFD")) {
    if (/\p{M}/u.test(letter)) continue;
    if (/[ .,'’!:;|ijlI()[\]/]/.test(letter)) width += 0.3;
    else if (/[ftr-]/.test(letter)) width += 0.38;
    else if (/[mwMW@]/.test(letter)) width += 0.9;
    else if (/[A-Z&]/.test(letter)) width += 0.74;
    else width += letter < "\u2000" ? 0.61 : 1;
  }
  return width;
};

/** Whether [name] fits on one line [width] wide at [fontSize], judged before layout. */
export const leadNameFits = (name: string, width: number, fontSize: number): boolean =>
  widthInEm(name) * fontSize <= width;
