/**
 * Artist credits: the artists a credit as tagged ("Ariana Grande, Doja Cat")
 * names, so a collaboration belongs to each of them.
 *
 * - "feat." / "ft." / "featuring" (bracketed or not) always separate artists.
 * - `,` `·` `;` `/` "with" " x " "&" and "and" separate them too, unless that
 *   part of the credit is an artist in the Library: a known whole credit, or
 *   the part of one before a featured credit ("AC/DC", "Simon & Garfunkel" from
 *   "Simon & Garfunkel feat. Nico"), none of whose names is credited on its own
 *   anywhere: alone, featuring someone, or in a list of artists. So a duo-like
 *   collaboration ("Ariana Grande & Social House") stays whole until then.
 * - A list ("Ariana Grande, Doja Cat") is never one artist (`canBeOneName`),
 *   but for the names known to be written with a comma ("Tyler, The Creator").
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
const SEPARATOR =
  /(\s*,\s*&\s*|\s*,(?!\s*(?:jr|sr)\b\.?\s*(?:$|[,;·/&]|(?:and|with|x)\s)|(?<=\d,)\d{3}\b)\s*|\s*[;·/&]\s*|\s*\bwith\b\s*|\s+and\s+|\s+x\s+(?!x\s))/iu;

const tidy = (name: string): string => name.replace(/\s+/g, " ").trim();

/** The parts of [credit] between featured credits, which always split. */
const segments = (credit: string): string[] =>
  credit.replace(BRACKETED_CREDIT, " $1$2").split(FEATURING);

/** A segment's names and the marks between them: `[name, mark, name, …]`. */
const pieces = (segment: string): string[] => {
  const parts = segment.split(SEPARATOR);
  // "Peter, Paul, and Mary": the "and" is the mark's. "And One" is a name.
  for (let i = 2; i < parts.length; i += 2) {
    const and = (parts[i - 1] ?? "").includes(",") ? /^and\s+/u.exec(parts[i] ?? "") : null;
    if (and === null) continue;
    parts[i - 1] += and[0];
    parts[i] = (parts[i] ?? "").slice(and[0].length);
  }
  return parts;
};

/** Artists whose name has a comma that separates nothing: any other comma makes a list. */
const NAMES_WITH_COMMAS = [
  "Beck, Bogert & Appice",
  "Black Country, New Road",
  "Blood, Sweat & Tears",
  "Crosby, Stills & Nash",
  "Crosby, Stills, Nash & Young",
  "Dave Dee, Dozy, Beaky, Mick & Tich",
  "Earth, Wind & Fire",
  "Emerson, Lake & Palmer",
  "Emerson, Lake & Powell",
  "Everything, Everything",
  "Lambert, Hendricks & Ross",
  "Medeski, Martin & Wood",
  "Now, Now",
  "Peter, Björn & John",
  "Peter, Paul & Mary",
  "Tyler, The Creator",
] as const;

/** A name as [NAMES_WITH_COMMAS] is compared: "X, Y, and Z" is "X, Y & Z". */
const commaNameKey = (name: string): string =>
  identityKey(name)
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/,? (?:and|&) /gu, " & ");
const COMMA_NAMES: ReadonlySet<string> = new Set(NAMES_WITH_COMMAS.map(commaNameKey));

/** Marks only a list of artists uses. */
const LIST_MARK = /[,·;]/u;
/** A name that says it's one act by itself: "MC …", "DJ …". */
const STAGE_TITLE = /^(?:mc|dj)\s/iu;

const namesIn = (run: readonly string[]): string[] => run.filter((_, i) => i % 2 === 0).map(tidy);

/** Whether [run] (`pieces`: names and the marks between them) is a name written with a comma. */
const isCommaName = (run: readonly string[]): boolean =>
  run.length > 1 && COMMA_NAMES.has(commaNameKey(tidy(run.join(""))));

/**
 * Whether [run] can be one artist's name when the Library has it as a whole credit. A list can't:
 * one with a comma, `·` or `;`, or naming someone twice or two MCs or DJs.
 */
const canBeOneName = (run: readonly string[]): boolean => {
  if (run.some((mark, i) => i % 2 === 1 && LIST_MARK.test(mark))) return false;
  const names = namesIn(run);
  return (
    new Set(names.map(identityKey)).size === names.length &&
    names.filter((name) => STAGE_TITLE.test(name)).length < 2
  );
};

/** [parts] (`pieces`) as the names they give, a run that [isOne] accepts, the longest first, whole. */
const namesOfRuns = (
  parts: readonly string[],
  isOne: (run: readonly string[], names: readonly string[]) => boolean,
): { readonly name: string; readonly before?: string; readonly after?: string }[] => {
  const names = namesIn(parts);
  const result: { name: string; before?: string; after?: string }[] = [];
  let first = 0;
  while (first < names.length) {
    let last = names.length - 1;
    while (
      last > first &&
      !isOne(parts.slice(2 * first, 2 * last + 1), names.slice(first, last + 1))
    )
      last--;
    const [before, after] = [parts[2 * first - 1], parts[2 * last + 1]];
    result.push({
      name:
        last === first ? (names[first] ?? "") : tidy(parts.slice(2 * first, 2 * last + 1).join("")),
      ...(before === undefined ? {} : { before }),
      ...(after === undefined ? {} : { after }),
    });
    first = last + 1;
  }
  return result;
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
      for (const { name, before, after } of namesOfRuns(run, isCommaName)) {
        // "Simon & Garfunkel, Nico" lists the pair, not Simon.
        const apart = [before, after].every((mark) => mark === undefined || LIST_MARK.test(mark));
        if (name !== "" && apart) standing.add(identityKey(name));
      }
    }
    yield;
  }

  /** The names of [segment], where a run of them the Library knows as one artist stays whole. */
  const namesOf = (segment: string): string[] => {
    const parts = pieces(segment);
    if (parts.length === 1) return [tidy(segment)];
    return namesOfRuns(
      parts,
      (run, names) =>
        isCommaName(run) ||
        // Knowing no credit, no other run of names is one artist.
        (known.size > 0 &&
          known.has(identityKey(tidy(run.join("")))) &&
          canBeOneName(run) &&
          !names.some((name) => standing.has(identityKey(name)))),
    ).map(({ name }) => name);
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
