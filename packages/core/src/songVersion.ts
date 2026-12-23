/**
 * Original tracks and their versions (#1812, #1813): a song result is the artist's original
 * recording, or a cover or remix of it, which Search calls **Covers & remixes**: another artist
 * singing it, karaoke, instrumental, a lyric video, slowed / sped up / reverb, nightcore, 8D, a
 * remix or a live recording. Only the title and the artists tell them apart.
 */

import { titleName } from "./lyricsAndGenre.ts";
import { normalizeSearchText } from "./search.ts";
import { textEm, textEmAtLeast } from "./textFit.ts";

/** What makes a song a cover or remix rather than the original track. */
export type SongVersion =
  | "cover"
  | "karaoke"
  | "instrumental"
  | "lyricVideo"
  | "slowed"
  | "spedUp"
  | "reverb"
  | "nightcore"
  | "8d"
  | "remix"
  | "live";

/**
 * The words that mark each version, as Search normalizes text. [anywhere] phrases mark it wherever
 * the title has them; [trailing] words in a title's note ("(Live)", "- Lyrics") or ending its main
 * title after other words ("Skyfall slowed"), since a title may be the word alone or start with it
 * ("Karaoke", "Remix to Ignition"); [notes] words only in a note, since titles use them too
 * ("Live and Let Die", "Cover Me Up"). [artist] says whether an artist's name marks it ("Sing King
 * Karaoke", "Nightcore Kitty"); names use the other words too ("Lyrics Born", "The Cover Girls").
 */
interface VersionWords {
  readonly version: SongVersion;
  readonly anywhere: readonly string[];
  readonly trailing: readonly string[];
  readonly notes: readonly string[];
  readonly artist: boolean;
}

const VERSIONS: readonly VersionWords[] = [
  {
    version: "cover",
    anywhere: ["in the style of", "originally performed", "made famous"],
    trailing: [],
    notes: ["cover", "covers", "covered", "tribute"],
    artist: false,
  },
  { version: "karaoke", anywhere: [], trailing: ["karaoke"], notes: [], artist: true },
  {
    version: "instrumental",
    anywhere: [],
    trailing: ["instrumental", "backing track"],
    notes: [],
    artist: false,
  },
  {
    version: "lyricVideo",
    anywhere: [],
    trailing: [],
    notes: ["lyric", "lyrics", "letra", "legendado", "legendada", "traducao"],
    artist: false,
  },
  { version: "slowed", anywhere: [], trailing: ["slowed"], notes: [], artist: false },
  { version: "spedUp", anywhere: [], trailing: ["sped up", "speed up"], notes: [], artist: false },
  { version: "reverb", anywhere: [], trailing: ["reverb"], notes: [], artist: false },
  { version: "nightcore", anywhere: [], trailing: ["nightcore"], notes: [], artist: true },
  { version: "8d", anywhere: [], trailing: ["8d"], notes: [], artist: false },
  {
    version: "remix",
    anywhere: [],
    trailing: ["remix", "rmx", "mashup", "bootleg"],
    notes: [],
    artist: false,
  },
  {
    version: "live",
    anywhere: [],
    trailing: [],
    notes: ["live", "ao vivo", "en vivo"],
    artist: false,
  },
];

/** Words a query may add to a title that ask for nothing ("skyfall official video"). */
const FILLER = new Set(["official", "video", "audio", "version", "versao", "song", "music"]);

/** Words that join version words at the end of a title ("Skyfall Slowed and Reverb"). */
const JOINERS = new Set(["and", "e", "y", "x", ...FILLER]);

/** Whether normalized [text] has [phrase] as whole words. */
const hasPhrase = (text: string, phrase: string): boolean => ` ${text} `.includes(` ${phrase} `);

/** A title's notes: what's in its brackets and after a dash or bar ("Song - Live at X"). */
const notesOf = (title: string): string => {
  const bracketed = [...title.matchAll(/\(([^)]*)\)|\[([^\]]*)\]/g)].map(
    (match) => match[1] ?? match[2] ?? "",
  );
  const afterDash = title
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .split(/\s[-–—|]\s/)
    .slice(1);
  return normalizeSearchText([...bracketed, ...afterDash].join(" "));
};

/** A title's main title: without its brackets and what follows a dash or bar, normalized. */
const mainTitleOf = (title: string): string =>
  normalizeSearchText(title.replace(/\([^)]*\)|\[[^\]]*\]/g, " ").split(/\s[-–—|]\s/)[0] ?? "");

/** A song as telling an original from its versions reads it: its title and its artists. */
export interface VersionedSong {
  readonly title: string;
  readonly artists: readonly string[];
}

type Phrases = readonly { readonly words: readonly string[]; readonly version: SongVersion }[];

const phrasesOf = (pick: (words: VersionWords) => readonly string[]): Phrases =>
  VERSIONS.flatMap((each) =>
    pick(each).map((phrase) => ({ words: phrase.split(" "), version: each.version })),
  ).sort((a, b) => b.words.length - a.words.length);

/** Every word phrase that asks for a version in a query, longest first, with its version. */
const QUERY_PHRASES = phrasesOf(({ anywhere, trailing, notes }) => [
  ...anywhere,
  ...trailing,
  ...notes,
]);

/** The phrases that mark a version at the end of a main title ("Skyfall slowed"). */
const TRAILING_PHRASES = phrasesOf(({ trailing }) => trailing);

/**
 * Normalized main title [title] without the version words that end it after other words, and the
 * versions they mark ("skyfall slowed reverb" is "skyfall", slowed and reverb). A title that is
 * only version words keeps them and marks nothing ("karaoke").
 */
const withoutTrailingVersions = (
  title: string,
): { readonly name: string; readonly versions: ReadonlySet<SongVersion> } => {
  const words = title.split(" ").filter(Boolean);
  const versions = new Set<SongVersion>();
  let end = words.length;
  while (end > 0) {
    const phrase = TRAILING_PHRASES.find(
      ({ words: phraseWords }) =>
        phraseWords.length <= end &&
        phraseWords.every((word, at) => words[end - phraseWords.length + at] === word),
    );
    if (phrase !== undefined) {
      versions.add(phrase.version);
      end -= phrase.words.length;
    } else if (versions.size > 0 && JOINERS.has(words[end - 1]!)) end--;
    else break;
  }
  if (end === 0) return { name: words.join(" "), versions: new Set() };
  return { name: words.slice(0, end).join(" "), versions };
};

/**
 * The versions [song]'s title notes and artists mark it as, in a fixed order; empty for an
 * original track ("Skyfall (Official Lyric Video)" is a lyric video, "Skyfall" by "Sing King
 * Karaoke" karaoke, "Skyfall - Remastered" the original). Version words that are the title itself
 * or start it ("Karaoke", "Remix to Ignition"), or part of an artist's name other than karaoke and
 * nightcore ("Lyrics Born", "The Cover Girls"), mark nothing.
 */
export const songVersionsOf = (song: VersionedSong): SongVersion[] => {
  const title = normalizeSearchText(song.title);
  const notes = notesOf(song.title);
  const ending = withoutTrailingVersions(mainTitleOf(song.title)).versions;
  const artists = song.artists.map(normalizeSearchText);
  return VERSIONS.filter(
    ({ version, anywhere, trailing, notes: noteWords, artist }) =>
      anywhere.some((phrase) => hasPhrase(title, phrase)) ||
      [...trailing, ...noteWords].some((phrase) => hasPhrase(notes, phrase)) ||
      ending.has(version) ||
      (artist &&
        artists.some((name) =>
          [...anywhere, ...trailing].some((phrase) => hasPhrase(name, phrase)),
        )),
  ).map(({ version }) => version);
};

/** Whether [song] is an original track: its title and artists mark no version. */
export const isOriginalTrack = (song: VersionedSong): boolean => songVersionsOf(song).length === 0;

/**
 * [words] without the version phrases and filler words in them, and the versions those phrases
 * ask for ("adele slowed reverb" is "adele", asking slowed and reverb).
 */
export const withoutVersionWords = (
  words: readonly string[],
): { readonly rest: string[]; readonly versions: ReadonlySet<SongVersion> } => {
  const rest: string[] = [];
  const versions = new Set<SongVersion>();
  for (let at = 0; at < words.length;) {
    const phrase = QUERY_PHRASES.find((each) =>
      each.words.every((word, offset) => words[at + offset] === word),
    );
    if (phrase !== undefined) {
      versions.add(phrase.version);
      at += phrase.words.length;
    } else {
      const word = words[at]!;
      if (!FILLER.has(word)) rest.push(word);
      at++;
    }
  }
  return { rest, versions };
};

const LEADING_ARTICLE = /^(?:the|a|an) (?=\S)/;

/**
 * [words] without the longest run of them that is [song]'s own title, without its notes and the
 * version words ending it (maybe without a leading article or its spaces); all of [words] when
 * none is.
 */
const withoutOwnTitle = (words: readonly string[], song: VersionedSong): readonly string[] => {
  const name = withoutTrailingVersions(normalizeSearchText(titleName(song.title))).name;
  if (name === "") return words;
  const spellings = new Set([name, name.replace(LEADING_ARTICLE, ""), name.replaceAll(" ", "")]);
  let best: { start: number; end: number } | null = null;
  for (let start = 0; start < words.length; start++) {
    for (let end = start + 1; end <= words.length; end++) {
      if (!spellings.has(words.slice(start, end).join(" "))) continue;
      if (best === null || end - start > best.end - best.start) best = { start, end };
    }
  }
  return best === null ? words : [...words.slice(0, best.start), ...words.slice(best.end)];
};

/**
 * The versions [query] asks [song] to be ("skyfall slowed" asks slowed): the version words of the
 * query once the song's own title is taken out of it as a whole ("live and let die" asks nothing of
 * "Live and Let Die"; "live forever live" asks live of "Live Forever").
 */
export const askedVersions = (query: string, song: VersionedSong): ReadonlySet<SongVersion> => {
  const words = normalizeSearchText(query).split(" ").filter(Boolean);
  return withoutVersionWords(withoutOwnTitle(words, song)).versions;
};
/**
 * Whether [song] is what [query] asks for: the original track when the query asks for no version,
 * else a song marked with every version it asks for ("skyfall slowed" wants a slowed one).
 */
export const isAskedVersion = (query: string, song: VersionedSong): boolean => {
  const asked = askedVersions(query, song);
  const marked = songVersionsOf(song);
  return asked.size === 0 ? marked.length === 0 : [...asked].every((v) => marked.includes(v));
};

/** A title split so its version note stays in sight (`versionTitleFit` says which is cut first). */
export interface KeptVersionNote {
  /** The title before the note, ending in no space. */
  readonly head: string;
  /** The rest of the title from the note's opening, with the space before it (" (Live)"). */
  readonly keptNote: string;
}

/**
 * The phrases a row keeps in sight (#2392): every version's words but a lyric video's, and an
 * acoustic one, which isn't a cover or remix to Search but is a version to a listener.
 */
const KEPT_PHRASES: readonly (readonly string[])[] = [
  ...VERSIONS.filter(({ version }) => version !== "lyricVideo").flatMap(
    ({ anywhere, trailing, notes }) => [...anywhere, ...trailing, ...notes],
  ),
  "acoustic",
  "acustico",
  "acustica",
].map((phrase) => phrase.split(" "));

/** Where a note opens: a bracket, or a dash or bar between spaces (" - ", " – ", " | "). */
const NOTE_OPENING = /[([]|\s[-–—|]\s/g;
const WORD = /[\p{L}\p{N}\p{M}]+/gu;
const YEAR = /^(?:19|20)\d\d$/;

/** [index] moved back over the spaces before it in [title]. */
const backOverSpaces = (title: string, index: number): number => {
  let at = index;
  while (at > 0 && /\s/.test(title[at - 1]!)) at--;
  return at;
};

/**
 * Where [title]'s note segment from [start] to [end] would keep its version from: the segment's
 * opening when its version leads it, maybe after filler words ("(Versão Acústica)"); else the
 * version's first word, with a year naming it ("2023 Remix"); null when it names no version.
 */
const keptStartOf = (title: string, start: number, end: number): number | null => {
  const words = [...title.slice(start, end).matchAll(WORD)].map((match) => ({
    word: normalizeSearchText(match[0]),
    at: start + match.index,
  }));
  const found = words.findIndex((_, index) =>
    KEPT_PHRASES.some((phrase) =>
      phrase.every((word, offset) => words[index + offset]?.word === word),
    ),
  );
  if (found === -1) return null;
  let first = found;
  while (first > 0 && FILLER.has(words[first - 1]!.word)) first--;
  if (first === 0) return start;
  if (YEAR.test(words[first - 1]!.word)) first--;
  return words[first]!.at;
};

/**
 * [title] split where a song row keeps its version in sight (#2392): its last bracketed or
 * dashed note naming a version Core recognises (live, acoustic, remix, cover, slowed…) and
 * whatever follows it draw apart from the rest, which ellipsises ("Oceano (Ao Vivo no Rio… – Acústico)").
 * Null when no note names one: remaster, deluxe and years aren't versions, nor words in the main
 * title ("Live and Let Die"), and a title that is all note has no head to truncate.
 */
export const keptVersionNote = (title: string): KeptVersionNote | null => {
  if (!/[([\u2013\u2014|-]/.test(title)) return null;
  const openings = [...title.matchAll(NOTE_OPENING)].map((match) => match.index);
  for (let at = openings.length - 1; at >= 0; at--) {
    const opening = openings[at]!;
    const close = title[opening] === "(" ? ")" : title[opening] === "[" ? "]" : null;
    const end = close === null ? title.length : title.indexOf(close, opening);
    if (end < 0) continue;
    const kept = keptStartOf(title, opening, Math.min(end, openings[at + 1] ?? title.length));
    if (kept === null) continue;
    const cut = backOverSpaces(title, kept);
    if (title.slice(0, cut).trim() === "") return null;
    return { head: title.slice(0, cut), keptNote: title.slice(cut) };
  }
  return null;
};

/** The room a row keeps for a title's name, in em: about three letters and an ellipsis. */
const NAME_FLOOR = 2.8;
/** The widest note that is short, in em: " (Acústico)" is, " (Live In Berlin)" isn't. */
const SHORT_NOTE = 6.5;

/** A note's opening and its first letters: less than that says nothing. */
const NOTE_OPENS = /^[^\p{L}\p{N}]*[\p{L}\p{N}\p{M}]{1,4}/u;

/** How a title too long for its line shares it between its name and its version note. */
export interface VersionTitleFit {
  /** The least the name gets, in em, never more than it draws in. */
  readonly nameFloor: number;
  /** The least room, in em, in which the note still says something: " (Live…", or all of it. */
  readonly noteFloor: number;
  /** A long note is cut before the name; a short one stays whole until the name is at its floor. */
  readonly noteYields: boolean;
}

/** Decides, before layout, what gives way in a title split by `keptVersionNote` (#2741). */
export const versionTitleFit = ({ head, keptNote }: KeptVersionNote): VersionTitleFit => ({
  nameFloor: Math.min(NAME_FLOOR, textEmAtLeast(head)),
  noteFloor: Math.min(
    textEm(`${NOTE_OPENS.exec(keptNote)?.[0] ?? keptNote}…`),
    textEmAtLeast(keptNote),
  ),
  noteYields: textEmAtLeast(keptNote) > SHORT_NOTE,
});
