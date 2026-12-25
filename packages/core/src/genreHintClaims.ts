/**
 * Genre hints for recordings no catalogue knows by themselves (spec #2100, ticket #2108): the
 * artist's genre and the genre of the song a derived work is based on. Both are provisional
 * claims, so they never confirm a genre (`decideGenre`).
 *
 * - Artist: Apple's artist primary genre, and the majority genre of the Deezer artist's albums.
 *   A credit that is an uploader's or a channel's name gives nothing (`isUploaderCredit`), and a
 *   catalogue artist whose songs include none of the listener's songs by that credit is a
 *   homonym and gives nothing either. Without either, what most of the listener's other songs by
 *   the artist are (`librarySongsClaim`).
 * - Derived work: a cover, karaoke, mashup, piano or instrumental version whose title names a
 *   known song (one of the listener's songs with a genre) and its artist takes that song's genre.
 *
 * The listener's songs by the artists in question (`KnownSong`) come from the device's Library;
 * they also carry the "artist leans to Brazilian funk" signal of `sourceGenreLabels`.
 */

import { splitCredit } from "./credits.ts";
import type { GenreClaim } from "./genreEvidence.ts";
import { BRAZILIAN_FUNK_FAMILY, genreFamily, isAmbiguousFunk } from "./genreMixes.ts";
import { sourceGenreLabels, type BrazilianFunkSignals } from "./genreSourceNames.ts";
import { foldAccentsAndCase } from "./library.ts";
import { recordingKeyOf, sharesArtist } from "./recordingMatch.ts";

/** One of the listener's songs, with the genres the Library files it under (its own or confirmed). */
export interface KnownSong {
  readonly title: string;
  readonly credit: string;
  readonly genres: readonly string[];
}

const LIBRARY_RIGHTS = "The listener's own Library, on their own device.";

/** A recording as the hints read it. */
interface Credited {
  readonly title: string;
  readonly credit: string;
}

/** [text] as words: accents, case and punctuation dropped, one space around each word. */
const words = (text: string): string => {
  const folded = foldAccentsAndCase(text.replace(/['’]/gu, ""))
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
  return folded === "" ? " " : ` ${folded} `;
};

/** Whether [phrase]'s words appear in a row in [text]'s (both from `words`). */
const names = (text: string, phrase: string): boolean =>
  phrase.trim() !== "" && text.includes(phrase);

/** An artist's name as words, without an "MC" or "DJ" prefix ("MC X" is "X"). */
const artistWords = (artist: string): string =>
  words(artist).replace(/^ (?:mcs?|djs?) (?=\S)/u, " ");

/** Words in a credit that name a channel rather than an artist. */
const CHANNEL_WORDS =
  / (?:mashups?|covers?|karaoke|instrumentals?|lyrics|letras|records|recordings|channel|canal|videos?|nightcore|tutorials?|garageband) /u;
/** A channel name written as one word ("InanimateMashups", "GuitarVideos"). */
const CHANNEL_SUFFIX = /(?:mashups|covers|instrumentals|lyrics|videos|records|channel)$/u;
/** What an upload of someone else's song says in its title. */
const UPLOAD_WORDS =
  / (?:lyrics?|letra|legendado|traducao|instrumental|karaoke|cover|piano|mashup|mash up|unreleased) /u;
/** A title that names its artist apart: "Artist - Title", "Title - Artist", "Artist: Title", "Title | Artist". */
const NAMES_ARTIST_APART = /\s[-–—]\s|\S[-–—]\s|\s[-–—]\S|^[^:]+:\s|\s[|｜]\s/u;
/** "Artist ft Guest - Title": a credit list before the dash. */
const GUESTS_BEFORE_DASH = /^[^-–—()[\]]+\b(?:ft|feat)\.?\s[^-–—()[\]]+\s[-–—]\s/iu;

/**
 * Whether [recording]'s credit is an uploader's or a channel's name rather than its artist's:
 * one credited name that reads as a channel ("… Mashups", "… Records"), or that the title leaves
 * out while it names the song's artist apart on an upload ("Song (Lyrics) - Artist",
 * "Artist: Song (Instrumental Cover)", "Artist ft Guest - Song").
 */
export const isUploaderCredit = (recording: Credited): boolean => {
  const artists = splitCredit(recording.credit);
  if (artists.length !== 1) return false;
  const credit = words(recording.credit);
  if (CHANNEL_WORDS.test(credit) || CHANNEL_SUFFIX.test(credit.replace(/\s/gu, ""))) return true;
  const title = words(recording.title);
  if (names(title, artistWords(recording.credit))) return false;
  const apart = NAMES_ARTIST_APART.test(recording.title);
  return (apart && UPLOAD_WORDS.test(title)) || GUESTS_BEFORE_DASH.test(recording.title);
};

/** The artist whose genre [recording] may take: its first credited artist; null for an uploader. */
export const genreArtistOf = (recording: Credited): string | null =>
  isUploaderCredit(recording) ? null : (splitCredit(recording.credit)[0] ?? null);

/** A title as songs are compared by name: bracketed notes, a dashed note and guests left out. */
const songTitleWords = (title: string): string =>
  words(
    title
      .replace(/\s*(?:\([^)]*\)|\[[^\]]*\])/gu, "")
      .replace(/\s+[-–—]\s+.*$/u, "")
      .replace(/\s+(?:feat\.?|ft\.?|featuring|part\.)\s+.*$/iu, ""),
  );

const LATIN_WORD = /^[\p{Script=Latin}\p{N}]+$/u;

/**
 * The names [title] may go by in a catalogue: its own, a bracketed one ("Night (Moon Song)"), and
 * the Latin half of a title in two scripts ("달 노래 Moon Song"). A half or a bracket counts only
 * from two words on: a single one is too common to prove an artist.
 */
const songTitleNames = (title: string): string[] => {
  const own = songTitleWords(title);
  const parts = own.trim().split(" ");
  const latin = parts.filter((word) => LATIN_WORD.test(word));
  const notes = [...title.matchAll(/[([]([^)\]]+)[)\]]/gu)].map(([, note]) => words(note!).trim());
  const others = [...(latin.length < parts.length ? [latin.join(" ")] : []), ...notes];
  return [own, ...others.filter((name) => name.includes(" ")).map((name) => ` ${name} `)];
};

/** Whether [credit] names an MC or a DJ anywhere ("X, Y - Mc Z", "Dj's X e Y"). */
export const creditsMcOrDj = (credit: string): boolean => / (?:mcs?|djs?) \S/u.test(words(credit));

/**
 * Whether a catalogue artist named [artist], whose songs are [catalogueTitles], is a homonym of
 * [recording]'s: none of the listener's songs by that credit (the recording and [library]'s) is
 * among them. Null titles (a recorded answer that didn't read the catalogue) can't tell: false.
 */
const isHomonym = (
  artist: string,
  catalogueTitles: readonly string[] | null | undefined,
  recording: Credited,
  library: readonly KnownSong[],
): boolean => {
  if (catalogueTitles == null) return false;
  const catalogue = new Set(catalogueTitles.map(songTitleWords));
  const has = (known: Credited) => songTitleNames(known.title).some((name) => catalogue.has(name));
  return !has(recording) && !library.some((it) => has(it) && sharesArtist(it.credit, artist));
};

const BRAZILIAN_FUNK_KEY = BRAZILIAN_FUNK_FAMILY.key;
const isBrazilianFunk = (genre: string): boolean => genreFamily(genre)?.key === BRAZILIAN_FUNK_KEY;

/**
 * [claim] about [recording]'s artist (the catalogue's [artist], with songs [catalogueTitles]),
 * or null when the guards turn it away: the credit is an uploader's, or the artist a homonym. A
 * Brazilian funk artist under an MC's or DJ's credit is taken for the same one: funk songs go by many
 * titles, and most never reach a catalogue.
 */
export const guardedArtistClaim = (
  claim: Omit<GenreClaim, "scope">,
  artist: string,
  catalogueTitles: readonly string[] | null | undefined,
  recording: Credited,
  library: readonly KnownSong[],
): GenreClaim | null =>
  claim.genres.length === 0 ||
  isUploaderCredit(recording) ||
  (!(creditsMcOrDj(recording.credit) && claim.genres.every(isBrazilianFunk)) &&
    isHomonym(artist, catalogueTitles, recording, library))
    ? null
    : { ...claim, scope: "artist" };

/**
 * Whether [recording]'s artist leans to Brazilian funk in the Library: another of the listener's
 * songs by one of its credited artists ([library]) is filed as Brazilian funk.
 */
export const artistLeansToBrazilianFunk = (
  recording: Credited & { readonly album?: string | null },
  library: readonly KnownSong[],
): boolean => {
  const own = recordingKeyOf({ ...recording, album: recording.album ?? null });
  return library.some(
    (known) =>
      // The genre first: it is the cheapest to tell, and few songs have it.
      known.genres.some(isBrazilianFunk) &&
      sharesArtist(known.credit, recording.credit) &&
      recordingKeyOf({ ...known, album: null }) !== own,
  );
};

const SOUNDTRACK_KEY = genreFamily("Soundtrack")!.key;

/** [labels] that can be an artist's: "Soundtrack" says what one album is for, not how they sound. */
export const artistLabelsOf = (labels: readonly string[]): string[] =>
  labels.filter((label) => genreFamily(label)?.key !== SOUNDTRACK_KEY);

/** The fewest of the listener's other songs by an artist that tell the artist's genre. */
const ARTIST_SONGS = 2;

/**
 * What the listener's other songs ([library]) by [recording]'s first credited artist say its genre
 * is: the commonest label of the family that at least half of them are in. Null for an uploader's
 * credit, fewer than `ARTIST_SONGS` songs with a genre, or songs that don't agree on a family.
 */
export const librarySongsClaim = (
  recording: Credited & { readonly album?: string | null },
  library: readonly KnownSong[],
  signals: BrazilianFunkSignals,
): GenreClaim | null => {
  const artist = genreArtistOf(recording);
  if (artist === null) return null;
  const own = recordingKeyOf({ ...recording, album: recording.album ?? null });
  const songs = library.flatMap((known) => {
    if (!sharesArtist(known.credit, artist)) return [];
    if (recordingKeyOf({ ...known, album: null }) === own) return [];
    const { genres, hints } = sourceGenreLabels(known.genres, signals);
    const labels = artistLabelsOf(genres.length > 0 ? genres : hints);
    return labels.length > 0 ? [labels] : [];
  });
  if (songs.length < ARTIST_SONGS) return null;
  const count = (keysOf: (labels: readonly string[]) => readonly string[]) => {
    const counts = new Map<string, number>();
    for (const labels of songs)
      for (const key of new Set(keysOf(labels))) counts.set(key, (counts.get(key) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]);
  };
  const familyOf = (label: string) => genreFamily(label)?.key ?? label;
  const [family, inFamily] = count((labels) => labels.map(familyOf))[0]!;
  if (inFamily * 2 < songs.length) return null;
  const [label] = count((labels) => labels.filter((it) => familyOf(it) === family))[0]!;
  return {
    source: "library",
    origin: "library-artist",
    version: "library-artist/1",
    rights: LIBRARY_RIGHTS,
    scope: "artist",
    genres: [label],
  };
};

/**
 * Brazilian funk for a song credited to an MC or a DJ, when a catalogue's [names] for it or its
 * artist hold "Brasileira" or a funk name, or its artists lean to it in the Library ([leans]); null
 * otherwise.
 */
export const mcFunkClaim = (
  recording: Credited,
  names: readonly string[],
  leans: boolean,
): GenreClaim | null =>
  creditsMcOrDj(recording.credit) &&
  (leans || names.some((name) => /^brasileira$/iu.test(name) || isAmbiguousFunk(name)))
    ? {
        source: "names",
        origin: "names",
        version: "names/1",
        rights: LIBRARY_RIGHTS,
        scope: "artist",
        genres: [BRAZILIAN_FUNK_FAMILY.name],
      }
    : null;

/** What kind of derived work a title says it is. */
export type DerivedWorkKind = "karaoke" | "mashup" | "piano" | "instrumental" | "cover";

const DERIVED_WORDS: readonly (readonly [RegExp, DerivedWorkKind])[] = [
  [/ karaoke /u, "karaoke"],
  [/ (?:mashup|mash up) /u, "mashup"],
  [/ piano /u, "piano"],
  [/ instrumentals? /u, "instrumental"],
  [/ covers? /u, "cover"],
];

/** The kind of derived work [title] names (karaoke, mashup, piano, instrumental, cover), or null. */
export const derivedWorkKind = (title: string): DerivedWorkKind | null => {
  const text = words(title);
  return DERIVED_WORDS.find(([pattern]) => pattern.test(text))?.[1] ?? null;
};

/** Words a derived title adds around the song's name; left out on both sides when comparing. */
const DERIVED_NOISE =
  / (?:official|oficial|unofficial|instrumentals?|piano|karaoke|covers?|mashup|mash up|version|versao|ver|recreation|remake|tribute|lyrics?|letra|audio|video|hq|hd|vs|x|by|in the style of|originally performed)(?= )/gu;

/** Brackets naming a guest, left out of a song's name. */
const GUEST_NOTE = /\s*[([]\s*(?:feat\.?|ft\.?|featuring|with|part\.)\s[^)\]]*[)\]]/giu;

const withoutNoise = (text: string): string =>
  ` ${text.replace(DERIVED_NOISE, " ").replace(/\s+/gu, " ").trim()} `;

/** [known]'s name as a derived title would hold it. */
const knownTitleWords = (title: string): string =>
  withoutNoise(words(title.replace(GUEST_NOTE, "")));

/**
 * Whether [recording] (a derived work of [kind]) names [known] and its artist: the artist in the
 * title or the credit, and what is left of the title, once the artist and the derived work's own
 * words are taken out, is the song's name (or, for a mashup, holds it).
 */
const namesKnownSong = (recording: Credited, kind: DerivedWorkKind, known: KnownSong): boolean => {
  const title = words(recording.title.replace(GUEST_NOTE, ""));
  const artists = splitCredit(known.credit).map(artistWords);
  const named = artists.filter((artist) => names(title, artist));
  if (named.length === 0 && !sharesArtist(known.credit, recording.credit)) return false;
  let rest = title;
  for (const artist of named) rest = rest.replace(artist, " ");
  rest = withoutNoise(rest);
  const song = knownTitleWords(known.title);
  if (song.trim() === "") return false;
  return kind === "mashup" ? song.trim().length >= 4 && rest.includes(song) : rest === song;
};

/** The version derived claims carry: bump it when how a derived title is read changes. */
const DERIVED_VERSION = "derived/1";

/**
 * The claims a derived work ([recording], a cover, karaoke, mashup, piano or instrumental version)
 * takes from the known songs ([library]) its title names with their artist: each song's genres,
 * as an unreliable recording claim of the `original-song` origin, so they stay provisional.
 * None for a recording that isn't a derived work, and none from its own copies.
 */
export const derivedGenreClaims = (
  recording: Credited & { readonly album?: string | null },
  library: readonly KnownSong[],
): GenreClaim[] => {
  const kind = derivedWorkKind(recording.title);
  if (kind === null) return [];
  const own = recordingKeyOf({ ...recording, album: recording.album ?? null });
  return library
    .filter(
      (known) =>
        known.genres.length > 0 &&
        recordingKeyOf({ ...known, album: null }) !== own &&
        namesKnownSong(recording, kind, known),
    )
    .map((known) => ({
      source: "library",
      origin: "original-song",
      version: DERIVED_VERSION,
      rights: LIBRARY_RIGHTS,
      scope: "recording",
      genres: known.genres,
    }));
};

/**
 * The artists whose songs in the Library [recording]'s hints read (`KnownSong`): its credited
 * artists, and for a derived work, those of [libraryArtists] its title names.
 */
export const genreLibraryArtists = (
  recording: Credited,
  libraryArtists: readonly string[],
): string[] => {
  const credited = splitCredit(recording.credit);
  if (derivedWorkKind(recording.title) === null) return credited;
  const title = words(recording.title);
  const seen = new Set(credited.map((artist) => artistWords(artist)));
  const named: string[] = [];
  for (const artist of libraryArtists) {
    const key = artistWords(artist);
    if (seen.has(key) || !names(title, key)) continue;
    seen.add(key);
    named.push(artist);
  }
  return [...credited, ...named];
};

/** Apple's artist search on the Brazilian storefront (iTunes Search API). */
export const appleArtistSearchUrl = (name: string): string =>
  `https://itunes.apple.com/search?${new URLSearchParams({
    term: name,
    entity: "musicArtist",
    country: "BR",
    limit: "10",
  })}`;

/** An Apple artist's songs on the Brazilian storefront, the most the API gives. */
export const appleArtistSongsUrl = (artistId: number): string =>
  `https://itunes.apple.com/lookup?${new URLSearchParams({
    id: String(artistId),
    entity: "song",
    country: "BR",
    limit: "200",
  })}`;

/** An artist in Apple's answer. */
export interface AppleArtist {
  readonly name: string;
  readonly artistId: number;
  /** Its primary genre, as Apple names it; null without one. */
  readonly genre: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const resultsOf = (response: unknown): readonly unknown[] | null =>
  isRecord(response) && Array.isArray(response.results) ? response.results : null;

/** The artists in an Apple artist search answer, in its order; null when it isn't one. */
export const appleArtistCandidates = (response: unknown): AppleArtist[] | null =>
  resultsOf(response)?.flatMap((result) => {
    if (!isRecord(result) || result.wrapperType !== "artist") return [];
    const { artistName, artistId, primaryGenreName } = result;
    if (typeof artistName !== "string" || typeof artistId !== "number") return [];
    return [
      {
        name: artistName,
        artistId,
        genre: typeof primaryGenreName === "string" ? primaryGenreName : null,
      },
    ];
  }) ?? null;

/** The first of [candidates] named [name] ("MC X" is "X"), or null. */
export const pickAppleArtist = (
  candidates: readonly AppleArtist[],
  name: string,
): AppleArtist | null => {
  const wanted = artistWords(name);
  return candidates.find((artist) => artistWords(artist.name) === wanted) ?? null;
};

/** The song titles in an Apple artist lookup answer; null when it isn't one. */
export const appleArtistSongTitles = (response: unknown): string[] | null =>
  resultsOf(response)?.flatMap((result) =>
    isRecord(result) && result.wrapperType === "track" && typeof result.trackName === "string"
      ? [result.trackName]
      : [],
  ) ?? null;
