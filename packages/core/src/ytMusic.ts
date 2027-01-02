/**
 * YT Music songs: songs found on YouTube Music rather than in the Library.
 * A YT Music song is identified by its YouTube video id and becomes a Track
 * only once it's downloaded into the Library. Requests and parsing live in the
 * native module; Core decides how the songs sit beside the Library.
 */

import { finishSteps } from "./buildSteps.ts";
import { splitCredit } from "./credits.ts";
import { interned } from "./interned.ts";
import { UNKNOWN_ARTIST } from "./library.ts";
import { normalizeSearchText } from "./search.ts";

/** A song found on YouTube Music. */
export interface YtSong {
  /** YouTube's musicVideoType; absent on older saved entries. */
  readonly videoType?: string | null;
  readonly videoId: string;
  readonly title: string;
  /** Its artists, as YouTube Music credits them (at least one). */
  readonly artists: readonly string[];
  /** The album it's on, when YouTube Music says. */
  readonly album: string | null;
  readonly durationMs: number | null;
  /** The cover's address on YouTube's image server, when there is one. */
  readonly artworkUrl: string | null;
  readonly explicit: boolean;
  /** How many times it was watched, as a search row says ("847M views"); absent when it doesn't. */
  readonly views?: number | null;
}

/** What stands before the name at [index] in a credit of [count] artists: "A", "A & B", "A, B & C". */
export const artistSeparator = (index: number, count: number): string =>
  index === 0 ? "" : index === count - 1 ? " & " : ", ";

/** The artists as one credit: "A", "A & B", "A, B & C". */
export const joinArtists = (artists: readonly string[]): string =>
  artists.map((name, index) => artistSeparator(index, artists.length) + name).join("");

/** A YT Music song's artists as one credit, as the player shows it in place of a track's artist. */
export const ytSongArtist = (song: Pick<YtSong, "artists">): string => joinArtists(song.artists);

/** A YT Music song's line under its title: its artists, then its album when known. */
export const ytSongCredit = (song: Pick<YtSong, "artists" | "album">): string =>
  [ytSongArtist(song), song.album].filter((part) => part !== null && part !== "").join(" · ");

/** A Library song as matching sees it. */
export interface LibrarySongKey {
  readonly title: string;
  readonly artist: string;
  /** 0 when the file's length couldn't be read. */
  readonly durationMs: number;
}

/** Lengths this close are one recording: YouTube rounds to the second, and masters differ slightly. */
export const SAME_LENGTH_MS = 3000;

const FEATURING = String.raw`(?:feat\.?|ft\.?|featuring|with)`;
const BRACKETED_FEATURE = new RegExp(String.raw`\s*[([]${FEATURING}\s[^)\]]*[)\]]`, "giu");
const TRAILING_FEATURE = new RegExp(String.raw`\s+(?:feat\.?|ft\.?|featuring)\s.*$`, "iu");

const REMASTER = /\bremaster(?:ed)?\b/iu;
/** Words that make a note more than a remaster: another take or cut of the song. */
const ANOTHER_VERSION =
  /\b(?:live|edit|mix|remix|demo|acoustic|instrumental|session|take|karaoke|cover)\b/iu;
const BRACKETED_NOTE = /\s*(?:\([^)]*\)|\[[^\]]*\])/gu;
const DASHED_NOTE = /\s+[-–—]\s+([^-–—]*)$/u;

/** Whether [note] only says the song was remastered ("Remastered 2011", "2011 Remaster"). */
const isRemasterNote = (note: string): boolean =>
  REMASTER.test(note) && !ANOTHER_VERSION.test(note);

/**
 * A title without its remaster notes ("(Remastered 2011)", "- 2011 Remaster",
 * "[Remastered]"): a remaster is the same recording. A note that also names
 * another version ("(Live)", "(Remastered Live Version)") stays.
 */
const withoutRemasterNotes = (title: string): string => {
  const bare = title
    .replace(BRACKETED_NOTE, (note) => (isRemasterNote(note) ? "" : note))
    .replace(DASHED_NOTE, (whole, note: string) => (isRemasterNote(note) ? "" : whole))
    .trim();
  return bare === "" ? title : bare;
};

/** A title without its featured-artist credit and remaster notes, as matching compares it. */
export const recordingMatchTitle = (title: string): string =>
  normalizeSearchText(
    withoutRemasterNotes(title.replace(BRACKETED_FEATURE, "").replace(TRAILING_FEATURE, "")),
  );

/** "+" joins artists too when matching ("Florence + Jamie xx"), though the Library keeps it in a name. */
const PLUS = /\s*\+\s*/u;

const UNKNOWN = normalizeSearchText(UNKNOWN_ARTIST);

/**
 * The names in an artist credit ("A feat. B & C" is A, B and C), split as the
 * Library splits credits (`splitCredit`) and on "+", compared as matching
 * compares them. A credit naming nobody gives no names, so it shares no artist.
 */
export const artistNames = (credit: string): string[] =>
  credit
    .split(PLUS)
    .flatMap((part) => splitCredit(part))
    .map(normalizeSearchText)
    .filter((name) => name !== "" && name !== UNKNOWN);

const knownLength = (ms: number | null): number | null => (ms === null || ms <= 0 ? null : ms);

interface Candidate<L> {
  readonly song: L;
  readonly artists: ReadonlySet<string>;
  readonly durationMs: number | null;
}

/**
 * A finder's credits as matching compares them, each distinct credit worked
 * out once for the finder's life: [library] for its Library songs' (a set
 * each), [song] for the songs looked up.
 */
interface FinderNames {
  readonly library: (credit: string) => ReadonlySet<string>;
  readonly song: (credit: string) => readonly string[];
}

const finderNames = (): FinderNames => ({
  library: interned((credit) => new Set(artistNames(credit))),
  song: interned(artistNames),
});

/** Files [song] under its matching title in [byTitle]; a song with no title to match is left out. */
const addCandidate = <L extends LibrarySongKey>(
  byTitle: Map<string, Candidate<L>[]>,
  song: L,
  names: FinderNames,
): void => {
  const title = recordingMatchTitle(song.title);
  if (title === "") return;
  const candidates = byTitle.get(title) ?? [];
  candidates.push({
    song,
    artists: names.library(song.artist),
    durationMs: knownLength(song.durationMs),
  });
  byTitle.set(title, candidates);
};

/** The names [credits] give, as matching compares them (`artistNames`). */
const songArtistNames = (credits: readonly string[], names: FinderNames): string[] =>
  credits.flatMap((credit) => names.song(credit));

const candidateMatches = (
  candidate: { readonly artists: ReadonlySet<string>; readonly durationMs: number | null },
  artists: readonly string[],
  length: number | null,
): boolean =>
  artists.some((artist) => candidate.artists.has(artist)) &&
  (length === null ||
    candidate.durationMs === null ||
    Math.abs(candidate.durationMs - length) <= SAME_LENGTH_MS);

/** Compare one Library candidate with one streamed song, without building a Library finder. */
export const recordingMatches = (
  library: LibrarySongKey,
  song: Pick<YtSong, "title" | "artists" | "durationMs">,
): boolean => {
  const title = recordingMatchTitle(library.title);
  return (
    title !== "" &&
    title === recordingMatchTitle(song.title) &&
    candidateMatches(
      {
        artists: new Set(artistNames(library.artist)),
        durationMs: knownLength(library.durationMs),
      },
      song.artists.flatMap(artistNames),
      knownLength(song.durationMs),
    )
  );
};

/** Whether [a] becomes [b] by inserting, removing or changing one character. */
const oneEditApart = (a: string, b: string): boolean => {
  if (Math.abs(a.length - b.length) > 1 || a === b) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const rest = (x: string, skip: number) => x.slice(i + skip);
  return a.length === b.length
    ? rest(a, 1) === rest(b, 1)
    : a.length > b.length
      ? rest(a, 1) === rest(b, 0)
      : rest(a, 0) === rest(b, 1);
};

/** A word a near title may misspell: letters only, long enough that one letter can't make another word. */
const NEAR_WORD = /^\p{L}{3,}$/u;

/** Whether [plural] is [word] with an "s" added ("girls", "dances"): another word, not a misspelling. */
const pluralOf = (plural: string, word: string): boolean => plural === `${word}s`;

/**
 * Whether two titles, as recordings match them (`recordingMatchTitle`), are the same
 * words but one, and that one is a letter off ("The Way I Ware" and "The Way I Are").
 * A title of fewer than two words, a word with a digit, or a word and its plural ("Bad
 * Girls" and "Bad Girl") never nearly matches.
 */
export const nearlySameTitle = (a: string, b: string): boolean => {
  const wordsA = a.split(" ").filter((w) => w !== "");
  const wordsB = b.split(" ").filter((w) => w !== "");
  if (wordsA.length < 2 || wordsA.length !== wordsB.length) return false;
  const differing = wordsA.flatMap((word, i) => (word === wordsB[i] ? [] : [[word, wordsB[i]!]]));
  if (differing.length !== 1) return false;
  const [x, y] = differing[0]!;
  return (
    NEAR_WORD.test(x!) &&
    NEAR_WORD.test(y!) &&
    oneEditApart(x!, y!) &&
    !pluralOf(x!, y!) &&
    !pluralOf(y!, x!)
  );
};

/**
 * [recordingMatches] with a title a letter off in one word (`nearlySameTitle`), for a
 * credit that may misspell it (Shazam's "The Way I Ware"). An exact match should win.
 */
export const recordingNearlyMatches = (
  library: LibrarySongKey,
  song: Pick<YtSong, "title" | "artists" | "durationMs">,
): boolean =>
  nearlySameTitle(recordingMatchTitle(library.title), recordingMatchTitle(song.title)) &&
  candidateMatches(
    {
      artists: new Set(artistNames(library.artist)),
      durationMs: knownLength(library.durationMs),
    },
    song.artists.flatMap(artistNames),
    knownLength(song.durationMs),
  );

/** Words that make a dashed note a version of the song ("- Live", "- 2011 Remaster") rather than its title's. */
const VERSION_NOTE =
  /\b(?:remaster(?:ed)?|live|edit|mix|remix|demo|acoustic|instrumental|session|take|karaoke|version|mono|stereo|unplugged|single|radio|recorded|sped\s+up|slowed|lyrics?\s+video)\b/iu;

/** A title without its featured credit and every version note, compared as matching compares text. */
export const songTitle = (title: string): string => {
  const bare = title
    .replace(BRACKETED_FEATURE, "")
    .replace(TRAILING_FEATURE, "")
    .replace(BRACKETED_NOTE, "")
    .replace(DASHED_NOTE, (whole, note: string) => (VERSION_NOTE.test(note) ? "" : whole))
    .trim();
  return normalizeSearchText(bare === "" ? title : bare);
};

/**
 * Whether [song] is [other] in any version: its title as recordings match it
 * (`recordingMatches`), with any version note ("(Live)", "- Remastered",
 * "[Demo]") also aside, and an artist they share. Length doesn't count, so a
 * live take or another album's copy is the same song.
 */
export const sameSongAnyVersion = (
  song: Pick<LibrarySongKey, "title" | "artist">,
  other: Pick<YtSong, "title" | "artists">,
): boolean => {
  const title = songTitle(song.title);
  if (title === "" || title !== songTitle(other.title)) return false;
  const artists = new Set(artistNames(song.artist));
  return other.artists.flatMap(artistNames).some((artist) => artists.has(artist));
};

/** An artist credit alone doesn't make a title a different version. */
export const hasVersionNote = (title: string): boolean =>
  songTitle(title) !==
  normalizeSearchText(title.replace(BRACKETED_FEATURE, "").replace(TRAILING_FEATURE, ""));

/** A song looked for on YouTube Music by its title and artists (a Magic Queue seed, Related's playing song). */
export interface SongSearchKey {
  readonly title: string;
  readonly artists: readonly string[];
  /** Null or 0 when it isn't known. */
  readonly durationMs: number | null;
}

/** What Magic Queue and Related search for, for a song without a video id: its title and artists. */
export const songSearchQuery = (song: SongSearchKey): string =>
  `${song.title} ${song.artists.join(" ")}`;

/**
 * The video id of the first of [results] that is [song]'s recording
 * (`recordingMatches`: title, a shared artist and, when both are known, its
 * length), or null when none is.
 */
export const songSearchMatch = (
  song: SongSearchKey,
  results: readonly Pick<YtSong, "videoId" | "title" | "artists" | "durationMs">[],
): string | null =>
  results.find((result) =>
    recordingMatches(
      { title: song.title, artist: song.artists.join(", "), durationMs: song.durationMs ?? 0 },
      result,
    ),
  )?.videoId ?? null;

/**
 * The Library song a YT Music song already is, or null: one with its title
 * (case, accents, punctuation, featured credits and remaster notes aside) that shares an
 * artist with it and, when both lengths are known, is as long within a few
 * seconds, so a live take or an edit of the same song is a different song.
 *
 * Changing what matches raises `LINK_RULE` (`packages/client/src/db/playlists.ts`), so playlists'
 * entries are all matched again.
 */
export const libraryFinder = <L extends LibrarySongKey>(
  library: readonly L[],
): ((song: Pick<YtSong, "title" | "artists" | "durationMs">) => L | null) => {
  const matches = libraryMatches(library);
  return (song) => matches(song)[0] ?? null;
};

/**
 * Every Library song a YT Music song could be, as [libraryFinder] matches
 * them, in Library order: a caller that can't tell them apart by length can
 * refuse to guess.
 */
export const libraryMatches = <L extends LibrarySongKey>(
  library: readonly L[],
): ((song: Pick<YtSong, "title" | "artists" | "durationMs">) => L[]) =>
  finishSteps(libraryMatchesSteps(library));

export function* libraryMatchesSteps<L extends LibrarySongKey>(
  library: readonly L[],
): Generator<void, (song: Pick<YtSong, "title" | "artists" | "durationMs">) => L[]> {
  const { add, matches } = growingLibraryMatches<L>();
  for (const song of library) {
    yield;
    add(song);
  }
  return matches;
}

/** [libraryMatches] over songs still arriving: [add] files one, and [matches] sees it from then on. */
export const growingLibraryMatches = <L extends LibrarySongKey>() => {
  const byTitle = new Map<string, Candidate<L>[]>();
  const names = finderNames();
  return {
    add: (song: L): void => addCandidate(byTitle, song, names),
    matches: (song: Pick<YtSong, "title" | "artists" | "durationMs">): L[] => {
      const candidates = byTitle.get(recordingMatchTitle(song.title));
      if (candidates === undefined) return [];
      const artists = songArtistNames(song.artists, names);
      const length = knownLength(song.durationMs);
      return candidates
        .filter((candidate) => candidateMatches(candidate, artists, length))
        .map((candidate) => candidate.song);
    },
  };
};

/**
 * Whether a YT Music song is already in the Library (see [libraryFinder]),
 * so a live take or an edit of the same song still shows.
 */
export const libraryMatcher = (library: readonly LibrarySongKey[]): ((song: YtSong) => boolean) => {
  const find = libraryFinder(library);
  return (song) => find(song) !== null;
};

/** What a queue track id stands for: a Library track or a YT Music song. */
export type TrackRef =
  | { readonly kind: "library"; readonly id: number }
  | { readonly kind: "yt"; readonly videoId: string };

const YT_PREFIX = "yt:";

/**
 * The track id a YT Music song goes by in the queue. Library ids are numbers,
 * so the prefix keeps the two apart.
 */
export const ytTrackId = (videoId: string): string => `${YT_PREFIX}${videoId}`;

/** What [id] stands for, or null when it's neither a Library id nor a YT Music song's. */
export const parseTrackId = (id: string): TrackRef | null => {
  if (id.startsWith(YT_PREFIX)) {
    const videoId = id.slice(YT_PREFIX.length);
    return videoId === "" ? null : { kind: "yt", videoId };
  }
  return /^\d+$/.test(id) ? { kind: "library", id: Number(id) } : null;
};

/**
 * Whether the queue's [trackId] plays the song known by Library id [libraryId] or YT Music
 * video [videoId]: one song plays under either (a stream the Library has as a file plays the
 * file; a Library song may play from its stream), so either id is that song.
 */
export const isSongTrack = (
  trackId: string | null,
  { libraryId, videoId }: { readonly libraryId: number | null; readonly videoId: string | null },
): boolean => {
  const ref = trackId === null ? null : parseTrackId(trackId);
  if (ref === null) return false;
  return ref.kind === "library" ? ref.id === libraryId : ref.videoId === videoId;
};

/** Incremental index construction for a background import; matching semantics stay identical. */
export function* libraryImportFinderSteps<L extends LibrarySongKey>(
  library: readonly L[],
): Generator<
  void,
  (song: Pick<YtSong, "title" | "artists" | "durationMs">) => Generator<void, L | null>
> {
  const byTitle = new Map<string, Candidate<L>[]>();
  const names = finderNames();
  for (const song of library) {
    addCandidate(byTitle, song, names);
    yield;
  }
  return function* (song) {
    const candidates = byTitle.get(recordingMatchTitle(song.title));
    if (candidates === undefined) return null;
    const artists = songArtistNames(song.artists, names);
    const length = knownLength(song.durationMs);
    for (const candidate of candidates) {
      yield;
      if (candidateMatches(candidate, artists, length)) return candidate.song;
    }
    return null;
  };
}

export function* libraryFinderSteps<L extends LibrarySongKey>(
  library: readonly L[],
): Generator<void, (song: Pick<YtSong, "title" | "artists" | "durationMs">) => L | null> {
  const matches = yield* libraryMatchesSteps(library);
  return (song) => matches(song)[0] ?? null;
}
