/**
 * Artist credits: the artists a credit as tagged ("Ariana Grande, Doja Cat")
 * names, so a collaboration belongs to each of them.
 *
 * - "feat." / "ft." / "featuring" (bracketed or not) always separate artists.
 * - `,` `·` `;` `/` "with" " x " "&" and "and" separate them too, unless that
 *   part of the credit is an artist in the Library: a known whole credit, or
 *   the part of one before a featured credit ("Earth, Wind & Fire", "AC/DC",
 *   "Tyler, The Creator" from "Tyler, The Creator feat. Kali Uchis"), written as
 *   one artist's name can be (`canBeOneName`: "Ariana Grande, Doja Cat" can't),
 *   none of whose names is credited on its own anywhere. So a duo-like
 *   collaboration ("Ariana Grande & Social House") stays whole until one of its
 *   artists is credited alone, featuring someone, or in a list of artists.
 */
import { finishSteps } from "./buildSteps.ts";
import { interned } from "./interned.ts";
import { UNKNOWN_ARTIST, identityKey } from "./library.ts";

/** A bracketed credit, "(feat. X)" or "[with X]": the brackets go, the credit stays. */
const BRACKETED_CREDIT = /[([]\s*\b((?:feat|ft)\b\.?|featuring\b|with\b)([^)\]]*)[)\]]/giu;

/** Words that always introduce another artist: "feat." / "ft." (dot optional), "featuring". */
const FEATURING = /\s*\b(?:(?:feat|ft)\b\.?|featuring\b)\s*/giu;

/**
 * Marks that separate artists unless the Library knows the whole name, kept
 * by `split` ("Lil Nas X x Billy Ray Cyrus" splits on the last x).
 */
const SEPARATOR = /(\s*[,;·/&]\s*|\s*\bwith\b\s*|\s+and\s+|\s+x\s+(?!x\s))/iu;

const tidy = (name: string): string => name.replace(/\s+/g, " ").trim();

/** The parts of [credit] between featured credits, which always split. */
const segments = (credit: string): string[] =>
  credit.replace(BRACKETED_CREDIT, " $1$2").split(FEATURING);

/** A segment's names and the marks between them: `[name, mark, name, …]`. */
const pieces = (segment: string): string[] => segment.split(SEPARATOR);

/** Marks only a list of artists uses. */
const LIST_MARK = /[·;]/u;
/** A name's second part after a comma: "Tyler, The Creator", "Sammy Davis, Jr.". */
const EPITHET = /^(?:the\s|(?:jr|sr)\b)/iu;
/** A name that says it's one act by itself: "MC …", "DJ …". */
const STAGE_TITLE = /^(?:mc|dj)\s/iu;
const oneWord = (name: string): boolean => !/\s/u.test(name.replace(/^the\s+/iu, ""));

/**
 * Whether [parts] (`pieces`: names and the marks between them) can be one
 * artist's name. A list of artists can't: one that names someone twice or two
 * MCs or DJs, or is separated by `·`, `;` or commas. A comma belongs to a name
 * only before an epithet ("Tyler, The Creator"), between digits ("10,000
 * Maniacs"), or in a run of single words ending in "&" ("Earth, Wind & Fire").
 */
const canBeOneName = (parts: readonly string[]): boolean => {
  const names = parts.filter((_, i) => i % 2 === 0).map(tidy);
  const marks = parts.filter((_, i) => i % 2 === 1);
  if (new Set(names.map(identityKey)).size < names.length) return false;
  if (names.filter((name) => STAGE_TITLE.test(name)).length > 1) return false;
  if (marks.some((mark) => LIST_MARK.test(mark))) return false;
  const commas = marks.filter(
    (mark, i) =>
      mark.includes(",") &&
      !(mark === "," && /\d$/u.test(names[i] ?? "") && /^\d/u.test(names[i + 1] ?? "")),
  ).length;
  if (commas === 0) return true;
  if (names.length === 2) return EPITHET.test(names[1] ?? "");
  return /&|and/iu.test(marks.at(-1) ?? "") && names.every(oneWord);
};

/**
 * Splits credits with the Library's whole credits ([knownCredits]) in mind;
 * build one per Library and reuse it. Given several credits (a tag's values),
 * it names the artists of each, in order: separate credits never make one artist.
 */
export const creditSplitter = (
  knownCredits: Iterable<string>,
): ((credit: string | readonly string[]) => string[]) =>
  finishSteps(creditSplitterSteps(knownCredits));

/** `creditSplitter` built a step per known credit, for work that runs in slices. */
export function* creditSplitterSteps(
  knownCredits: Iterable<string>,
): Generator<void, (credit: string | readonly string[]) => string[]> {
  const known = new Set<string>();
  // Names credited on their own somewhere: a part between featured credits with no other mark,
  // or each name of a list of artists.
  const standing = new Set<string>();
  for (const credit of knownCredits) {
    known.add(identityKey(credit));
    const parts = segments(credit);
    // The part before a featured credit is the main artist's credit as written.
    if (parts.length > 1) known.add(identityKey(tidy(parts[0] ?? "")));
    for (const segment of parts) {
      const run = pieces(segment);
      if (run.length > 1 && canBeOneName(run)) continue;
      for (let i = 0; i < run.length; i += 2) {
        const name = tidy(run[i] ?? "");
        // "Simon & Garfunkel, Nico" lists the pair, not Simon.
        const apart = [run[i - 1], run[i + 1]].every(
          (mark) => mark === undefined || /[,;·]/u.test(mark),
        );
        if (name !== "" && apart) standing.add(identityKey(name));
      }
    }
    yield;
  }

  /** The names of [segment], where a run of them the Library knows as one artist stays whole. */
  const namesOf = (segment: string): string[] => {
    const parts = pieces(segment);
    const names = parts.filter((_, i) => i % 2 === 0).map(tidy);
    // Knowing no credit, no run of names is one artist: skip looking for one.
    if (known.size === 0) return names;
    const result: string[] = [];
    let first = 0;
    while (first < names.length) {
      let last = names.length - 1;
      for (; last > first; last--) {
        const run = parts.slice(2 * first, 2 * last + 1);
        const whole = tidy(run.join(""));
        const isAnArtist =
          known.has(identityKey(whole)) &&
          canBeOneName(run) &&
          !names.slice(first, last + 1).some((name) => standing.has(identityKey(name)));
        if (isAnArtist) {
          result.push(whole);
          break;
        }
      }
      if (last === first) result.push(names[first] ?? "");
      first = last + 1;
    }
    return result;
  };

  return (credit) => {
    const names = new Map<string, string>();
    const credits: readonly string[] = typeof credit === "string" ? [credit] : credit;
    for (const segment of credits.flatMap(segments)) {
      for (const name of namesOf(segment)) {
        const key = identityKey(name);
        if (name !== "" && !names.has(key)) names.set(key, name);
      }
    }
    return names.size === 0 ? [UNKNOWN_ARTIST] : [...names.values()];
  };
}

/** No known credits: the splitter `splitCredit` shares when it's given none. */
const NO_CREDITS: readonly string[] = [];
const PLAIN_SPLITTER = creditSplitter(NO_CREDITS);

/** The artists [credit] names, the primary artist first (see `creditSplitter`). */
export const splitCredit = (
  credit: string,
  knownCredits: Iterable<string> = NO_CREDITS,
): string[] =>
  (knownCredits === NO_CREDITS ? PLAIN_SPLITTER : creditSplitter(knownCredits))(credit);

/**
 * `splitCredit` for one pass over many songs: each distinct credit (as
 * written, not as artists are told apart) is split once, with the Library's
 * whole credits ([knownCredits]) in mind when given.
 */
export const internedCreditSplit = (
  knownCredits: Iterable<string> = NO_CREDITS,
): ((credit: string) => readonly string[]) => {
  const split = knownCredits === NO_CREDITS ? PLAIN_SPLITTER : creditSplitter(knownCredits);
  return interned((credit) => split(credit));
};

/** An artist leaving the Library: nothing is credited to them any more. */
export interface PrunedArtist {
  readonly id: number;
  readonly name: string;
}

/**
 * Who deleted songs' plays count for once [pruned] artists leave the Library.
 * A pruned artist that was a whole credit from before credits were split
 * ("Ariana Grande, Doja Cat", as [split] splits it now) hands its place in each
 * deleted song ([deletedSongs]: the artist ids each credited, in credit order)
 * to every artist it names that stays in the Library ([staying], ids by
 * identity key), in credit order, a name credited twice once. The rest keep
 * their artists. Only the deleted songs whose artists change are returned.
 */
export const respreadDeletedSongs = ({
  pruned,
  staying,
  deletedSongs,
  split,
}: {
  readonly pruned: readonly PrunedArtist[];
  readonly staying: ReadonlyMap<string, number>;
  readonly deletedSongs: ReadonlyMap<number, readonly number[]>;
  readonly split: (credit: string) => readonly string[];
}): Map<number, number[]> => {
  const heirs = new Map<number, number[]>();
  for (const artist of pruned) {
    const keys = split(artist.name).map(identityKey);
    if (keys.length === 1 && keys[0] === identityKey(artist.name)) continue;
    const ids = keys.flatMap((key) => staying.get(key) ?? []);
    if (ids.length > 0) heirs.set(artist.id, ids);
  }
  const changed = new Map<number, number[]>();
  for (const [song, artists] of deletedSongs) {
    if (!artists.some((artist) => heirs.has(artist))) continue;
    changed.set(song, [...new Set(artists.flatMap((artist) => heirs.get(artist) ?? [artist]))]);
  }
  return changed;
};
