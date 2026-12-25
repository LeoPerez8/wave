/**
 * Wikidata as a genre source (spec #2805, ticket #2809): one request about an artist brings their
 * genres (P136) and the genres stated on each of their songs. The artist is joined by the Deezer
 * (P2722) or Apple (P2850) artist id of a matched recording, never by a name. Core writes the
 * query, reads the answer, tells which song is the recording and reads Wikidata's names as Wave's
 * labels; the network part is `packages/client/src/genreClassifier.ts`. Wikidata's data is CC0.
 */

import { artistPhotoName } from "./artistPhoto.ts";
import { isBroadGenre } from "./broadGenres.ts";
import { derivedWorkKind, genreArtistOf, isUploaderCredit } from "./genreHintClaims.ts";
import { genreFamily, knownGenreLabel } from "./genreMixes.ts";
import {
  creditedArtistCount,
  exactTitle,
  recordingVersionMarkers,
  type RecordingMatchSide,
} from "./recordingMatch.ts";
import { isSameSpelledArtist, isSameSpelledRecording, latinSpelling } from "./recordingSpelling.ts";
import { sparqlItem, sparqlRows, sparqlValue } from "./wikidataAwards.ts";

/** The catalogues whose artist ids Wikidata holds, the first asked first. */
const CATALOGUES = [
  ["deezer", "P2722"],
  ["apple", "P2850"],
] as const;

/** An artist by their id in a catalogue. */
export interface CatalogueArtist {
  readonly catalogue: "deezer" | "apple";
  readonly id: number;
}

/** The artist a catalogue credits a matched track to. */
export interface MatchedArtist {
  readonly id: number;
  readonly name: string;
}

/** A song Wikidata says the artist performs. */
export interface WikidataSong {
  /** Its names, each once. */
  readonly titles: readonly string[];
  /** The genres stated on it, as Wikidata names them. */
  readonly genres: readonly string[];
  /** How many performers it has: more than a recording credits makes that recording a cover. */
  readonly performers: number;
}

/** What Wikidata said about one artist (`wikidata` source). */
export interface WikidataArtistGenres {
  /** False when Wikidata has nobody, or more than one item, by that id. */
  readonly known: boolean;
  /** The artist's genres, as Wikidata names them. */
  readonly genres: readonly string[];
  readonly songs: readonly WikidataSong[];
}

const NOBODY: WikidataArtistGenres = { known: false, genres: [], songs: [] };

/** Album, EP, studio album, live album and compilation album: their genre isn't a song's. */
const ALBUMS = ["Q482994", "Q169930", "Q208569", "Q209939", "Q222910"];

/** The languages a song's name is read in. */
const TITLE_LANGUAGES = ["en", "mul", "pt", "pt-br", "ko", "ja"];

/**
 * The query for [artist]'s genres and those stated on each of their songs, albums left out. Null
 * for an id that isn't one. The patterns are in the order to run them: left to choose, the service
 * starts from every song and times out.
 */
export const wikidataArtistGenresQuery = (artist: CatalogueArtist): string | null => {
  if (!Number.isSafeInteger(artist.id) || artist.id <= 0) return null;
  const property = CATALOGUES.find(([catalogue]) => catalogue === artist.catalogue)![1];
  // not UI text: a SPARQL query
  return `SELECT ?item ?song (GROUP_CONCAT(DISTINCT ?genreName; SEPARATOR="\\n") AS ?genres) (GROUP_CONCAT(DISTINCT ?title; SEPARATOR="\\n") AS ?titles) (COUNT(DISTINCT ?by) AS ?performers) WHERE {
hint:Query hint:optimizer "None" .
?item wdt:${property} "${artist.id}" .
{ ?item wdt:P136 ?genre . } UNION { ?song wdt:P175 ?item ; wdt:P136 ?genre .
FILTER NOT EXISTS { VALUES ?album { ${ALBUMS.map((id) => `wd:${id}`).join(" ")} } ?song wdt:P31 ?album . }
?song wdt:P175 ?by ; rdfs:label ?title . FILTER(LANG(?title) IN (${TITLE_LANGUAGES.map((tag) => `"${tag}"`).join(", ")})) }
?genre rdfs:label ?genreName . FILTER(LANG(?genreName) IN ("en", "mul"))
} GROUP BY ?item ?song`;
};

/** The lines of a grouped value, each once. */
const lines = (value: string | undefined): string[] => [
  ...new Set((value ?? "").split("\n").flatMap((line) => line.trim() || [])),
];

/** What an answer to `wikidataArtistGenresQuery` says; null when it isn't a SPARQL answer. */
export const wikidataArtistGenres = (answer: unknown): WikidataArtistGenres | null => {
  const rows = sparqlRows(answer);
  if (rows === null) return null;
  const items = new Set(rows.flatMap((row) => sparqlItem(row, "item") ?? []));
  if (items.size !== 1) return NOBODY;
  const genres: string[] = [];
  const songs: WikidataSong[] = [];
  for (const row of rows) {
    const named = lines(sparqlValue(row, "genres"));
    if (sparqlItem(row, "song") === undefined) genres.push(...named);
    else
      songs.push({
        titles: lines(sparqlValue(row, "titles")),
        genres: named,
        performers: Number(sparqlValue(row, "performers")) || 1,
      });
  }
  return { known: true, genres, songs };
};

/** A name as the tables below compare it: lowercase letters and digits alone, no accents. */
const compact = (name: string): string =>
  name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");

/** Wikidata's names for genres Wave labels otherwise, without a last "music". */
const LABELS: ReadonlyMap<string, string> = new Map(
  (
    [
      ["EDM", ["electronic dance"]],
      [
        "Electronic",
        [
          "UK garage",
          "moombahton",
          "Eurodance",
          "jungle",
          "breakcore",
          "electroclash",
          "indietronica",
          "folktronica",
          "vaporwave",
          "chillwave",
          "dark wave",
          "future bounce",
          "Hi-NRG",
          "Brazilian bass",
          "Miami bass",
          "Amapiano",
          "phonk",
        ],
      ],
      [
        "Hip-Hop",
        ["G-funk", "crunk", "hyphy", "grime", "horrorcore", "dirty south", "snap", "bounce"],
      ],
      ["Trap", ["rage"]],
      ["R&B", ["new jack swing", "doo-wop", "urban contemporary", "quiet storm", "crunk&B"]],
      ["Alternative Rock", ["dream pop", "shoegaze"]],
      ["Post-Punk", ["post-punk revival"]],
      ["Rock", ["rockabilly", "neo-psychedelia", "beat"]],
      ["Metal", ["grindcore"]],
      ["Industrial Metal", ["Neue Deutsche Härte"]],
      ["Metalcore", ["electronicore"]],
      ["Rap Metal", ["rapcore"]],
      ["Pop", ["bubblegum", "adult contemporary", "Cantopop"]],
      ["Reggae", ["rocksteady", "lovers rock"]],
      ["Alt-Country", ["alternative country"]],
      ["Latin Music", ["music of Latin America", "tropical", "merengue", "mambo"]],
      ["Rap Latino", ["Latin hip-hop"]],
      // Genres outside the family table, each a family of its own in the Library.
      ["Gospel", ["gospel"]],
      ["Disco", ["disco"]],
      ["Industrial", ["industrial"]],
      ["Afrobeats", ["Afrobeats", "Afrobeat"]],
      ["Flamenco", ["flamenco", "new flamenco"]],
    ] as const
  ).flatMap(([label, names]) => names.map((name) => [compact(name), label] as const)),
);

/** What a subgenre Wave has no label for is ("glam rock" is Rock), by how its name ends. */
const KINDS: readonly (readonly [ending: string, label: string])[] = [
  ["trap", "Trap"],
  ["hiphop", "Hip-Hop"],
  ["rap", "Hip-Hop"],
  ["rock", "Rock"],
  ["metal", "Metal"],
  ["punk", "Punk"],
  ["hardcore", "Hardcore"],
  ["house", "House"],
  ["techno", "Techno"],
  ["trance", "Trance"],
  ["dubstep", "Dubstep"],
  ["ambient", "Ambient"],
  ["disco", "Disco"],
  ["pop", "Pop"],
  ["rb", "R&B"],
  ["soul", "Soul"],
  ["funk", "Funk"],
  ["jazz", "Jazz"],
  ["blues", "Blues"],
  ["folk", "Folk"],
  ["country", "Country"],
  ["reggae", "Reggae"],
  ["samba", "Samba"],
  ["forro", "Forró"],
  ["sertanejo", "Sertanejo"],
];

/** Wave's label for the genre Wikidata calls [name]; null for a name that isn't a music genre Wave has a label for. */
export const wikidataGenreLabel = (name: string): string | null => {
  const bare = name.replace(/\s+music$/iu, "");
  const key = compact(bare);
  return (
    knownGenreLabel(name) ??
    knownGenreLabel(bare) ??
    LABELS.get(key) ??
    KINDS.find(([ending]) => key.endsWith(ending))?.[1] ??
    null
  );
};

/** [names] as Wave's labels, each once. */
export const wikidataGenreLabels = (names: readonly string[]): string[] => [
  ...new Set(names.flatMap((name) => wikidataGenreLabel(name) ?? [])),
];

/**
 * The genre names stated on [recording] among an artist's [songs]: those of the songs that share
 * its title in full (`exactTitle`, or in another script: `isSameSpelledRecording`), its version
 * markers (a live album's too) and its kind of derived work, and that have no performer it leaves
 * out. So a remix, a live version or a cover takes nothing from the original.
 */
export const wikidataStatedGenres = (
  songs: readonly WikidataSong[],
  recording: RecordingMatchSide,
): string[] => {
  if (isUploaderCredit(recording)) return [];
  const title = exactTitle(recording.title, recording.credit);
  if (title === "") return [];
  const markers = recordingVersionMarkers(recording.title, recording.album).join();
  const kind = derivedWorkKind(recording.title);
  const credited = creditedArtistCount(recording);
  // Wikidata gives a title once per language, so only the recording's may hold two scripts.
  const spelled = latinSpelling(recording.title, recording.credit) !== null;
  const isTitle = (name: string): boolean =>
    exactTitle(name, recording.credit) === title
      ? recordingVersionMarkers(name, null).join() === markers && derivedWorkKind(name) === kind
      : spelled &&
        isSameSpelledRecording(
          recording,
          { ...recording, title: name, album: null },
          { exact: true },
        );
  return songs
    .filter((song) => song.performers <= credited && song.titles.some(isTitle))
    .flatMap((song) => song.genres);
};

/** The share of the artist's index rows a style's family needs to support it. */
const STYLE_FAMILY_SHARE = 0.3;

const familyOf = (label: string): string | null => genreFamily(label)?.key ?? null;

/** Whether the artist's songs in the index ([index], a label each) lean to [family]. */
const leansTo = (index: readonly string[], family: string | null): boolean => {
  const kin = index.filter((label) => familyOf(label) === family).length;
  return kin > 0 && kin >= index.length * STYLE_FAMILY_SHARE;
};

/**
 * [styles] (an artist's genres, as Wave's labels) whose family the artist's songs in the Last.fm
 * index ([index], a label each) lean to, or the song's own [tag] is of. The best supported first:
 * by how many of those songs carry the style, then those of both, then of the songs' family. Two
 * songs with the label among many of other families are no support.
 */
export const supportedStyles = (
  styles: readonly string[],
  index: readonly string[],
  tag: readonly string[] = [],
): string[] => {
  const tagged = new Set(tag.map(familyOf));
  return styles
    .map((style, at) => {
      const family = familyOf(style);
      return {
        style,
        at,
        songs: index.filter((label) => compact(label) === compact(style)).length,
        leans: leansTo(index, family) ? 1 : 0,
        tagged: tagged.has(family) ? 1 : 0,
      };
    })
    .filter(({ leans, tagged: own }) => leans + own > 0)
    .sort((a, b) => b.songs - a.songs || b.leans - a.leans || b.tagged - a.tagged || a.at - b.at)
    .map(({ style }) => style);
};

/** The least songs in the index that make a label the artist's style. */
const COMMON_STYLE_SONGS = 2;

/**
 * The precise label most of an artist's songs in the Last.fm index ([index], a label each) carry,
 * among those of a family of the artist's genres on Wikidata ([styles], as Wave's labels) and of
 * the song's own [tag] or, without a tag, one the songs lean to; null without one.
 */
export const commonStyle = (
  index: readonly string[],
  styles: readonly string[],
  tag: readonly string[] = [],
): string | null => {
  const known = new Set(styles.map(familyOf));
  const tagged = new Set(tag.map(familyOf));
  const songs = new Map<string, number>();
  for (const label of index) songs.set(label, (songs.get(label) ?? 0) + 1);
  let common: string | null = null;
  let most = COMMON_STYLE_SONGS - 1;
  for (const [label, count] of songs) {
    if (count <= most || isBroadGenre(label)) continue;
    const family = familyOf(label);
    if (family === null || !known.has(family)) continue;
    if (!(tagged.size === 0 ? leansTo(index, family) : tagged.has(family))) continue;
    common = label;
    most = count;
  }
  return common;
};

/** The name [recording]'s lead artist is known by across the listener's songs; null for an uploader. */
export const genreArtistKey = (recording: RecordingMatchSide): string | null =>
  artistPhotoName(genreArtistOf(recording) ?? "") || null;

/**
 * [matched], the artist a catalogue credits the track that is [recording] to, when that is the
 * recording's lead artist or whole credit ("Simon & Garfunkel"); null for a guest or an
 * uploader's credit.
 */
export const catalogueArtistOf = (
  recording: RecordingMatchSide,
  matched: MatchedArtist | null | undefined,
): MatchedArtist | null => {
  const lead = genreArtistOf(recording);
  if (matched == null || lead === null) return null;
  return isSameSpelledArtist(matched.name, lead) ||
    isSameSpelledArtist(matched.name, recording.credit)
    ? { id: matched.id, name: matched.name }
    : null;
};

/** An artist id proven by the match of some recording, with the catalogue's name for it. */
export interface ProvenArtist extends CatalogueArtist {
  readonly name: string;
}

/**
 * The ids to ask Wikidata about [recording]'s artist by, in order: those its own match proved
 * ([own]) or, without one, those the matches of the listener's other songs by that artist proved
 * ([others]). Two ids of one catalogue there are homonyms, and give none.
 */
export const provenArtistIds = (
  recording: RecordingMatchSide,
  own: readonly ProvenArtist[],
  others: readonly ProvenArtist[],
): CatalogueArtist[] => {
  const key = genreArtistKey(recording);
  if (key === null) return [];
  const proven =
    own.length > 0 ? own : others.filter((artist) => artistPhotoName(artist.name) === key);
  const ids = CATALOGUES.map(([catalogue]) => [
    ...new Set(proven.flatMap((artist) => (artist.catalogue === catalogue ? artist.id : []))),
  ]);
  if (ids.some((found) => found.length > 1)) return [];
  return CATALOGUES.flatMap(([catalogue], at) => ids[at]!.map((id) => ({ catalogue, id })));
};
