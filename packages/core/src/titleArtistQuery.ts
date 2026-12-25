/**
 * A Search query that names a song by its title with its artist as a hint ("try my luck wayV",
 * ticket #1470): that song is Search's top result, and the query isn't read as a lyric phrase.
 */

import { titleName } from "./lyricsAndGenre.ts";
import { normalizeSearchText } from "./search.ts";
import { isAskedVersion, songVersionsOf, withoutVersionWords } from "./songVersion.ts";
import { nearlySameTitle } from "./ytMusic.ts";

/** What naming a song compares: its title and its artists' names. */
export interface NamedSong {
  readonly title: string;
  /** Its artists' names; one name may credit several ("A feat. B", "A, B"). */
  readonly artists: readonly string[];
}

const LEADING_ARTICLE = /^(?:the|a|an) (?=\S)/;
const ARTICLES = new Set(["the", "a", "an"]);

/** How many words make a query a lyric phrase, when it doesn't name a song. */
const LYRIC_PHRASE_WORDS = 3;

const wordsOf = (text: string): string[] => normalizeSearchText(text).split(" ").filter(Boolean);

/** The spellings of a title the query's title words may equal: as written, or without its notes. */
const titleSpellings = (title: string): Set<string> => {
  const spellings = new Set<string>();
  for (const spelling of [normalizeSearchText(title), normalizeSearchText(titleName(title))]) {
    if (spelling === "") continue;
    spellings.add(spelling);
    spellings.add(spelling.replace(LEADING_ARTICLE, ""));
    spellings.add(spelling.replaceAll(" ", ""));
  }
  return spellings;
};

/**
 * Whether [words] are the song's artist: each a whole word of one of its artists' names, or
 * together one artist's name written as one word (`acdc` for AC/DC). Articles alone aren't.
 */
const namesArtist = (words: readonly string[], artists: readonly string[]): boolean => {
  if (words.every((word) => ARTICLES.has(word))) return false;
  const names = artists.map(normalizeSearchText).filter((name) => name !== "");
  const artistWords = new Set(names.flatMap((name) => name.split(" ")));
  if (words.every((word) => artistWords.has(word))) return true;
  const joined = words.join("");
  return names.some((name) => name.replaceAll(" ", "") === joined);
};

/**
 * Whether [query] is [song]'s whole title together with words of its artists, before or after
 * it ("try my luck wayV", "wayV try my luck"). Case, accents and punctuation are ignored as Search
 * ignores them; the title may leave out a featuring or version note ("(feat. X)",
 * "- Remastered") and a leading article. The title alone or the artist alone doesn't name it.
 */
export const queryNamesSong = (query: string, song: NamedSong): boolean => {
  const words = wordsOf(query);
  if (words.length < 2) return false;
  const titles = titleSpellings(song.title);
  for (let split = 1; split < words.length; split++) {
    const before = words.slice(0, split);
    const after = words.slice(split);
    if (titles.has(before.join(" ")) && namesArtist(after, song.artists)) return true;
    if (titles.has(after.join(" ")) && namesArtist(before, song.artists)) return true;
  }
  return false;
};

/**
 * How [query] names [song], or null when it doesn't: its whole title (written in full or without
 * its notes, a leading article or its spaces), with words of its artists before or after it, version
 * words ("slowed", "karaoke", "cover") and filler ("official video") or nothing else. [byArtist]
 * says that its artist was among the words. With [near], the title is one letter off in one word.
 */
const naming = (
  query: string,
  song: NamedSong,
  near = false,
): { readonly byArtist: boolean } | null => {
  const words = wordsOf(query);
  if (words.length === 0) return null;
  const titles = titleSpellings(song.title);
  const isTitle = (text: string): boolean =>
    near ? [...titles].some((title) => nearlySameTitle(text, title)) : titles.has(text);
  let named: { byArtist: boolean } | null = null;
  for (let start = 0; start < words.length; start++) {
    for (let end = start + 1; end <= words.length; end++) {
      if (!isTitle(words.slice(start, end).join(" "))) continue;
      const { rest } = withoutVersionWords([...words.slice(0, start), ...words.slice(end)]);
      if (rest.length === 0) named ??= { byArtist: false };
      else if (namesArtist(rest, song.artists)) return { byArtist: true };
    }
  }
  return named;
};

/**
 * Whether [query] names [song] by its title (#1813): its whole title, alone ("love is blind") or
 * with words of its artists ("skyfall adele"), and maybe words asking for a version ("skyfall
 * slowed"). Its title may leave out its notes ("(Official Lyric Video)", "(feat. X)"), so a
 * query names an original's versions too; `topNamedSong` picks among them.
 */
export const queryNamesTitle = (query: string, song: NamedSong): boolean =>
  naming(query, song) !== null;

/**
 * Whether [query] names [song] with its title one letter off ("strange than heaven" for "Stranger
 * Than Heaven", #2882). Only a query long enough to be read as a lyric phrase: a shorter one
 * has too little to tell a typo from another name.
 */
export const queryNearlyNamesTitle = (query: string, song: NamedSong): boolean =>
  wordsOf(query).length >= LYRIC_PHRASE_WORDS && naming(query, song, true) !== null;

/** Whether [query] names [song] by its title, as written or one letter off. */
export const queryNamesTitleOrNearly = (query: string, song: NamedSong): boolean =>
  queryNamesTitle(query, song) || queryNearlyNamesTitle(query, song);

/** Whether [query] is [name] as typed, but for case, accents and punctuation. */
export const isQueryName = (query: string, name: string): boolean =>
  normalizeSearchText(query) === normalizeSearchText(name);

/**
 * The song among [songs] that is Search's top result for [query] (#1813): of those it names by
 * their title (`queryNamesTitle`), the first that is what the query asks for, the original track
 * unless it asks for a version (`isAskedVersion`); with none, the first it names. When it names
 * none, the same among those it names one letter off (`queryNearlyNamesTitle`), unless the best
 * match otherwise ([bestName]) is called exactly what was typed; else null.
 * [songs] come in Search's order, the Library's or YouTube Music's.
 */
export const topNamedSong = <S>(
  query: string,
  songs: Iterable<S>,
  describe: (song: S) => NamedSong,
  bestName: () => string | null = () => null,
): S | null => {
  const all = [...songs];
  const firstNamed = (names: typeof queryNamesTitle): S | null => {
    let first: S | null = null;
    for (const song of all) {
      const named = describe(song);
      if (!names(query, named)) continue;
      if (isAskedVersion(query, named)) return song;
      first ??= song;
    }
    return first;
  };
  const exact = firstNamed(queryNamesTitle);
  if (exact !== null) return exact;
  const near = firstNamed(queryNearlyNamesTitle);
  if (near === null) return null;
  const best = bestName();
  return best !== null && isQueryName(query, best) ? null : near;
};

/**
 * Whose song the query names is Search's top result (#1813): the Library's top song when the query
 * names it as what it asks for (`isAskedVersion`), else YouTube Music's when it does, else the
 * Library's when the query names it at all, else YouTube Music's; when it names neither, the same
 * for a title one letter off; null when it doesn't come near either (an artist or an album stays
 * on top). [library] and [online] are each one's top result when it is a
 * song, else null.
 */
export const namedTopSource = (
  query: string,
  library: NamedSong | null,
  online: NamedSong | null,
): "library" | "online" | null => {
  for (const names of [queryNamesTitle, queryNearlyNamesTitle]) {
    const libraryNamed = library !== null && names(query, library);
    const onlineNamed = online !== null && names(query, online);
    if (libraryNamed && isAskedVersion(query, library)) return "library";
    if (onlineNamed && isAskedVersion(query, online)) return "online";
    if (libraryNamed) return "library";
    if (onlineNamed) return "online";
  }
  return null;
};

/** [songs] parted into originals and covers & remixes, each in the order given. */
export interface SplitSongs<S> {
  readonly originals: readonly S[];
  readonly coversAndRemixes: readonly S[];
}

/**
 * [songs] parted into original tracks and **Covers & remixes** (#1812): a song whose title or
 * artists mark a version (`songVersionsOf`), or another artist singing a song the query names
 * by its title and artist ("Skyfall" by Boyce Avenue for "skyfall adele"). With no artist in the
 * query, songs that share a title are each an original.
 */
export const splitCoversAndRemixes = <S>(
  query: string,
  songs: readonly S[],
  describe: (song: S) => NamedSong,
): SplitSongs<S> => {
  const named = songs.map(describe);
  // The titles the query names along with their artists, as `titleName` reads them.
  const byArtist = named.filter((song) => naming(query, song)?.byArtist === true);
  const baseTitle = (song: NamedSong): string => normalizeSearchText(titleName(song.title));
  const artistKeys = (song: NamedSong): Set<string> =>
    new Set(song.artists.map(normalizeSearchText));
  const isAnotherArtists = (song: NamedSong): boolean => {
    if (byArtist.includes(song)) return false;
    const own = artistKeys(song);
    return byArtist.some(
      (original) =>
        baseTitle(original) === baseTitle(song) &&
        ![...artistKeys(original)].some((artist) => own.has(artist)),
    );
  };
  const originals: S[] = [];
  const coversAndRemixes: S[] = [];
  songs.forEach((song, at) => {
    const describedAs = named[at]!;
    const version = songVersionsOf(describedAs).length > 0 || isAnotherArtists(describedAs);
    (version ? coversAndRemixes : originals).push(song);
  });
  return { originals, coversAndRemixes };
};

/**
 * Whether Search reads [query] as a phrase from a song's lyrics: three or more words, unless the
 * top result is a song or an album the query names ([namesTop]): its title, with or without its
 * artist. A lyric phrase puts the lines found on this device first and asks Genius; otherwise
 * Lyrics follow Songs.
 */
export const isLyricPhraseQuery = (query: string, namesTop: boolean): boolean =>
  !namesTop && wordsOf(query).length >= LYRIC_PHRASE_WORDS;
