/**
 * Original tracks and their versions (#1812, #1813): a song result is the artist's original
 * recording, or a cover or remix of it, which Search calls **Covers & remixes**: another artist
 * singing it, karaoke, instrumental, a lyric video, slowed / sped up / reverb, nightcore, 8D, a
 * remix or a live recording. Only the title and the artists tell them apart.
 */

import { titleName } from "./lyricsAndGenre.ts";
import { normalizeSearchText } from "./search.ts";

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
 * The words that mark each version, as Search normalizes text. [anywhere] words mark it wherever
 * the title has them; [notes] words only in a title's note ("(Live)", "- Lyrics") or an artist's
 * name, since titles use them too ("Live and Let Die", "Cover Me Up"). [artist] says whether an
 * artist's name marks it ("Sing King Karaoke", "Nightcore Kitty").
 */
interface VersionWords {
  readonly version: SongVersion;
  readonly anywhere: readonly string[];
  readonly notes: readonly string[];
  readonly artist: boolean;
}

const VERSIONS: readonly VersionWords[] = [
  {
    version: "cover",
    anywhere: ["in the style of", "originally performed", "made famous"],
    notes: ["cover", "covers", "covered", "tribute"],
    artist: true,
  },
  { version: "karaoke", anywhere: ["karaoke"], notes: [], artist: true },
  { version: "instrumental", anywhere: ["instrumental", "backing track"], notes: [], artist: true },
  {
    version: "lyricVideo",
    anywhere: [],
    notes: ["lyric", "lyrics", "letra", "legendado", "legendada", "traducao"],
    artist: true,
  },
  { version: "slowed", anywhere: ["slowed"], notes: [], artist: true },
  { version: "spedUp", anywhere: ["sped up", "speed up"], notes: [], artist: true },
  { version: "reverb", anywhere: ["reverb"], notes: [], artist: true },
  { version: "nightcore", anywhere: ["nightcore"], notes: [], artist: true },
  { version: "8d", anywhere: ["8d"], notes: [], artist: true },
  { version: "remix", anywhere: ["remix", "rmx", "mashup", "bootleg"], notes: [], artist: false },
  { version: "live", anywhere: [], notes: ["live", "ao vivo", "en vivo"], artist: false },
];

/** Words a query may add to a title that ask for nothing ("skyfall official video"). */
const FILLER = new Set(["official", "video", "audio", "version", "versao", "song", "music"]);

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

/** A song as telling an original from its versions reads it: its title and its artists. */
export interface VersionedSong {
  readonly title: string;
  readonly artists: readonly string[];
}

/**
 * The versions [song]'s title notes and artists mark it as, in a fixed order; empty for an
 * original track ("Skyfall (Official Lyric Video)" is a lyric video, "Skyfall" by "Sing King
 * Karaoke" karaoke, "Skyfall - Remastered" the original).
 */
export const songVersionsOf = (song: VersionedSong): SongVersion[] => {
  const title = normalizeSearchText(song.title);
  const notes = notesOf(song.title);
  const artists = song.artists.map(normalizeSearchText);
  return VERSIONS.filter(
    ({ anywhere, notes: noteWords, artist }) =>
      anywhere.some((phrase) => hasPhrase(title, phrase)) ||
      noteWords.some((phrase) => hasPhrase(notes, phrase)) ||
      (artist &&
        artists.some((name) =>
          [...anywhere, ...noteWords].some((phrase) => hasPhrase(name, phrase)),
        )),
  ).map(({ version }) => version);
};

/** Whether [song] is an original track: its title and artists mark no version. */
export const isOriginalTrack = (song: VersionedSong): boolean => songVersionsOf(song).length === 0;

type Phrases = readonly { readonly words: readonly string[]; readonly version: SongVersion }[];

const phrasesOf = (pick: (words: VersionWords) => readonly string[]): Phrases =>
  VERSIONS.flatMap((each) =>
    pick(each).map((phrase) => ({ words: phrase.split(" "), version: each.version })),
  )
    // oxlint-disable-next-line unicorn/no-array-sort -- sorts a fresh array; Hermes lacks toSorted
    .sort((a, b) => b.words.length - a.words.length);

/** Every word phrase that asks for a version in a query, longest first, with its version. */
const QUERY_PHRASES = phrasesOf(({ anywhere, notes }) => [...anywhere, ...notes]);

/** The phrases that mark a version wherever a title has them ("Skyfall slowed"). */
const TITLE_PHRASES = phrasesOf(({ anywhere }) => anywhere);

/** [words] without [phrases] and, for a query, filler; and the versions the phrases name. */
const stripPhrases = (
  words: readonly string[],
  phrases: Phrases,
  filler: ReadonlySet<string>,
): { readonly rest: string[]; readonly versions: ReadonlySet<SongVersion> } => {
  const rest: string[] = [];
  const versions = new Set<SongVersion>();
  for (let at = 0; at < words.length;) {
    const phrase = phrases.find((each) =>
      each.words.every((word, offset) => words[at + offset] === word),
    );
    if (phrase !== undefined) {
      versions.add(phrase.version);
      at += phrase.words.length;
    } else {
      const word = words[at]!;
      if (!filler.has(word)) rest.push(word);
      at++;
    }
  }
  return { rest, versions };
};

const NO_FILLER: ReadonlySet<string> = new Set();

/**
 * [words] without the version phrases and filler words in them, and the versions those phrases
 * ask for ("adele slowed reverb" is "adele", asking slowed and reverb).
 */
export const withoutVersionWords = (
  words: readonly string[],
): { readonly rest: string[]; readonly versions: ReadonlySet<SongVersion> } =>
  stripPhrases(words, QUERY_PHRASES, FILLER);

/**
 * The versions [query] asks [song] to be ("skyfall slowed" asks slowed): its version words that
 * aren't words of the song's own title ("live and let die" asks nothing of "Live and Let Die").
 */
export const askedVersions = (query: string, song: VersionedSong): ReadonlySet<SongVersion> => {
  const own = stripPhrases(
    normalizeSearchText(titleName(song.title)).split(" "),
    TITLE_PHRASES,
    NO_FILLER,
  ).rest.join(" ");
  const words = normalizeSearchText(query).split(" ").filter(Boolean);
  const { versions } = withoutVersionWords(words.filter((word) => !hasPhrase(own, word)));
  return versions;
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
