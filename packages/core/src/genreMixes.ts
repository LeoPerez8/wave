import { finishSteps, indexSteps, mapSteps, sortSteps } from "./buildSteps.ts";
import type { MixPoolKeep } from "./mixPoolIndex.ts";
import type { Catalogue } from "./catalogueEn.ts";
import { discoverEn } from "./catalogue/discoverEn.ts";
import { catalogSeedKey } from "./candidateCatalog.ts";
/**
 * Genre mixes (docs/spec.md, "Genre mixes"): Home's mixes that each sound
 * like a genre family rather than one band. Core maps the Library's genre
 * tags to families, ranks the families and picks each one's seed artists;
 * the radios, the songs a mix keeps and its Library pool are the mixes'
 * shared rules (`discoverMixes.ts`, `discoverMixLevels.ts`).
 */

import type {
  DiscoverLibrarySong,
  DiscoverMixSeed,
  DiscoverSeedArtist,
  DiscoverSongPlays,
} from "./discoverMixes.ts";
import { genreMixId } from "./discoverMixes.ts";
import {
  libraryGenreProfilesSteps,
  libraryMixProfilesSteps,
  type GenreProfile,
  type GenreProfileOf,
} from "./genreAffinity.ts";
import { artistNeighbourhoodSteps, type ArtistGraph } from "./artistGraph.ts";
import { identityKey } from "./library.ts";
import { freshFirstSteps, type MixRefreshAvoid } from "./mixRefresh.ts";
import { ytArtistQuery } from "./ytArtist.ts";
import { GENRE_HINT_WEIGHT } from "./genreWeights.ts";

/** A genre family: the tags that sound alike, under one name. */
export interface GenreFamily {
  /** Tells the family apart from the others. */
  readonly key: string;
  /** Its name, as a mix's title reads it ("Metal"); an unknown tag's, as typed. */
  readonly name: string;
}

/**
 * The curated families, each with the tags that belong to it (its own name
 * belongs too). Tags are compared without case, spaces or punctuation, so
 * "Hip Hop", "hip-hop" and "HipHop" are one tag.
 */
const FAMILIES: readonly (readonly [name: string, tags: readonly string[]])[] = [
  [
    "Metal",
    [
      "Metalcore",
      "Deathcore",
      "Post-Hardcore",
      "Hardcore",
      "Alternative Metal",
      "Nu Metal",
      "Rap Metal",
      "Funk Metal",
      "Heavy Metal",
      "Death Metal",
      "Melodic Death Metal",
      "Black Metal",
      "Thrash Metal",
      "Progressive Metal",
      "Power Metal",
      "Doom Metal",
      "Groove Metal",
      "Industrial Metal",
      "Symphonic Metal",
      "Sludge Metal",
      "Post-Metal",
      "Djent",
      "Mathcore",
      "Screamo",
      "Gothic Metal",
      "Grindcore",
    ],
  ],
  [
    "Rock",
    [
      "Alternative",
      "Alternativo",
      "New Wave",
      "Alternative Rock",
      "Indie",
      "Indie Rock",
      "Hard Rock",
      "Rap Rock",
      "Classic Rock",
      "Progressive Rock",
      "Prog Rock",
      "Post-Rock",
      "Art Rock",
      "Garage Rock",
      "Psychedelic Rock",
      "Stoner Rock",
      "Soft Rock",
      "Pop Rock",
      "Grunge",
      "Britpop",
      "Emo",
      "Rock & Roll",
      "Rock and Roll",
      "Rock n Roll",
      "Rock e Roll",
      "Rockabilly",
      "Rock Progressivo",
      "Gothic Rock",
      "Rock Gótico",
    ],
  ],
  ["Punk", ["Punk Rock", "Pop Punk", "Skate Punk", "Post-Punk", "Hardcore Punk"]],
  [
    "Hip-Hop",
    [
      "Hip Hop",
      "Rap",
      "Rap/Hip Hop",
      "Hip-Hop/Rap",
      "Trap",
      "Gangsta Rap",
      "Drill",
      "Boom Bap",
      "Cloud Rap",
      "Emo Rap",
      "Underground Hip Hop",
      "Conscious Hip Hop",
      "Underground Rap",
      "Alternative Rap",
      "Rap Alternativo",
      "Hardcore Rap",
      "Old School Rap",
      "Dirty South",
    ],
  ],
  [
    "Pop",
    [
      "Dance Pop",
      "Synthpop",
      "Electropop",
      "Indie Pop",
      "Art Pop",
      "Teen Pop",
      "Power Pop",
      "K-Pop",
      "J-Pop",
      "Pop Internacional",
      "Pop Adolescente",
    ],
  ],
  [
    "Electronic",
    [
      "Electronica",
      "Eletrônica",
      "EDM",
      "Dance",
      "House",
      "Deep House",
      "Techno",
      "Trance",
      "Dubstep",
      "Drum and Bass",
      "Drum & Bass",
      "DnB",
      "Ambient",
      "Ambiente",
      "IDM",
      "Electro",
      "Future Bass",
      "Synthwave",
      "Trip Hop",
      "Downtempo",
      "Breakbeat",
      "Break",
      "Hardstyle",
      "Dark Ambient",
      "Drum'n'Bass",
      "Jungle",
      "Afro House",
    ],
  ],
  [
    "R&B",
    [
      "RnB",
      "Rhythm and Blues",
      "Contemporary R&B",
      "R&B Contemporâneo",
      "Soul",
      "Neo Soul",
      "Funk",
      "Motown",
      "Soul & Funk",
      "Contemporary Soul",
      "Soul Contemporâneo",
    ],
  ],
  [
    discoverEn.brazilianFunk,
    [
      "Funk Carioca",
      "Funk Brasileiro",
      "Baile Funk",
      "Favela Funk",
      "Funk Mandelão",
      "Funk Ostentação",
      "Funk Paulista",
      "Funk Consciente",
      "Brega Funk",
      "Funk Automotivo",
      "Funk de BH",
      "Funk Proibidão",
      "Funk Melody",
      "Brazilian Phonk",
      "Trapfunk",
    ],
  ],
  [discoverEn.mpb, ["Música Popular Brasileira", "Nova MPB", "Tropicália"]],
  [
    discoverEn.sambaPagode,
    [
      "Samba",
      "Pagode",
      "Samba/Pagode",
      "Samba-Enredo",
      "Samba de Raiz",
      "Partido Alto",
      "Pagode Romântico",
      "Pagodão",
    ],
  ],
  [
    discoverEn.sertanejo,
    ["Sertanejo Universitário", "Sertanejo Raiz", "Música Sertaneja", "Modão", "Feminejo"],
  ],
  [
    discoverEn.forroAxe,
    [
      "Forró",
      "Axé",
      "Axé/Forró",
      "Axé Music",
      "Piseiro",
      "Pisadinha",
      "Xote",
      "Baião",
      "Forró Universitário",
    ],
  ],
  [
    "Jazz",
    [
      "Smooth Jazz",
      "Bebop",
      "Swing",
      "Jazz Fusion",
      "Acid Jazz",
      "Big Band",
      "Bossa Nova",
      "Jazz Contemporâneo",
      "Jazz Vocal",
    ],
  ],
  [
    "Classical",
    [
      "Baroque",
      "Opera",
      "Ópera",
      "Orchestral",
      "Chamber Music",
      "Contemporary Classical",
      "Neoclassical",
      "Clássica",
      "Música Clássica",
      "Música Orquestral",
    ],
  ],
  [
    "Country",
    [
      "Alt-Country",
      "Americana",
      "Bluegrass",
      "Country Pop",
      "Country Tradicional",
      "Country Alternativo",
    ],
  ],
  [
    "Folk",
    [
      "Indie Folk",
      "Folk Rock",
      "Singer-Songwriter",
      "Singer/Songwriter",
      "Singer & Songwriter",
      "Cantores/Compositores",
      "Acoustic",
      "Folk Alternativo",
      "Folk Contemporâneo",
      "Folk Tradicional",
    ],
  ],
  [
    "Reggae",
    ["Dancehall", "Modern Dancehall", "Ragga", "Dub", "Ska", "Roots Reggae", "Reggae Raiz"],
  ],
  [
    "Latin",
    [
      "Reggaeton",
      "Latin Pop",
      "Pop Latino",
      "Pop em Espanhol",
      "Salsa",
      "Bachata",
      "Cumbia",
      "Latin Music",
      "Música Latina",
      "Música Latina Urbana",
      "Rap Latino",
      "Salsa e Tropical",
      "Regional Mexicano",
    ],
  ],
  ["Blues", ["Blues Rock", "Delta Blues", "Electric Blues", "Blues Contemporâneo"]],
  [
    "Soundtrack",
    [
      "Score",
      "Film Score",
      "Original Soundtrack",
      "OST",
      "Video Game Music",
      "Films/Games",
      "Filmes/Games",
      "Filmes",
      "Games",
      "Trilha Sonora",
      "Trilha Sonora de TV",
      "Trilhas de Filmes",
      "Trilha Sonora Original",
      "Trilhas Sonoras Originais",
      "Trilhas Sonoras de TV",
      "Videogame",
    ],
  ],
];

/** A tag as the table compares it: lowercase letters and digits alone. */
const compact = (tag: string): string =>
  tag
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
/** What a tag is told apart by: the same for "Hip Hop", "hip-hop" and "HipHop". */
export const genreTagKey = compact;

const BY_TAG: ReadonlyMap<string, GenreFamily> = new Map(
  FAMILIES.flatMap(([name, tags]) => {
    const family = { key: compact(name), name };
    return [name, ...tags].flatMap((tag) => {
      const key = compact(tag);
      const unaccented = key.normalize("NFD").replace(/\p{M}/gu, "");
      return key === unaccented
        ? [[key, family]]
        : [
            [key, family],
            [unaccented, family],
          ];
    });
  }),
);

/** Core's curated families, in the table's order: a tag outside them is a family of its own. */
export const GENRE_FAMILIES: readonly GenreFamily[] = [
  ...new Map([...BY_TAG.values()].map((family) => [family.key, family] as const)).values(),
];

export function genreTagParts(tag: string): string[] {
  if (!/[;/]/.test(tag) || BY_TAG.has(compact(tag))) return [tag];
  return tag.split(";").flatMap((value) => {
    // Deezer assigns this single tag to both Brazilian rap and funk albums.
    const deezerRapFunk = /^rap\s*\/\s*funk\s+brasileiro$/i.test(value.trim());
    return deezerRapFunk || BY_TAG.has(compact(value)) ? [value] : value.split("/");
  });
}

const BRAZILIAN_FUNK = BY_TAG.get("brazilianfunk")!;
/** The Brazilian funk family: its key and canonical name, for rules that name it. */
export const BRAZILIAN_FUNK_FAMILY: GenreFamily = BRAZILIAN_FUNK;
const HIP_HOP = BY_TAG.get("hiphop")!;

const AMBIGUOUS_FUNK: ReadonlySet<string> = new Set(["Soul & Funk", "Funk"].map(compact));

/**
 * Whether [tag] is a name the stores give Brazilian funk among other music: Deezer's "Soul & Funk"
 * and Apple's "Funk". The table reads them as R&B. A name that is Brazilian funk outright ("Baile
 * Funk", "Funk Carioca") isn't one.
 */
export const isAmbiguousFunk = (tag: string): boolean => AMBIGUOUS_FUNK.has(compact(tag));

/** The name Wave files sleep noise under. Not "Noise", which is a listener's tag for noise rock. */
const SLEEP_NOISE = "Sleep Noise";

/**
 * The category of sleep noise (`isNoiseRecording`, #2811), shown as Noise (`genreFamilyName`). It
 * isn't one of `GENRE_FAMILIES`, so no source's label becomes it, and what Wave picks leaves it out
 * unless it starts from it (`keptOutAsNoise`).
 */
export const NOISE_FAMILY: GenreFamily = { key: compact(SLEEP_NOISE), name: SLEEP_NOISE };

/**
 * Deezer's album genre `Rap/Funk Brasileiro` (472), which it gives Brazilian funk and rap
 * albums alike: it names no family of its own, and reads as its artist's (`rapFunkFamily`).
 */
const RAP_FUNK = "rapfunkbrasileiro";

/** Which of Brazilian funk and rap [profile] leans to (the larger share); null on a tie or neither. */
export const rapFunkLean = (profile: GenreProfile | null | undefined): GenreFamily | null => {
  const funk = profile?.get(BRAZILIAN_FUNK.key) ?? 0;
  const rap = profile?.get(HIP_HOP.key) ?? 0;
  return funk > rap ? BRAZILIAN_FUNK : rap > funk ? HIP_HOP : null;
};

/** The families whose names come from the catalogue, by their canonical (English) name. */
const CATALOGUE_FAMILIES: ReadonlyMap<
  string,
  "alternative" | "brazilianFunk" | "mpb" | "sambaPagode" | "sertanejo" | "forroAxe" | "noise"
> = new Map([
  ...(["brazilianFunk", "mpb", "sambaPagode", "sertanejo", "forroAxe"] as const).map(
    (key) => [discoverEn[key], key] as const,
  ),
  [discoverEn.alternative, "alternative"],
  [NOISE_FAMILY.name, "noise"],
]);

/** A canonical family name as the listener sees it. */
export const genreFamilyName = (name: string, strings: Catalogue): string => {
  const key = CATALOGUE_FAMILIES.get(name);
  return key === undefined ? name : strings.discover[key];
};

export interface GenreFamilyContext {
  /** The artists credited on the song. */
  readonly artists: readonly string[];
  /** Profiles made from tags, without inferring a family's presence from the graph. */
  readonly profileOf: GenreProfileOf;
  readonly graph?: ArtistGraph | null;
}

const isBrazilianFunkArtist = (
  artist: string,
  { graph, profileOf }: Pick<GenreFamilyContext, "graph" | "profileOf">,
): boolean => {
  if ((profileOf(artist)?.get(BRAZILIAN_FUNK.key) ?? 0) > 0) return true;
  if (graph == null) return false;
  const key = catalogSeedKey(artist);
  if (key === null) return false;
  let known = 0;
  let brazilianFunk = 0;
  for (const neighbour of graph.edges.get(key)?.keys() ?? []) {
    if (neighbour === key) continue;
    const profile = profileOf(graph.names.get(neighbour) ?? neighbour);
    if (!profile?.size) continue;
    known++;
    if ((profile.get(BRAZILIAN_FUNK.key) ?? 0) > 0) brazilianFunk++;
  }
  return brazilianFunk * 2 > known;
};

/**
 * What `Rap/Funk Brasileiro` is for [artist]: the family of Brazilian funk and rap their own
 * tags lean to (`rapFunkLean`), else the one a strict majority of their known direct neighbours
 * lean to; null (unknown) otherwise.
 */
const rapFunkArtistFamily = (
  artist: string,
  { graph, profileOf }: Pick<GenreFamilyContext, "graph" | "profileOf">,
): GenreFamily | null => {
  const own = rapFunkLean(profileOf(artist));
  if (own !== null || graph == null) return own;
  const key = catalogSeedKey(artist);
  if (key === null) return null;
  let known = 0;
  let funk = 0;
  let rap = 0;
  for (const neighbour of graph.edges.get(key)?.keys() ?? []) {
    if (neighbour === key) continue;
    const profile = profileOf(graph.names.get(neighbour) ?? neighbour);
    if (!profile?.size) continue;
    known++;
    const lean = rapFunkLean(profile);
    if (lean === BRAZILIAN_FUNK) funk++;
    else if (lean === HIP_HOP) rap++;
  }
  return funk * 2 > known ? BRAZILIAN_FUNK : rap * 2 > known ? HIP_HOP : null;
};

/** `rapFunkArtistFamily` for a song's [artists]: the one family they agree on, else null. */
const rapFunkFamily = <A>(
  artists: readonly A[],
  of: (artist: A) => GenreFamily | null,
): GenreFamily | null => {
  const families = new Set(artists.map(of).filter((family) => family !== null));
  return families.size === 1 ? [...families][0]! : null;
};

/** A genre style: the tags of a family that sound alike, under one name. */
export interface GenreStyle {
  /** Tells the style apart from the others (the compacted name). */
  readonly key: string;
  /** Its name, as the level card and the docs say it ("Heavy"). */
  readonly name: string;
}

/**
 * The styles of the families that split (docs/spec.md, Glossary: style):
 * each with its tags. A family not split here keeps one style of
 * its own (`genreStyle`); Rock's and Metal's generic tags have none.
 */
const STYLES: readonly (readonly [name: string, tags: readonly string[]])[] = [
  [
    "Heavy",
    [
      "Heavy Metal",
      "Nu Metal",
      "Alternative Metal",
      "Rap Metal",
      "Rap Rock",
      "Funk Metal",
      "Groove Metal",
      "Industrial Metal",
    ],
  ],
  [
    "Extreme metal",
    [
      "Death Metal",
      "Melodic Death Metal",
      "Black Metal",
      "Thrash Metal",
      "Doom Metal",
      "Sludge Metal",
      "Post-Metal",
      "Power Metal",
      "Symphonic Metal",
      "Progressive Metal",
      "Djent",
    ],
  ],
  [
    "Metalcore / post-hardcore",
    ["Metalcore", "Deathcore", "Mathcore", "Post-Hardcore", "Hardcore", "Screamo", "Emo"],
  ],
  ["Hard rock / grunge", ["Hard Rock", "Grunge", "Stoner Rock", "Garage Rock"]],
  ["Alternative / indie", ["Alternative Rock", "Indie Rock", "Britpop", "Post-Rock"]],
  [
    "Soft / acoustic",
    [
      "Soft Rock",
      "Pop Rock",
      "Acoustic",
      "Folk Rock",
      "Singer-Songwriter",
      "Singer/Songwriter",
      "Singer & Songwriter",
      "Cantores/Compositores",
      "Indie Folk",
    ],
  ],
  [
    "Classic / prog / psych",
    ["Classic Rock", "Progressive Rock", "Prog Rock", "Art Rock", "Psychedelic Rock"],
  ],
];

/** Newly retained specific labels; unlike the curated splits above, these don't split a family. */
const EXTRA_STYLES: readonly (readonly [name: string, tags: readonly string[]])[] = [
  ["House", ["House"]],
  ["Deep House", ["Deep House"]],
  ["Techno", ["Techno"]],
  ["Trap", ["Trap"]],
  ["Funk Mandelão", ["Funk Mandelão"]],
  ["Pagode", ["Pagode"]],
  ["Forró", ["Forró"]],
  ["Reggaeton", ["Reggaeton"]],
  ["K-pop", ["K-Pop"]],
  ["Latin Rap", ["Latin Rap", "Rap Latino"]],
  ["J-Pop", ["J-Pop"]],
  ["Indie Pop", ["Indie Pop"]],
  ["New Wave", ["New Wave"]],
  ["Contemporary Soul", ["Contemporary Soul", "Soul contemporâneo"]],
];

const styleIndex = (styles: typeof EXTRA_STYLES): ReadonlyMap<string, GenreStyle> =>
  new Map(
    styles.flatMap(([name, tags]) => {
      const style = { key: compact(name), name };
      return tags.map((tag) => [compact(tag), style] as const);
    }),
  );

/** Only catalogued keys may appear in uploaded queue diagnostics. */
const logKeys = new Set([
  ...GENRE_FAMILIES.map(({ key }) => key),
  NOISE_FAMILY.key,
  ...[...STYLES, ...EXTRA_STYLES].map(([name]) => compact(name)),
]);
export const loggedGenreKey = (key: string | null | undefined): string =>
  key == null || key === "unknown" ? "unknown" : logKeys.has(key) ? key : "other";

const ORIGINAL_STYLES = styleIndex(STYLES);
const BY_STYLE = styleIndex([...STYLES, ...EXTRA_STYLES]);

/** Only a name in Wave's tables can become a file tag from an external claim. */
const knownLabels = new Map(
  FAMILIES.flatMap(([name, tags]) => [name, ...tags].map((tag) => [compact(tag), tag] as const)),
);
export const knownGenreLabel = (tag: string): string | null =>
  knownLabels.get(compact(tag)) ?? null;

/** The families with a style split of their own (`STYLES`'s tags). */
const SPLIT_FAMILIES: ReadonlySet<string> = new Set(
  STYLES.flatMap(([, tags]) => tags.map(compact)).flatMap((key) => BY_TAG.get(key)?.key ?? []),
);

const genreFamilyForKey = (tag: string, key: string): GenreFamily | null => {
  if (key === "") return null;
  if (key === NOISE_FAMILY.key) return NOISE_FAMILY;
  return BY_TAG.get(key) ?? { key, name: tag.trim().replace(/\s+/g, " ") };
};

/**
 * The family a genre [tag] belongs to (matched without case, spaces or
 * punctuation), from Core's curated table; an unknown tag is its own family,
 * named as typed. Null for no tag.
 */
export const genreFamily = (tag: string, context?: GenreFamilyContext): GenreFamily | null => {
  const key = compact(tag);
  if (key === RAP_FUNK)
    return context
      ? rapFunkFamily(context.artists, (artist) => rapFunkArtistFamily(artist, context))
      : null;
  if (key === "funk" && context?.artists.some((artist) => isBrazilianFunkArtist(artist, context)))
    return BRAZILIAN_FUNK;
  return genreFamilyForKey(tag, key);
};

/** The family Genre mixes assigns to [artist], from its profile or direct graph neighbours. */
export const genreFamilyOfArtist = (
  artist: string,
  graph: ArtistGraph | null,
  profileOf: GenreProfileOf,
): GenreFamily | null =>
  finishSteps(
    artistFamilySteps(
      { id: 0, name: artist },
      { artists: [], songs: [], graph, profileOf },
      profileOf,
      new Map(),
    ),
  );

/**
 * The style a genre [tag] belongs to, or null when it has none: a generic
 * tag (a family's own name, "Rock", "Alternative", "Pop") or an unknown one.
 * A tag of a split family is in its listed style (`STYLES`), or none; a tag
 * of a family not split keeps one style of its own, the family's.
 */
export const genreStyle = (tag: string): GenreStyle | null => {
  const key = compact(tag);
  const style = ORIGINAL_STYLES.get(key);
  if (style !== undefined) return style;
  const family = BY_TAG.get(key);
  if (family === undefined || family.key === key || SPLIT_FAMILIES.has(family.key)) return null;
  return family;
};

type SongGenres = Pick<DiscoverLibrarySong, "genre" | "genres" | "besideGenre">;

/**
 * The genres [song] counts in: its tag's values, after the confirmed genre beside them, or that
 * genre alone when the tag is a wrong one Wave wrote (`BesideGenre`). An ambiguous funk name
 * (`isAmbiguousFunk`) is Brazilian funk when the genre beside it is, even a probable one (#2841).
 */
const ownGenres = ({ genre, genres, besideGenre }: SongGenres): readonly string[] => {
  const values = genres?.length ? genres : [genre ?? ""];
  if (besideGenre == null) return values;
  const tagged =
    genreFamily(besideGenre.genre) === BRAZILIAN_FUNK
      ? values
          .flatMap(genreTagParts)
          .map((part) => (isAmbiguousFunk(part) ? BRAZILIAN_FUNK.name : part))
      : values;
  if (!besideGenre.confirmed) return tagged;
  return besideGenre.replacesTag ? [besideGenre.genre] : [besideGenre.genre, ...tagged];
};

/** Every explicit style on a song, in genre-tag order, with repeats removed. */
export const songStyles = (song: SongGenres): string[] => {
  const values = ownGenres(song);
  const styles = new Set<string>();
  for (const value of values) {
    for (const part of genreTagParts(value)) {
      const style = BY_STYLE.get(compact(part));
      if (style) styles.add(style.key);
    }
  }
  return [...styles];
};

/** Keep the original scalar mapping for saved sessions and existing ranking. */
export const songStyle = (song: SongGenres): string | null => {
  const values = ownGenres(song);
  for (const value of values) {
    for (const part of genreTagParts(value)) {
      const style = genreStyle(part);
      if (style) return style.key;
    }
  }
  return null;
};

/** The style most of [styles] are (the first met on a tie), ignoring the null ones; null when none is. */
export const commonStyle = (styles: readonly (string | null)[]): string | null => {
  const counts = new Map<string, number>();
  for (const style of styles) if (style) counts.set(style, (counts.get(style) ?? 0) + 1);
  let common: string | null = null;
  let most = 0;
  for (const [style, count] of counts)
    if (count > most) {
      common = style;
      most = count;
    }
  return common;
};

/** How many Genre mixes Home shows at most. */
export const GENRE_MIX_COUNT = 4;

/** How many Library songs a family needs to have a mix. */
const FAMILY_FEWEST = 5;

/**
 * What a family's song count may fall short of [FAMILY_FEWEST] by and still
 * count: songs in several families add shares (1/3, 1/7…) that don't add up
 * to a whole number exactly in floating point.
 */
const SHARES_ROUNDING = 1e-9;

/** How many of a family's artists a mix grows from at most. */
const SEED_ARTISTS = 3;

/** What Genre mixes are picked from: the Library. */
export interface GenreMixLibrary {
  readonly artists: readonly DiscoverSeedArtist[];
  readonly songs: readonly DiscoverLibrarySong[];
  /** The Library songs' all-time counted plays (songs not listed have none). */
  readonly plays?: readonly DiscoverSongPlays[];
  /** Last completed graph; absent while its first derivation warms. */
  readonly graph?: ArtistGraph | null;
  /** Already-known profiles only; never derives or requests data. */
  readonly profileOf?: GenreProfileOf;
  /**
   * Where the mix inputs keep the familiar shares' index of these rows and
   * the known non-D songs (`mixPoolKeep`); one made of other rows is ignored.
   */
  readonly pool?: MixPoolKeep;
}

/**
 * The families a Library song counts in, each once: those of every value of
 * its genre tag, a value joined with ";" or "/" ("Metalcore; Rock") counting
 * as each of its parts unless the table knows it whole ("Rap/Hip Hop").
 */
export const songFamilies = (song: SongGenres, context?: GenreFamilyContext): GenreFamily[] =>
  taggedSongFamilies(
    song,
    context && {
      brazilianFunk: () => genreFamily("Funk", context) === BRAZILIAN_FUNK,
      rapFunk: () => genreFamily(RAP_FUNK, context),
    },
  );

/** Whether a song counts as sleep noise (its first genre is `NOISE_FAMILY`), which Wave's own picks leave out. */
export const isNoiseSong = (song: SongGenres): boolean =>
  songFamilies(song)[0]?.key === NOISE_FAMILY.key;

/**
 * The families a Library song is only hinted in, each once and none of its own: its genre hints'
 * (`DiscoverLibrarySong.genreHints`) while it has no family of its own, which always wins over
 * them, and a probable genre's beside its broad tag (`BesideGenre`), which adds to the tag.
 */
export const songHintFamilies = (
  song: SongGenres & Pick<DiscoverLibrarySong, "genreHints">,
): GenreFamily[] => {
  const probable =
    song.besideGenre != null && !song.besideGenre.confirmed ? [song.besideGenre.genre] : [];
  if (probable.length === 0 && !song.genreHints?.length) return [];
  const own = songFamilies(song);
  const hints = own.length > 0 ? probable : [...probable, ...(song.genreHints ?? [])];
  return hints.length === 0
    ? []
    : songFamilies({ genres: hints }).filter((family) => !own.some((of) => of.key === family.key));
};

/**
 * `songFamilies` for a song whose artist's own tags lean to [lean] (`rapFunkLean`): how
 * `genreProfile` reads `Rap/Funk Brasileiro` among an artist's other songs.
 */
export const songFamiliesLeaning = (song: SongGenres, lean: GenreFamily | null): GenreFamily[] =>
  taggedSongFamilies(song, { brazilianFunk: () => false, rapFunk: () => lean });

/** What a song's artists say of its ambiguous tags: bare Funk, and Rap/Funk Brasileiro. */
interface ArtistEvidence {
  /** Bare Funk is Brazilian funk, not R&B. */
  readonly brazilianFunk: () => boolean;
  /** Rap/Funk Brasileiro's family, or null when it's unknown. */
  readonly rapFunk: () => GenreFamily | null;
}

/**
 * The generic Alternative tag as a family of its own: Stats, Recaps and Library › Genres show it
 * apart from Rock. What picks songs keeps it in Rock (`genreFamily`).
 */
export const ALTERNATIVE_FAMILY: GenreFamily = {
  key: "alternative",
  name: discoverEn.alternative,
};

/** Whether [key], a `genreTagKey`, is the generic Alternative tag, not a style such as Alternative Rock. */
export const isAlternativeKey = (key: string): boolean =>
  key === ALTERNATIVE_FAMILY.key || key === "alternativo";

/** Stats and Recaps separate generic Alternative tags before deduplicating families. */
export const statsSongFamilies = (song: SongGenres): GenreFamily[] =>
  taggedSongFamilies(song, undefined, (tag, key) =>
    isAlternativeKey(key) ? ALTERNATIVE_FAMILY : genreFamilyForKey(tag, key),
  );

function taggedSongFamilies(
  song: SongGenres,
  evidence?: ArtistEvidence,
  familyForTag = genreFamilyForKey,
): GenreFamily[] {
  const families = new Map<string, GenreFamily>();
  const values = ownGenres(song);
  let rapFunk = false;
  for (const value of values) {
    for (const part of genreTagParts(value)) {
      const tagKey = compact(part);
      if (tagKey === RAP_FUNK) {
        rapFunk = true;
        continue;
      }
      const family = familyForTag(part, tagKey);
      if (family === null) continue;
      // Keep bare Funk separate from explicit R&B tags until all tags have been read.
      const key = tagKey === "funk" ? tagKey : family.key;
      if (!families.has(key)) families.set(key, family);
    }
  }
  // The song's own funk or rap tag already says which it is.
  if (rapFunk && !families.has(BRAZILIAN_FUNK.key) && !families.has(HIP_HOP.key)) {
    const family = evidence?.rapFunk() ?? null;
    if (family !== null) families.set(family.key, family);
  }
  if (!families.has("funk")) return [...families.values()];
  if (families.has(BRAZILIAN_FUNK.key) || evidence?.brazilianFunk())
    families.set("funk", BRAZILIAN_FUNK);
  return [...new Set(families.values())];
}

/** The same genre classification for Library seeds and familiar songs. */
function librarySongFamilies(
  library: GenreMixLibrary,
  artists: ReadonlyMap<number, DiscoverSeedArtist>,
  profileOf: GenreProfileOf,
): (song: DiscoverLibrarySong) => GenreFamily[] {
  const evidence = new Map<number, boolean>();
  const rapFunk = new Map<number, GenreFamily | null>();
  const context = { graph: library.graph ?? null, profileOf };
  return (song) =>
    taggedSongFamilies(song, {
      brazilianFunk: () =>
        song.artistIds.some((id) => {
          if (!evidence.has(id)) {
            const artist = artists.get(id);
            evidence.set(id, artist !== undefined && isBrazilianFunkArtist(artist.name, context));
          }
          return evidence.get(id);
        }),
      rapFunk: () =>
        rapFunkFamily(song.artistIds, (id) => {
          if (!rapFunk.has(id)) {
            const artist = artists.get(id);
            rapFunk.set(
              id,
              artist === undefined ? null : rapFunkArtistFamily(artist.name, context),
            );
          }
          return rapFunk.get(id) ?? null;
        }),
    });
}

/** Whether a tagged Library song is of the family named by a mix's seed. */
export function* genreMixLibraryFilterSteps(
  family: string,
  library: GenreMixLibrary,
): Generator<void, (song: DiscoverLibrarySong) => boolean> {
  const key = genreFamily(family)?.key;
  // A song hinted in the family joins it; a hint never takes one out.
  const hinted = (song: DiscoverLibrarySong) => songHintFamilies(song).some((of) => of.key === key);
  if (key !== BRAZILIAN_FUNK.key && key !== "rb" && key !== HIP_HOP.key)
    return (song) =>
      key !== undefined && (songFamilies(song).some((of) => of.key === key) || hinted(song));
  const artists = yield* indexSteps(library.artists, (artist) => [artist.id, artist] as const);
  const profileOf = library.profileOf ?? (yield* libraryGenreProfilesSteps(library));
  const familiesOf = librarySongFamilies(library, artists, profileOf);
  return (song) => familiesOf(song).some((of) => of.key === key) || hinted(song);
}

interface FamilyArtist {
  readonly artist: DiscoverSeedArtist;
  plays: number;
  songs: number;
}

interface RankedFamily {
  readonly family: GenreFamily;
  plays: number;
  songs: number;
  /** Its artists, by id, in the order the Library's songs first name them. */
  readonly artists: Map<number, FamilyArtist>;
}

/** Known profiles win; otherwise direct neighbours vote with closeness and family share. */
function* artistFamilySteps(
  artist: DiscoverSeedArtist,
  library: GenreMixLibrary,
  profileOf: GenreProfileOf,
  names: ReadonlyMap<string, GenreFamily>,
): Generator<void, GenreFamily | null> {
  const own = profileOf(artist.name);
  const weights = new Map<string, number>();
  if (own?.size) {
    for (const [key, share] of own) weights.set(key, share);
  } else if (library.graph != null) {
    for (const neighbour of yield* artistNeighbourhoodSteps(library.graph, [artist.name], {
      hops: 1,
    })) {
      for (const [key, share] of profileOf(neighbour.name) ?? []) {
        weights.set(key, (weights.get(key) ?? 0) + neighbour.closeness * share);
        yield;
      }
    }
  }
  let best: string | null = null;
  let most = 0;
  for (const [key, weight] of weights) {
    if (weight > most) {
      best = key;
      most = weight;
    }
    yield;
  }
  return best === null ? null : (names.get(best) ?? genreFamily(best));
}

/**
 * The Library's genre families (`genreFamily`), each with its songs' counted
 * plays, its song count and its artists' plays and songs in it. A song in
 * several families adds an equal share of itself and its plays to each.
 */

function* libraryFamiliesSteps(library: GenreMixLibrary): Generator<void, RankedFamily[]> {
  const plays = yield* indexSteps(
    library.plays ?? [],
    (entry) => [entry.id, entry.countedPlays] as const,
  );
  const artists = yield* indexSteps(library.artists, (artist) => [artist.id, artist] as const);
  const families = new Map<string, RankedFamily>();
  const names = new Map<string, GenreFamily>();
  for (const song of library.songs) {
    for (const family of songFamilies(song))
      if (!names.has(family.key)) names.set(family.key, family);
    yield;
  }
  const { profileOf: ownProfile } = yield* libraryMixProfilesSteps(library);
  const profileOf: GenreProfileOf = (name) => ownProfile(name) ?? library.profileOf?.(name);
  const familiesOf = librarySongFamilies(library, artists, profileOf);
  // Inherited families never become evidence for another unknown artist.
  const assigned = new Map<number, GenreFamily | null>();
  for (const song of library.songs) {
    yield;
    let ofSong = familiesOf(song);
    if (ofSong.length === 0) {
      const inherited = new Map<string, GenreFamily>();
      for (const id of song.artistIds) {
        const artist = artists.get(id);
        if (artist === undefined) continue;
        if (!assigned.has(id))
          assigned.set(id, yield* artistFamilySteps(artist, library, profileOf, names));
        const family = assigned.get(id);
        if (family != null) inherited.set(family.key, family);
        yield;
      }
      ofSong = [...inherited.values()];
    }
    // A hinted song counts in its hints' families too, at reduced weight; never in fewer.
    const hinted = songHintFamilies(song).filter(
      (family) => !ofSong.some((of) => of.key === family.key),
    );
    const songPlays = plays.get(song.id) ?? 0;
    const shares = [
      ...ofSong.map((family) => [family, 1 / ofSong.length] as const),
      ...hinted.map((family) => [family, GENRE_HINT_WEIGHT / hinted.length] as const),
    ];
    for (const [family, share] of shares) {
      const entry = families.get(family.key) ?? { family, plays: 0, songs: 0, artists: new Map() };
      families.set(family.key, entry);
      entry.plays += songPlays * share;
      entry.songs += share;
      for (const id of song.artistIds) {
        yield;
        const artist = artists.get(id);
        if (artist === undefined) continue;
        const inFamily = entry.artists.get(id) ?? { artist, plays: 0, songs: 0 };
        entry.artists.set(id, inFamily);
        inFamily.plays += songPlays * share;
        inFamily.songs += share;
      }
    }
  }
  return yield* mapSteps(families.values(), (family) => family);
}

/** Artists in play order; refreshes prefer unseen artists, then the least recently shown. */
function* seedArtistsSteps(
  family: RankedFamily,
  avoid: MixRefreshAvoid | undefined,
  limit = SEED_ARTISTS,
): Generator<void, DiscoverSeedArtist[]> {
  const ranked = yield* sortSteps(
    yield* seedableArtistsSteps(family),
    (a, b) => b.plays - a.plays || b.songs - a.songs,
  );
  const { fresh, shown } = yield* freshFirstSteps(
    ranked,
    avoid === undefined ? null : ({ artist }) => avoid.artists.get(identityKey(artist.name)),
  );
  return [...fresh, ...shown]
    .slice(0, limit)
    .map(({ artist }) => ({ id: artist.id, name: artist.name }));
}

/** [family]'s artists whose names are an artist's. */
function* seedableArtistsSteps(family: RankedFamily): Generator<void, FamilyArtist[]> {
  const eligible: FamilyArtist[] = [];
  for (const entry of family.artists.values()) {
    if (ytArtistQuery(entry.artist.name) !== null) eligible.push(entry);
    yield;
  }
  return eligible;
}

/**
 * Genre mixes' seeds, four at most, one per genre family: the families with
 * five or more Library songs, most played first (their songs' counted
 * plays), then those with more songs. Each grows from its three most played
 * artists (`seedArtists`); a family with none that may seed has no mix.
 * Every seed is from "plays" once any Library song has counted plays (the
 * ranking used them), else from "library".
 *
 * A refresh ([avoid], `mixRefreshAvoid`) keeps the families while there are
 * four at most, growing them from other artists; with more, it brings in the
 * families the section didn't show today first, then those it did, the
 * least recently shown first. The mixes stay in the families' order. Noise
 * (`NOISE_FAMILY`) has no mix.
 */
export const genreMixSeeds = (
  library: GenreMixLibrary,
  avoid?: MixRefreshAvoid,
): DiscoverMixSeed[] => finishSteps(genreMixSeedsSteps(library, avoid));

/** Each family's candidate seed, using Genre mixes' artist ranking, plus its eligible artists for DJ. */
export interface GenreMixDjCandidate {
  readonly seed: DiscoverMixSeed;
  readonly artists: readonly DiscoverSeedArtist[];
}

export const genreMixDjCandidates = (library: GenreMixLibrary): GenreMixDjCandidate[] =>
  finishSteps(genreMixDjCandidatesSteps(library));

/** `genreMixDjCandidates` in steps, for the app's background slices (#1437). */
export function* genreMixDjCandidatesSteps(
  library: GenreMixLibrary,
): Generator<void, GenreMixDjCandidate[]> {
  const eligible: RankedFamily[] = [];
  for (const family of yield* libraryFamiliesSteps(library)) {
    if ((yield* seedableArtistsSteps(family)).length > 0) eligible.push(family);
    yield;
  }
  const ranked = yield* sortSteps(eligible, (a, b) => b.plays - a.plays || b.songs - a.songs);
  let played = false;
  for (const entry of library.plays ?? []) {
    if (entry.countedPlays > 0) {
      played = true;
      break;
    }
    yield;
  }
  const seeds: GenreMixDjCandidate[] = [];
  for (const family of ranked) {
    const artists = yield* seedArtistsSteps(family, undefined);
    const members = [...family.artists.values()]
      .filter((entry) => ytArtistQuery(entry.artist.name) !== null)
      .sort((a, b) => b.plays - a.plays || b.songs - a.songs)
      .map(({ artist }) => ({ id: artist.id, name: artist.name }));
    const { key, name } = family.family;
    seeds.push({
      seed: {
        kind: "genre",
        id: genreMixId(key),
        name,
        from: played ? "plays" : "library",
        genre: name,
        artists,
      },
      artists: members,
    });
  }
  return seeds;
}

export function* genreMixSeedsSteps(
  library: GenreMixLibrary,
  avoid?: MixRefreshAvoid,
  artistLimit = SEED_ARTISTS,
): Generator<void, DiscoverMixSeed[]> {
  const seeds: DiscoverMixSeed[] = [];
  const eligible: RankedFamily[] = [];
  for (const family of yield* libraryFamiliesSteps(library)) {
    if (
      family.family.key !== NOISE_FAMILY.key &&
      family.songs >= FAMILY_FEWEST - SHARES_ROUNDING &&
      (yield* seedableArtistsSteps(family)).length > 0
    )
      eligible.push(family);
    yield;
  }
  const ranked = yield* sortSteps(eligible, (a, b) => b.plays - a.plays || b.songs - a.songs);
  const { fresh, shown } = yield* freshFirstSteps(
    ranked,
    avoid === undefined ? null : ({ family }) => avoid.mixes.get(genreMixId(family.key)),
  );
  const chosen = new Set([...fresh, ...shown].slice(0, GENRE_MIX_COUNT));
  // The families are ranked by plays once there are any, whichever families
  // they fell in: a build then counts as from plays, so the first plays
  // (`discoverMixesDue`) bring one rebuild, not one on every visit.
  let played = false;
  for (const entry of library.plays ?? []) {
    if (entry.countedPlays > 0) {
      played = true;
      break;
    }
    yield;
  }
  for (const family of ranked) {
    if (!chosen.has(family)) continue;
    const artists = yield* seedArtistsSteps(family, avoid, artistLimit);
    const { key, name } = family.family;
    seeds.push({
      kind: "genre",
      id: genreMixId(key),
      name,
      from: played ? "plays" : "library",
      genre: name,
      artists,
    });
  }
  return seeds;
}
