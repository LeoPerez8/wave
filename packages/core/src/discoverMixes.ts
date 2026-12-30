import { libraryPagePath, TAB_PATH } from "./navigation.ts";
import { en, type Catalogue } from "./catalogueEn.ts";
import { genreFamilyName } from "./genreMixes.ts";
import { fileUri } from "./fileUri.ts";
import { finishSteps } from "./buildSteps.ts";
/**
 * Home's mixes (docs/spec.md, "Artist mixes"): mixes made of songs the owner
 * doesn't know yet. Each mix starts from a seed (an artist, picked by
 * `artistMixSeeds`) and keeps what YouTube Music's radio for it plays next,
 * less what the Library has and what the owner has played. Core decides
 * which radio songs a mix keeps and when the mixes are built again; the
 * native module reads the radio and the app saves the mixes.
 */

import { splitCredit } from "./credits.ts";
import { interned } from "./interned.ts";
import type { BlendedDiscoverMix, DiscoverMixSong } from "./discoverMixLevels.ts";
import type { ExplicitFlag } from "./explicit.ts";
import type { MixRowId } from "./homeSections.ts";
import { identityKey } from "./library.ts";
import { normalizeSearchText } from "./search.ts";
import { isRecord, readStoredRecord } from "./storedJson.ts";
import type { MixedSong, YtAlbumSong } from "./ytDiscover.ts";
import type { YtSong } from "./ytMusic.ts";

/** A Library artist as seeding sees it. */
export interface DiscoverSeedArtist {
  readonly id: number;
  readonly name: string;
}

/** A Library song as seeding sees it. */
export interface DiscoverSeedSong {
  readonly id: number;
  readonly title: string;
  /** Its artist credit. */
  readonly artist: string;
  /** The Library artists its credit names. */
  readonly artistIds: readonly number[];
  readonly durationMs: number;
  /** Its explicit flag, for a mix's Library pool (Don't play explicit); absent counts as unknown. */
  readonly explicit?: ExplicitFlag;
  /** Its cached artwork file, for a mix's tile; null or absent for none. */
  readonly artworkPath?: string | null;
}

/** A Library artist with how many of the Library's songs credit them. */
export interface DiscoverLibraryArtist extends DiscoverSeedArtist {
  readonly songCount: number;
}

/**
 * The precise genre a Library song has beside its broad tag (`classifyGenre`), as what ranks and
 * picks reads it: a confirmed one is a genre of the song's own, read before the tag; a probable
 * one is a hint. Either also says that an ambiguous funk tag is Brazilian funk (`isAmbiguousFunk`).
 */
export interface BesideGenre {
  readonly genre: string;
  readonly confirmed: boolean;
  /** The tag is a wrong one Wave wrote: the genre counts in its place. */
  readonly replacesTag: boolean;
}

/** A Library song with when it entered the Library (ms since the epoch). */
export interface DiscoverLibrarySong extends DiscoverSeedSong {
  readonly addedAt: number;
  /** Its genre tag (the file's, or what Fix Song wrote); null or absent for none. */
  readonly genre?: string | null;
  /**
   * Every value of a multi-value genre tag (Vorbis comments, ID3v2.4), where
   * [genre] is the first; absent for a single one. Only Genre mixes read them.
   */
  readonly genres?: readonly string[] | null;
  /**
   * A provisional genre classification's genres (spec #2100): a hint, read only when the song
   * has no genre of its own, and only by Magic Queue and the Genre mixes, at reduced weight
   * (`GENRE_HINT_WEIGHT`). It never takes a song out of a queue or a mix. Absent for none.
   */
  readonly genreHints?: readonly string[] | null;
  /** The precise genre it has beside its tag; absent for none. Stats never reads it. */
  readonly besideGenre?: BesideGenre | null;
}

/** A Library song's all-time counted plays. */
export interface DiscoverSongPlays {
  /** The song's id (`DiscoverSeedSong.id`). */
  readonly id: number;
  readonly countedPlays: number;
}

/**
 * Where a seed comes from: the owner's plays, the Library when plays are
 * short, artists YouTube Music finds similar to the Library's, or the top
 * artists of YouTube Music's chart (`ytChart.ts`) when those leave room.
 */
export type DiscoverSeedSource = "plays" | "library" | "similar" | "chart";

/** An artist YouTube Music lists as similar to a Library artist. */
export interface DiscoverSimilarArtist {
  readonly name: string;
  /** Their YouTube Music page (`UC…`). */
  readonly browseId: string;
}

/** The similar artists a Library artist's YouTube Music page lists ("Fans might also like"). */
export interface DiscoverSimilarArtists {
  /** The Library artist whose page it is (`artistMixSimilarSource`). */
  readonly of: string;
  /** In the page's order; none when the page couldn't be read or lists none. */
  readonly artists: readonly DiscoverSimilarArtist[];
}

/**
 * What a mix starts from: an artist (`artistMixSeeds`), or a genre family
 * and up to three of its artists, whose radios are interleaved
 * (`genreMixSeeds`).
 */
export interface DiscoverMixSeed {
  readonly kind: "artist" | "genre";
  /** Tells the mix apart from the others, and from itself on another day. */
  readonly id: string;
  /** The artist's name, or the genre family's ("Metal"). */
  readonly name: string;
  readonly from: DiscoverSeedSource;
  /** Their YouTube Music page, for a similar or a chart artist: their radio starts there. */
  readonly browseId?: string;
  /** The genre family the mix stands for (Core's `genreFamily` name); absent for an artist's mix. */
  readonly genre?: string;
  /**
   * A genre mix's seed artists, whose radios it grows from, in the radios'
   * turn order; its familiar share takes their non-D songs. Absent: [name].
   */
  readonly artists?: readonly DiscoverSeedArtist[];
}

/** The artists whose radios [seed]'s mix grows from: a genre mix's seed artists, an artist mix's artist. */
export const mixSeedArtists = (
  seed: DiscoverMixSeed,
): readonly Pick<DiscoverMixSeed, "name" | "browseId">[] => seed.artists ?? [seed];

const GENRE_MIX_ID = "genre:";

/** A genre mix's id (`DiscoverMixSeed.id`), from its family's key (`genreFamily`). */
export const genreMixId = (familyKey: string): string => `${GENRE_MIX_ID}${familyKey}`;

/** The Discover row a mix (by its seed's [id]) is of: Genre mixes' or Artist mixes'. */
export const mixSectionOfId = (id: string): MixRowId =>
  id.startsWith(GENRE_MIX_ID) ? "genre-mixes" : "artist-mixes";

/** Followed artists mix, whose page is a Discover mix's though it is never saved among them. */
export const FOLLOWED_MIX_ID = "followed-artists";

/** Where a mix [id] opens: genre mixes have no page of their own, so Home, which shows them. */
export const discoverMixPath = (id: string): string =>
  mixSectionOfId(id) === "genre-mixes" ? TAB_PATH.index : libraryPagePath("discover-mix", id);

const FIELD = "\u001f";

/**
 * What tells a radio song's recording apart within mixes: its title and
 * artists, compared as Search compares text.
 */
export const mixRecordingOf = (song: Pick<YtSong, "title" | "artists">): string =>
  `${normalizeSearchText(song.title)}${FIELD}${song.artists.map(normalizeSearchText).join(FIELD)}`;
const TRAILING_FEATURE = /\s(?:feat|ft|featuring)\s.*$/u;
const TRAILING_REMASTER = /\s(?:\d{4}\s)?remaster(?:ed)?(?:\s(?:\d{4}|version))*$/u;

/** A title as searched text without a trailing featured credit or remaster note. */
const playedTitle = (normalized: string): string => {
  const bare = normalized.replace(TRAILING_FEATURE, "").replace(TRAILING_REMASTER, "");
  return bare === "" ? normalized : bare;
};

const creditNames = (credit: string): string[] =>
  splitCredit(credit)
    .map(normalizeSearchText)
    .filter((name) => name !== "");

interface PlayedRecording {
  readonly album: string;
  readonly artists: ReadonlySet<string>;
}

/**
 * Whether a YT Music song is one the owner has played, given the recording
 * keys (Core's `recordingKey`) of the songs played: one with its title
 * (case, accents, punctuation, a featured credit and a remaster note aside)
 * whose album artist is one of the song's artists or, on a compilation, whose
 * album is the song's. Plays of YT Music songs streamed aren't recorded, so
 * this is how a song played and deleted since stays out of the mixes.
 */
export const playedFinder = (
  recordingKeys: readonly string[],
): ((song: Pick<YtSong, "title" | "artists" | "album">) => boolean) =>
  finishSteps(playedFinderSteps(recordingKeys));

export function* playedFinderSteps(
  recordingKeys: readonly string[],
): Generator<void, (song: Pick<YtSong, "title" | "artists" | "album">) => boolean> {
  const finder = growingPlayedFinder();
  for (const recording of recordingKeys) {
    yield;
    finder.add(recording);
  }
  return finder.played;
}

/**
 * [playedFinder] over keys still arriving (#1588): [add] files a recording key, each once, and
 * [played] finds it from then on, as a finder built over every key added finds it.
 */
export const growingPlayedFinder = () => {
  const byTitle = new Map<string, PlayedRecording[]>();
  const keys = new Set<string>();
  // Each distinct credit is worked out once for the finder's life.
  const libraryNames = interned((credit) => new Set(creditNames(credit)));
  const songNames = interned(creditNames);
  const add = (recording: string): void => {
    if (keys.has(recording)) return;
    keys.add(recording);
    const [album = "", albumArtist = "", title = ""] = recording.split(FIELD);
    if (title === "") return;
    const key = playedTitle(title);
    const recordings = byTitle.get(key);
    const played = { album, artists: libraryNames(albumArtist) };
    if (recordings === undefined) byTitle.set(key, [played]);
    else recordings.push(played);
  };
  const played = (song: Pick<YtSong, "title" | "artists" | "album">): boolean => {
    const recordings = byTitle.get(playedTitle(normalizeSearchText(song.title)));
    if (recordings === undefined) return false;
    const artists = song.artists.flatMap((credit) => songNames(credit));
    const album = song.album === null ? "" : identityKey(song.album);
    return recordings.some(
      (recording) =>
        artists.some((artist) => recording.artists.has(artist)) ||
        (album !== "" && recording.album === album),
    );
  };
  return { add, played, keys: keys as ReadonlySet<string> };
};

/** A song of YouTube Music's radio, which plays music videos too. */
export interface DiscoverRadioSong extends YtSong {
  /** A music video (an official, user or lyric video) rather than a song. */
  readonly video: boolean;
}

/** What a mix leaves out of its seed's radio. */
export interface DiscoverMixFilter<S extends DiscoverRadioSong> {
  /**
   * Whether the owner knows the song (`mixKnownSongs`): the Library has it,
   * it was played or streamed, or a playlist has it.
   */
  readonly known: (song: S) => boolean;
  /** The songs the mixes before this one have, by video id. */
  readonly taken: ReadonlySet<string>;
  /**
   * For a refresh: the new songs of the sets the section showed today
   * (`mixRefreshAvoid`), by video id. They come back only to make up a mix's
   * fewest songs, in the radio's order.
   */
  readonly avoid?: ReadonlySet<string>;
  readonly limit?: number;
}

/** The most songs a mix has. */
export const MIX_MOST = 50;

/**
 * A mix's songs from its seed's radio, as read so far ([pages], in order):
 * the songs, in the radio's order, the owner doesn't know yet. Music videos,
 * songs the owner knows (the Library's, played, streamed or in a playlist),
 * songs an earlier mix has and
 * recording repeats are left out; 50 at most. Genre ranking happens before
 * this filter. Reading a page at a time, pass songs kept from earlier pages as [before]:
 * they come first, and only the new pages' songs are looked at.
 */
export const discoverMixSongs = <S extends DiscoverRadioSong>(
  pages: readonly (readonly S[])[],
  filter: DiscoverMixFilter<S>,
  before: readonly S[] = [],
): S[] => finishSteps(discoverMixSongsSteps(pages, filter, before));

export function* discoverMixSongsSteps<S extends DiscoverRadioSong>(
  pages: readonly (readonly S[])[],
  filter: DiscoverMixFilter<S>,
  before: readonly S[] = [],
): Generator<void, S[]> {
  const videos = new Set(filter.taken);
  for (const song of before) videos.add(song.videoId);
  const recordings = new Set(before.map(mixRecordingOf));
  const kept: S[] = [...before];
  // Songs kept back in case the mix is short without them, in the order
  // they come back: those a refresh avoids.
  const held: S[] = [];
  const radio: S[] = [];
  for (const page of pages)
    for (const song of page) {
      radio.push(song);
      yield;
    }
  for (const song of radio) {
    yield;
    if (kept.length >= (filter.limit ?? MIX_MOST)) break;
    const recording = mixRecordingOf(song);
    if (song.video || videos.has(song.videoId) || recordings.has(recording)) continue;
    if (filter.known(song)) continue;
    videos.add(song.videoId);
    recordings.add(recording);
    const avoided = filter.avoid?.has(song.videoId) === true;
    if (avoided) held.push(song);
    else kept.push(song);
  }
  const spare = held;
  if (kept.length >= MIX_FEWEST || spare.length === 0) return kept;
  const back = new Set(spare.slice(0, MIX_FEWEST - kept.length));
  const fromPages = new Set(kept.slice(before.length));
  const result = [...before];
  for (const song of radio) {
    if (fromPages.has(song) || back.has(song)) result.push(song);
    yield;
  }
  return result;
}

/** A mix with fewer songs than this isn't one. */
export const MIX_FEWEST = 10;

/** One of the mixes, as Home shows it and its page lists it. */
export interface DiscoverMix {
  /** Its seed's id (`DiscoverMixSeed`): the page's address. */
  readonly id: string;
  readonly seed: {
    readonly kind: DiscoverMixSeed["kind"];
    readonly name: string;
    /**
     * Where the seed came from (`DiscoverMixSeed.from`): an empty Library's
     * Magic Queue row takes songs only from the chart's. Absent on mixes
     * saved before it was kept.
     */
    readonly from?: DiscoverSeedSource;
    /** The Library genre the mix stands for (`DiscoverMixSeed.genre`); absent for the others. */
    readonly genre?: string;
    /**
     * The seed's artists: an artist mix's artist, a genre mix's seed
     * artists. Absent on mixes saved before they were kept.
     */
    readonly artists?: readonly string[];
  };
  /**
   * Its new songs, in the radio's order: the whole mix at level 5. What plays
   * at the owner's level is `blendDiscoverMix`'s.
   */
  readonly songs: readonly YtAlbumSong[];
  /**
   * The songs its familiar share takes, in the order it takes them
   * (`discoverMixFamiliarPool`): Library songs, and songs the owner knows
   * that the phone has no file for, which stream. Absent: it plays its new
   * songs alone.
   */
  readonly familiar?: readonly DiscoverMixFamiliarSong[];
}

/** A song of a mix's familiar share: one of the Library's, or one the owner knows that streams. */
export type DiscoverMixFamiliarSong = MixedSong<YtAlbumSong, DiscoverMixLibrarySong>;

/** A Library song a mix may play as one of its familiar songs. */
export interface DiscoverMixLibrarySong {
  /** Its Library track id. */
  readonly id: number;
  readonly title: string;
  /** Its artist credit. */
  readonly artist: string;
  /**
   * Its explicit flag as the build saw it, so Home leaves it out while Don't
   * play explicit is on without reading the Library; absent for unknown.
   */
  readonly explicit?: ExplicitFlag;
  /**
   * Its cached artwork file as the build saw it, for the mix's tile when the
   * level leans familiar (`discoverMixCaption`); absent for none.
   */
  readonly artworkPath?: string;
}

/**
 * A pool song as a mix saves it: [song]'s id, title, credit, and its
 * explicit flag and artwork file when it has them.
 */
export const mixLibrarySong = ({
  id,
  title,
  artist,
  explicit,
  artworkPath,
}: DiscoverSeedSong | DiscoverMixLibrarySong): DiscoverMixLibrarySong => ({
  id,
  title,
  artist,
  ...(explicit === undefined || explicit === "unknown" ? {} : { explicit }),
  ...(artworkPath === undefined || artworkPath === null || artworkPath === ""
    ? {}
    : { artworkPath }),
});

/**
 * The mix [seed] makes of [songs] (`discoverMixSongs`) and its [familiar]
 * share (`discoverMixFamiliarPool`), or null when its new songs are fewer
 * than ten: too few to be a mix.
 */
export const discoverMix = (
  seed: DiscoverMixSeed,
  songs: readonly (DiscoverRadioSong & { readonly albumId: string | null })[],
  familiar: readonly DiscoverMixFamiliarSong[] = [],
): DiscoverMix | null =>
  songs.length < MIX_FEWEST
    ? null
    : {
        id: seed.id,
        seed: {
          kind: seed.kind,
          name: seed.name,
          from: seed.from,
          ...(seed.genre === undefined ? {} : { genre: seed.genre }),
          artists: mixSeedArtists(seed).map((artist) => artist.name),
        },
        songs: songs.map(({ video: _video, ...song }) => song),
        familiar: familiar.map((song): DiscoverMixFamiliarSong =>
          song.source === "stream"
            ? song
            : { source: "library", track: mixLibrarySong(song.track) },
        ),
      };

/** How many of a mix's artists its tile names. */
const CAPTION_ARTISTS = 3;

/** A page starts with the same leads as Home, then shows the remaining leads and guests. */
const discoverMixArtists = (
  mix: BlendedDiscoverMix,
  display: "page" | "card",
): readonly string[] => {
  const artists = new Map<string, string>();
  const add = (name: string) => {
    const key = identityKey(name);
    if (key && !artists.has(key)) artists.set(key, name);
  };
  const seedArtist = mix.seed.artists?.[0];
  if (mix.seed.genre !== undefined && seedArtist !== undefined) add(seedArtist);
  const guests: string[] = [];
  for (const song of mix.songs) {
    if (display === "card" && artists.size === CAPTION_ARTISTS) break;
    const credit = song.source === "stream" ? song.song.artists : splitCredit(song.track.artist);
    if (credit[0] !== undefined) add(credit[0]);
    if (display === "page") {
      for (let i = 1; i < credit.length; i++) guests.push(credit[i]!);
    }
  }
  guests.forEach(add);
  return [...artists.values()];
};

/**
 * A mix's tile on Home, as the owner's level blends it (`blendDiscoverMix`):
 * named after its seed, over the first three artists it plays (each song's
 * lead artist, the familiar songs' too), with how many songs it has, under
 * the cover of the first song of the share it mostly plays: its first
 * familiar song's (a Library song's, or one that streams) when familiar
 * songs outnumber new ones (20% and 40% new), else its
 * first new song's. A song without a cover passes to the next of that share,
 * then to the mix's first song with one. So changing the level changes the
 * tile. [artworkUrl] is an address the image loads from: YouTube Music's, or
 * a Library song's cached artwork file as a `file://` URI. A genre's mix is
 * named after the genre, its seed's lead artist first among the three.
 */
export const discoverMixCaption = (
  mix: BlendedDiscoverMix,
  strings: Catalogue = en,
  display: "page" | "card" = "card",
): {
  readonly title: string;
  /** A card names three leads. The page keeps every credit for its portrait strip. */
  readonly artistNames: readonly string[];
  readonly artists: string;
  readonly line: string;
  readonly artworkUrl: string | null;
} => {
  const artistNames = discoverMixArtists(mix, display);
  const short = artistNames.length > CAPTION_ARTISTS;
  return {
    title: strings.discover.mixTitle(discoverMixName(mix.seed, strings)),
    artistNames,
    artists: strings.discover.andOthers(
      short ? artistNames.slice(0, CAPTION_ARTISTS) : artistNames,
      short,
    ),
    line: strings.discover.songs(mix.songs.length),
    artworkUrl: mixCover(mix),
  };
};

/** Where [song]'s cover loads from, or null when it has none. */
const coverOf = (song: DiscoverMixSong): string | null => {
  if (song.source === "stream") return song.song.artworkUrl;
  const path = song.track.artworkPath;
  return fileUri(path) ?? null;
};

/** The covers [songs] have, in order. */
const coversOf = (songs: readonly DiscoverMixSong[]): string[] =>
  songs.flatMap((song) => coverOf(song) ?? []);

/** Whether [song] is of a mix's familiar share: a Library song, or a familiar one that streams. */
const isFamiliar = (song: DiscoverMixSong): boolean =>
  song.source === "library" || song.familiar === true;

/** The cover of the first song of the share [mix] mostly plays (`discoverMixCaption`). */
const mixCover = (mix: BlendedDiscoverMix): string | null => {
  const familiar = mix.songs.filter(isFamiliar).length;
  const leansFamiliar = familiar > mix.songs.length - familiar;
  return (
    coversOf(mix.songs.filter((song) => isFamiliar(song) === leansFamiliar))[0] ??
    coversOf(mix.songs)[0] ??
    null
  );
};

/** The mixes as last built, saved so Home shows them without waiting on YouTube Music. */
export interface DiscoverMixes {
  /** When they were built (ms since the epoch). */
  readonly builtAt: number;
  /** Whether any of the build's seeds came from plays (not every seed makes a mix). */
  readonly playSeeds: boolean;
  readonly mixes: readonly DiscoverMix[];
  /**
   * What the build started from, so a slider move ranks the catalog for it
   * again (`discoverMixesRerun`). Absent on mixes saved before it was kept.
   */
  readonly build?: DiscoverMixesBuild;
}

/** What a section's build started from, kept with its mixes. */
export interface DiscoverMixesBuild {
  /** Its seeds, in their order: those that made no mix too, as a re-rank may make one of them. */
  readonly seeds: readonly DiscoverMixSeed[];
  /** A refresh's avoided new songs (`mixRefreshAvoid`); none for the day's build. */
  readonly avoid: readonly string[];
  /** Legacy saved variety; absent for radio builds. */
  readonly variety?: number;
}

/** The name a mix's title gives it: its seed artist's, or its genre family's (`genreTitle`). */
export const discoverMixName = (
  seed: Pick<DiscoverMixSeed, "name" | "genre">,
  strings: Catalogue = en,
): string =>
  seed.genre === undefined ? seed.name : genreTitle(genreFamilyName(seed.genre, strings));

/** A genre as a mix's title names it: one typed all in lowercase gets capital initials. */
const genreTitle = (genre: string): string =>
  genre === genre.toLowerCase()
    ? genre.replace(
        /(^|[\s-])(\p{L})/gu,
        (_, before: string, letter: string) => before + letter.toUpperCase(),
      )
    : genre;

const built = (
  mixes: readonly DiscoverMix[],
  builtAt: number,
  playSeeds: boolean,
  build?: DiscoverMixesBuild,
  keepEmpty = false,
): DiscoverMixes | null =>
  mixes.length === 0 && !keepEmpty
    ? null
    : { builtAt, playSeeds, mixes, ...(build === undefined ? {} : { build }) };

/**
 * What a build from [seeds] that made [mixes] saves, with what it started
 * from: the seeds, a refresh's [avoid]ed songs and its [variety]
 * (`DiscoverMixesBuild`). Only a build with usable mixes replaces the cache
 * and starts a new daily interval.
 */
export const discoverMixesBuilt = (
  mixes: readonly DiscoverMix[],
  builtAt: number,
  seeds: readonly DiscoverMixSeed[],
  {
    avoid,
    variety,
    keepEmpty,
  }: {
    readonly avoid?: ReadonlySet<string>;
    readonly variety?: number;
    readonly keepEmpty?: boolean;
  } = {},
): DiscoverMixes | null =>
  built(
    mixes,
    builtAt,
    seeds.some((seed) => seed.from === "plays"),
    { seeds, avoid: [...(avoid ?? [])], ...(variety === undefined ? {} : { variety }) },
    keepEmpty,
  );

/**
 * The saved mixes' format. 2: Artist mixes (#420). 3: familiar shares that
 * stream songs the owner knows (#428). Mixes saved in an older one read as
 * none, so the next Home visit builds new ones.
 */
const MIXES_VERSION = 3;

/** What to save for [mixes]. */
export const storedDiscoverMixes = (mixes: DiscoverMixes): string =>
  JSON.stringify({ version: MIXES_VERSION, ...mixes });

const isString = (value: unknown): value is string => typeof value === "string";
const isNullable = <T>(value: unknown, is: (value: unknown) => value is T): boolean =>
  value === null || is(value);
export const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const readSong = (value: unknown): YtAlbumSong | null => {
  if (!isRecord(value)) return null;
  const { videoId, title, artists, album, albumId, durationMs, artworkUrl, explicit } = value;
  if (!isString(videoId) || videoId === "" || !isString(title)) return null;
  if (!Array.isArray(artists) || !artists.every(isString)) return null;
  if (!isNullable(album, isString) || !isNullable(albumId, isString)) return null;
  if (!isNullable(durationMs, isNumber) || !isNullable(artworkUrl, isString)) return null;
  if (typeof explicit !== "boolean") return null;
  return {
    videoId,
    title,
    artists,
    album: album as string | null,
    albumId: albumId as string | null,
    durationMs: durationMs as number | null,
    artworkUrl: artworkUrl as string | null,
    explicit,
  };
};

const readMix = (value: unknown): DiscoverMix | null => {
  if (!isRecord(value) || !isString(value.id) || !isRecord(value.seed)) return null;
  const { kind, name, from, genre, artists } = value.seed;
  if ((kind !== "artist" && kind !== "genre") || !isString(name)) return null;
  if (!Array.isArray(value.songs)) return null;
  const songs = value.songs.flatMap((song) => readSong(song) ?? []);
  const seed: DiscoverMix["seed"] = {
    kind,
    name,
    ...(SEED_SOURCES.includes(from) ? { from: from as DiscoverSeedSource } : {}),
    ...(isString(genre) && genre !== "" ? { genre } : {}),
    ...(Array.isArray(artists) && artists.every(isString) ? { artists } : {}),
  };
  if (songs.length === 0) return null;
  if (!Array.isArray(value.familiar)) return { id: value.id, seed, songs };
  return { id: value.id, seed, songs, familiar: value.familiar.flatMap(readFamiliarSong) };
};

const readFamiliarSong = (value: unknown): DiscoverMixFamiliarSong[] => {
  if (!isRecord(value)) return [];
  if (value.source === "stream") {
    const song = readSong(value.song);
    return song === null ? [] : [{ source: "stream", song }];
  }
  if (value.source !== "library" || !isRecord(value.track)) return [];
  const { id, title, artist, explicit, artworkPath } = value.track;
  if (!isNumber(id) || !isString(title) || !isString(artist)) return [];
  return [
    {
      source: "library",
      track: mixLibrarySong({
        id,
        title,
        artist,
        ...(explicit === "explicit" || explicit === "clean" ? { explicit } : {}),
        ...(isString(artworkPath) ? { artworkPath } : {}),
      }),
    },
  ];
};

/**
 * The mixes [stored] holds, or null when nothing, or nothing readable, is
 * saved, or they were saved in an older format (`MIXES_VERSION`). A song or
 * a mix that can't be read is left out.
 */
export const parseDiscoverMixes = (
  stored: string | null,
  { keepEmpty = false } = {},
): DiscoverMixes | null => {
  const { version, builtAt, playSeeds, mixes, build } = readStoredRecord(stored);
  if (version !== MIXES_VERSION || !isNumber(builtAt) || !Array.isArray(mixes)) return null;
  return built(
    mixes.flatMap((mix) => readMix(mix) ?? []),
    builtAt,
    playSeeds === true,
    readBuild(build) ?? undefined,
    keepEmpty && mixes.length === 0,
  );
};

const SEED_SOURCES: readonly unknown[] = [
  "plays",
  "library",
  "similar",
  "chart",
] satisfies DiscoverSeedSource[];

const readSeedArtist = (value: unknown): DiscoverSeedArtist[] => {
  if (!isRecord(value) || !isNumber(value.id) || !isString(value.name)) return [];
  return [{ id: value.id, name: value.name }];
};

const readSeed = (value: unknown): DiscoverMixSeed[] => {
  if (!isRecord(value)) return [];
  const { kind, id, name, from, browseId, genre, artists } = value;
  if ((kind !== "artist" && kind !== "genre") || !isString(id) || !isString(name)) return [];
  if (!SEED_SOURCES.includes(from)) return [];
  return [
    {
      kind,
      id,
      name,
      from: from as DiscoverSeedSource,
      ...(isString(browseId) ? { browseId } : {}),
      ...(isString(genre) ? { genre } : {}),
      ...(Array.isArray(artists) ? { artists: artists.flatMap(readSeedArtist) } : {}),
    },
  ];
};

/** A saved build's start (`DiscoverMixesBuild`), or null when there's none readable. */
const readBuild = (value: unknown): DiscoverMixesBuild | null => {
  if (!isRecord(value) || !Array.isArray(value.seeds)) return null;
  const { variety } = value;
  return {
    seeds: value.seeds.flatMap(readSeed),
    avoid: Array.isArray(value.avoid) ? value.avoid.filter(isString) : [],
    ...(isNumber(variety) ? { variety } : {}),
  };
};

/** [ms]'s day on the phone's calendar, to tell days apart. */
export const localDay = (ms: number): string => new Date(ms).toDateString();

/** Whether every seed of [last]'s build came from YouTube Music's chart (none from the owner's music). */
const chartOnly = (last: Pick<DiscoverMixes, "build">): boolean => {
  const seeds = last.build?.seeds ?? [];
  return seeds.length > 0 && seeds.every((seed) => seed.from === "chart");
};

/**
 * Whether to build the mixes again at [now], given the last build ([last],
 * null for never) and whether the owner has [played] anything (counted plays):
 * once a day, from the next day on the phone's calendar, and as soon as there
 * are plays when the last build had no seeds from plays. A build seeded from
 * YouTube Music's chart alone is built again as soon as the Library has an
 * artist that can seed ([librarySeeds], `libraryCanSeedArtistMixes`). Built
 * later than now, the clock went back, so they're built again.
 */
export const discoverMixesDue = (
  last: Pick<DiscoverMixes, "builtAt" | "playSeeds" | "build"> | null,
  {
    now,
    played,
    librarySeeds = false,
  }: { readonly now: number; readonly played: boolean; readonly librarySeeds?: boolean },
): boolean =>
  last === null ||
  last.builtAt > now ||
  localDay(last.builtAt) !== localDay(now) ||
  (played && !last.playSeeds) ||
  (librarySeeds && chartOnly(last));
