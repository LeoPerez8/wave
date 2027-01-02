import { en, type Catalogue } from "./catalogueEn.ts";
import { artistPhotoName } from "./artistPhoto.ts";
import type { DislikedSongs } from "./dislikes.ts";
import { displayTagIn } from "./displayTag.ts";
import type { DiscoverMixLevel } from "./discoverMixLevels.ts";
import type { DiscoverLibrarySong, DiscoverRadioSong } from "./discoverMixes.ts";
import {
  djMixSliders,
  djNewMusicShare,
  parseDjSettings,
  storedDjSettingsRecord,
  type DjSettings,
} from "./djSettings.ts";
import {
  djRoundTurns,
  parseDjBatchTurns,
  parseDjRound,
  type DjBatchTurns,
  type DjRound,
} from "./djRounds.ts";
import { type GenreProfile, type GenreProfileOf, type GenreTagged } from "./genreAffinity.ts";
import { GENRE_FITS, NOISE_PROFILE, genreFit, type GenreFit } from "./genreFit.ts";
import { isNoiseRecording } from "./noiseRecordings.ts";
import {
  commonStyle,
  loggedGenreKey,
  songFamilies,
  songHintFamilies,
  songStyle,
  songStyles,
} from "./genreMixes.ts";
import type { MixSliders } from "./mixSliders.ts";
import { parseOrbitSummary, type OrbitSummary } from "./orbitSummary.ts";
import type { PlayEnd } from "./playEvents.ts";
import type { QueueState } from "./queue.ts";
import { isRecord } from "./storedJson.ts";
import { isTasteAccount } from "./tasteAccount.ts";
import { jamSessionArtists } from "./jamTaste.ts";
import { MAGIC_SKIP_MS, type TasteProfile } from "./tasteProfile.ts";
import { drawSeedSongs } from "./seedSongDraw.ts";
import { type RandomSource } from "./weightedPick.ts";
import type { MixedSong } from "./ytDiscover.ts";
import { artistNames, songTitle, recordingMatches, ytTrackId, type YtSong } from "./ytMusic.ts";

/**
 * An artist as the Magic Queue tells them apart, the same for the Library's
 * songs and YouTube Music's: by name, as artist photos (and the YouTube
 * Music artist finder) compare names (`magicArtistKey`).
 */
export type MagicArtistKey = string & { readonly magicArtist: true };

/** [name]'s key as the Magic Queue tells artists apart. */
export const magicArtistKey = (name: string): MagicArtistKey =>
  artistPhotoName(name) as MagicArtistKey;

/**
 * Records the song by [artists] that started a DJ session before its first
 * batch: it took the first selected artist's turn of theirs (`djRoundTurns`),
 * from the first batch's turns or else from the round's.
 */
export const magicDjFirstSong = (
  session: MagicSession,
  artists: readonly string[],
): MagicSession => {
  if (session.seed.kind !== "dj" || session.batches !== 0) return session;
  const started = new Set(session.djStartedArtists ?? []);
  for (const artist of artists) started.add(magicArtistKey(artist));
  const credited = new Set(artists.map(magicArtistKey));
  const turns = session.djTurns?.batch === 0 ? session.djTurns.turns : [];
  const at = turns.findIndex((turn) => turn !== null && credited.has(turn as MagicArtistKey));
  const round = session.djRound;
  const fromRound =
    at >= 0 || round === undefined
      ? -1
      : round.left.findIndex((artist) => credited.has(artist as MagicArtistKey));
  return {
    ...session,
    djStartedArtists: [...started],
    ...(at >= 0 ? { djTurns: { batch: 0, turns: turns.filter((_, index) => index !== at) } } : {}),
    ...(fromRound >= 0 && round !== undefined
      ? { djRound: { ...round, left: round.left.filter((_, index) => index !== fromRound) } }
      : {}),
  };
};

/** A song as the Magic Queue weighs it. */
export interface MagicSong {
  readonly title?: string;
  /** Its queue track id. */
  readonly trackId: string;
  /** Who it's credited to, primary first. */
  readonly artists: readonly MagicArtistKey[];
  /** Its genre family's key (`genreFamily`), or null without a genre known. */
  readonly genre: string | null;
  /**
   * Its style's key (`songStyle`), or null without one known: a Library song's
   * own tags; radio songs carry no style.
   */
  readonly style: string | null;
  /** Every supported explicit style key, preserved for offline recommendation replay. */
  readonly styles?: readonly string[];
  /**
   * Its genre hint's family key (`songHintFamilies`), when it has no genre known or a probable
   * one beside its tag: weighed at reduced weight (`GENRE_HINT_WEIGHT`), and never the only
   * reason to leave it out. Absent for none.
   */
  readonly hint?: string | null;
  /** Its [genre], or its [hint], is the precise genre beside its tag (`BesideGenre`). */
  readonly beside?: BesideTag;
}

/** For the app log: the genre beside a song's tag that it was weighed by was confirmed or probable. */
export const BESIDE_TAGS = ["confirmed", "probable"] as const;
export type BesideTag = (typeof BESIDE_TAGS)[number];

/**
 * Two versions overlap on any one of these keys, regardless of duration. Each
 * credit counts whole as well as split, so a Library artist key ("ac dc")
 * meets the same artist credited on YouTube Music ("AC/DC").
 */
export const magicSongKeys = (song: {
  readonly title?: string;
  readonly artists: readonly string[];
}): string[] => {
  const title = song.title && songTitle(song.title);
  if (!title) return [];
  const artists = new Set<string>();
  for (const credit of song.artists) {
    const names = artistNames(credit);
    // An unknown or empty credit names nobody, whole or split.
    for (const name of names.length ? [credit, ...names] : []) artists.add(magicArtistKey(name));
  }
  return [...artists].map((artist) => JSON.stringify([title, artist]));
};

/** A Library song as `magicLibrarySongs` reads it. */
export interface MagicLibrarySong extends GenreTagged, Pick<DiscoverLibrarySong, "genreHints"> {
  readonly id: number;
  readonly title?: string;
  /** Every artist it credits, primary first. */
  readonly artistIds: readonly number[];
}

/**
 * The Library's songs as the Magic Queue weighs them, the Library's
 * [artists] naming each song's: by their artists' names and the family of
 * their genre tag (its first value's, when it has several).
 */
export const magicLibrarySongs = (
  artists: readonly { readonly id: number; readonly name: string }[],
): ((song: MagicLibrarySong) => MagicSong) => {
  const keys = new Map(artists.map((artist) => [artist.id, magicArtistKey(artist.name)]));
  return magicSongMapper(keys);
};

const retainedStyles = (song: Parameters<typeof songStyles>[0]) => {
  const styles = songStyles(song);
  return styles.length ? { styles } : {};
};

const magicSongMapper =
  (keys: ReadonlyMap<number, MagicArtistKey>) =>
  (song: MagicLibrarySong): MagicSong => {
    const genre = songFamilies(song)[0]?.key ?? null;
    const hint = songHintFamilies(song)[0]?.key ?? null;
    const beside = besideTagOf(song, genre, hint);
    return {
      trackId: String(song.id),
      ...(song.title === undefined ? {} : { title: song.title }),
      artists: song.artistIds.flatMap((id) => keys.get(id) ?? []),
      genre,
      style: songStyle(song),
      ...retainedStyles(song),
      ...(hint === null ? {} : { hint }),
      ...(beside === null ? {} : { beside }),
    };
  };

/**
 * What the genre beside [song]'s tag gave: its genre, its hint ([hint]), or nothing (null). A
 * probable one can also give its [genre], by saying what an ambiguous funk tag means.
 */
const besideTagOf = (
  song: MagicLibrarySong,
  genre: string | null,
  hint: string | null,
): BesideTag | null => {
  if (song.besideGenre == null) return null;
  if (song.besideGenre.confirmed) return "confirmed";
  const untouched = () => songFamilies({ ...song, besideGenre: null })[0]?.key ?? null;
  return hint !== null || genre !== untouched() ? "probable" : null;
};

/** Builds the shared Library-to-MagicSong mapper without one unbounded artist pass. */
export function* magicLibraryMapperSteps(
  artists: readonly { readonly id: number; readonly name: string }[],
): Generator<void, (song: MagicLibrarySong) => MagicSong> {
  const keys = new Map<number, MagicArtistKey>();
  for (const artist of artists) {
    keys.set(artist.id, magicArtistKey(artist.name));
    yield;
  }
  return magicSongMapper(keys);
}

/** The family that has the largest share of [profile] (the first on a tie), or null. */
export const dominantFamily = (profile: GenreProfile | null | undefined): string | null => {
  let dominant: string | null = null;
  let most = 0;
  for (const [family, share] of profile ?? []) {
    if (share <= most) continue;
    dominant = family;
    most = share;
  }
  return dominant;
};

/**
 * What a device knows of a streamed song's genre, as stored names: its own genres (a confirmed
 * classification's, else the phone's Deezer answer) and its genre hints (a provisional
 * classification's), read only when it has no genre of its own.
 */
export interface StreamGenres {
  readonly genres?: readonly string[] | null;
  readonly genreHints?: readonly string[] | null;
}

/**
 * The family keys [known] names for a stream: its own genre's, else its hint's (as a Library
 * song's are read, `magicLibrarySongs`); both null when it names none.
 */
export const streamGenreKeys = (
  known: StreamGenres | null | undefined,
): { readonly genre: string | null; readonly hint: string | null } => {
  const genres = known?.genres ?? null;
  const genreHints = known?.genreHints ?? null;
  if (!genres?.length && !genreHints?.length) return { genre: null, hint: null };
  const song = { genre: null, genres, genreHints };
  return {
    genre: songFamilies(song)[0]?.key ?? null,
    hint: songHintFamilies(song)[0]?.key ?? null,
  };
};

/**
 * A YouTube Music song as the Magic Queue weighs it: by its artists' names, and its genre as a
 * downloaded song's is read: its own genre ([known]), else its hint, else (a guess, not its own)
 * the dominant genre family of its first artist with a profile known ([profileOf]: the
 * Library's, else Deezer's); none when nothing is known.
 */
export const magicYtSong = (
  song: { readonly trackId: string; readonly artists: readonly string[] },
  profileOf: GenreProfileOf,
  known?: StreamGenres | null,
): MagicSong => {
  const artists = song.artists.map(magicArtistKey);
  const own = streamGenreKeys(known);
  if (own.genre !== null)
    return {
      trackId: song.trackId,
      artists,
      genre: own.genre,
      style: null,
      ...retainedStyles({ genres: known?.genres ?? null }),
    };
  if (own.hint !== null)
    return {
      trackId: song.trackId,
      artists,
      genre: null,
      style: null,
      hint: own.hint,
    };
  let genre: string | null = null;
  for (const artist of song.artists) {
    genre = dominantFamily(profileOf(artist));
    if (genre !== null) break;
  }
  return { trackId: song.trackId, artists, genre, style: null };
};

/** What a Magic Queue was started from. */
export interface MagicSeed {
  /** `dj`: the tiles selected in DJ (`startDjQueue`), which Up Next names "DJ". */
  readonly kind: "track" | "album" | "artist" | "playlist" | "list" | "dj";
  readonly id: string;
  /** Its name, as Up Next says it ("Magic Queue · from <title>"). */
  readonly title: string;
}

/** The song whose radio starts the session; kept so an unmatched Library seed can be searched after restart. */
export interface MagicSongRadioSeed {
  readonly id: string;
  readonly title: string;
  readonly artists: readonly string[];
  readonly durationMs: number | null;
  readonly videoId?: string;
  readonly kind?: "song" | "artist";
}

/** A song of a list seed, whose radio a batch may read (`magicBatchRadios`). */
export interface MagicSeedSong extends MagicSongRadioSeed {
  /** Its counted plays: the most played are drawn most often. */
  readonly plays: number;
  /**
   * In a Jam, the taste members whose orbit it's from (`magicTasteMemberId`),
   * whose turns read its radio; none otherwise.
   */
  readonly members?: readonly string[];
}

/**
 * The seed songs of a list ([songs]: its Library songs, with
 * their artists' names and video id, and its streamed ones), in order, each
 * with its counted plays from [plays] (by queue track id; a song missing from
 * it was never counted): a streamed song is a seed as a Library one is.
 */
export const magicListSeedSongs = (
  songs: readonly MixedSong<
    YtSong,
    Omit<MagicSongRadioSeed, "id" | "kind"> & { readonly id: number }
  >[],
  plays: ReadonlyMap<string, number>,
): MagicSeedSong[] =>
  songs.map((song) => {
    if (song.source === "library") {
      const { id, videoId, ...track } = song.track;
      return {
        id: `song:${id}`,
        ...track,
        ...(videoId === undefined ? {} : { videoId }),
        plays: plays.get(String(id)) ?? 0,
      };
    }
    const trackId = ytTrackId(song.song.videoId);
    return {
      id: `song:${trackId}`,
      title: song.song.title,
      artists: song.song.artists,
      durationMs: song.song.durationMs,
      videoId: song.song.videoId,
      plays: plays.get(trackId) ?? 0,
    };
  });

/**
 * A taste member that is another account (spec #1965, #2118): their name,
 * photo and the orbit summary the session started from. It's saved with the
 * session, so a resumed session follows it offline.
 */
export interface MagicTasteAccount {
  readonly accountId: string;
  readonly name: string;
  /** Their photo's address, or null without one; sessions saved before have none. */
  readonly photo?: string | null;
  readonly summary: OrbitSummary;
}

/** The taste member that is the owner: a marker, whose taste is the owner's live taste profile. */
export interface MagicOwnerMember {
  readonly owner: true;
}

/** Whose taste a Magic Queue follows: another account, or the owner (`MagicSession.tasteMembers`). */
export type MagicTasteMember = MagicTasteAccount | MagicOwnerMember;

/** The owner as a taste member. */
export const OWNER_TASTE_MEMBER: MagicOwnerMember = { owner: true };

/** The owner's id as a taste member (`magicTasteMemberId`): never an account's. */
export const OWNER_MEMBER_ID = "~owner";

/** [member]'s id: an account's id, or `OWNER_MEMBER_ID` for the owner. */
export const magicTasteMemberId = (member: MagicTasteMember): string =>
  isTasteAccount(member) ? member.accountId : OWNER_MEMBER_ID;

/** Whether [session] is a DJ Jam (spec #2118): it follows two or more taste members. */
export const magicSessionIsJam = (session: Pick<MagicSession, "tasteMembers"> | null): boolean =>
  (session?.tasteMembers?.length ?? 0) > 1;

/**
 * The other accounts whose taste [session] follows (`MagicSession.tasteMembers`),
 * in its order: none for a session of the owner's own taste, or none.
 */
export const magicSessionAccounts = (
  session: Pick<MagicSession, "tasteMembers"> | null,
): readonly MagicTasteAccount[] => session?.tasteMembers?.filter(isTasteAccount) ?? [];

/**
 * The account [session] follows alone (Other orbits): its one taste member,
 * when that's another account; null otherwise.
 */
export const magicSessionOrbit = (
  session: Pick<MagicSession, "tasteMembers"> | null,
): MagicTasteAccount | null => {
  const members = session?.tasteMembers;
  const only = members?.length === 1 ? members[0]! : null;
  return only !== null && isTasteAccount(only) ? only : null;
};

/**
 * Where a Magic Queue can be started from: Home's Magic Queue section, In
 * your orbit, Search, a long-press menu, a song link, Continue Queue, DJ, a
 * Jam, or another account's orbit.
 */
export const MAGIC_STARTS = [
  "home",
  "in-your-orbit",
  "search",
  "menu",
  "link",
  "continue",
  "dj",
  "jam",
  "other-orbit",
] as const;

export type MagicStartedFrom = (typeof MAGIC_STARTS)[number];

/** Why a song is in a Magic Queue, and how its genre fits the seed's. */
export interface MagicPick {
  /** Selection-time evidence, absent on older sessions and unranked stand-ins. */
  readonly evidence?: {
    readonly family: string;
    readonly style: string;
    readonly hint: string;
    readonly radio: number;
    readonly reserve: boolean;
    readonly artistGenre: boolean;
  };
  /** The song it started with, a batch's (batches and places from 1), or a late batch's stand-in. */
  readonly at: "first" | "stand-in" | { readonly batch: number; readonly place: number };
  readonly fit: GenreFit;
  /** It was weighed by the precise genre beside its tag (`MagicSong.beside`); absent for not. */
  readonly beside?: BesideTag;
}

/** [song]'s part of its pick: how its genre [fit]s, and whether that genre is beside its tag. */
export const magicPickGenre = (
  song: MagicSong & {
    readonly radio?: { readonly position: number } | null;
    readonly outOfGenre?: true;
    readonly artistGenre?: true;
  },
  fit: GenreFit,
): Omit<MagicPick, "at"> => ({
  fit,
  ...(song.beside === undefined ? {} : { beside: song.beside }),
  ...(song.radio !== undefined || song.genre || song.hint || song.style
    ? {
        evidence: {
          family: loggedGenreKey(song.genre),
          style: loggedGenreKey(song.style ?? song.styles?.[0]),
          hint: loggedGenreKey(song.hint),
          radio: song.radio ? song.radio.position + 1 : 0,
          reserve: song.outOfGenre === true,
          artistGenre: song.artistGenre === true && song.genre !== null,
        },
      }
    : {}),
});

/** A Magic Queue under way: plain JSON saved with its queue. */
export interface MagicSession {
  /** Where it was started, for the app log (`magicPlay`). Sessions saved before have none. */
  readonly startedFrom?: MagicStartedFrom;
  /** The songs it picked, by queue track id, for the app log. Sessions saved before have none. */
  readonly picks?: Readonly<Record<string, MagicPick>>;
  /**
   * Whose taste it follows, in order: one other account for Other orbits
   * (started from their orbit). None for a Magic Queue of the owner's own
   * taste; never an empty list. Saved before as a single `tasteOwner`.
   */
  readonly tasteMembers?: readonly MagicTasteMember[];
  /** Search starts and automatic queue continuations keep to their seed. */
  readonly faithful?: boolean;
  /**
   * Began as a plain play of its seed song (a tap in Search, an opened song
   * link), not as a Magic Queue the owner asked for: Up Next names it
   * Related (`magicQueueLabel`). Sessions saved before have none.
   */
  readonly plainPlay?: boolean;
  /** Continued from an ordinary queue: the first batch adds ten songs after it. */
  readonly continuation?: boolean;
  /** The queue it continues was the listener's own list (an album, a playlist…), for the app log (`magicChosenPlay`). */
  readonly continuesOwnList?: boolean;
  readonly radioSeed?: MagicSongRadioSeed;
  /** Radios learned from favorites, downloads and hand-added songs, each once per recording. */
  readonly likedRadios?: readonly MagicSongRadioSeed[];
  /**
   * An album's or a playlist's songs (up to `MAX_SEED_SONGS`, the most
   * played), a few of whose radios each batch reads; none for a song or an
   * artist seed, or a session saved before.
   */
  readonly seedSongs?: readonly MagicSeedSong[];
  /** The ids of the seed songs drawn so far, each once, the least recently drawn first. */
  readonly seedDraws?: readonly string[];
  /** The seed songs whose radios batch [batch] reads, by id. */
  readonly seedRadios?: { readonly batch: number; readonly ids: readonly string[] };
  /**
   * A Jam's turn: the taste member (by place in `tasteMembers`) whose seeds
   * the next batch reads first (`magicBatchRadios`). None before its first draw.
   */
  readonly jamTurn?: number;
  /**
   * A Jam's attribution: for each song its batches picked, by queue track id,
   * the taste members (`magicTasteMemberId`) whose taste scored it, strongest
   * first (`magicJamAttribution`). Songs no member scored have none.
   */
  readonly jamAttribution?: Readonly<Record<string, readonly string[]>>;
  /**
   * The ranking choices of a session started from DJ, which it ranks with
   * in place of Discover's sliders (`magicSessionSliders`); none otherwise.
   */
  readonly dj?: DjSettings;
  /** Artist tiles selected in DJ, used to cover the first batch. */
  readonly djArtistSeeds?: readonly string[];
  /** Artists credited on the song #1411 started before its first batch. */
  readonly djStartedArtists?: readonly string[];
  /** Where a DJ session stands in its rounds (`djRoundTurns`); none before its first draw. */
  readonly djRound?: DjRound;
  /** The turns the DJ session's batch [batch] holds, drawn with its radios (`magicBatchRadios`). */
  readonly djTurns?: DjBatchTurns;
  /** Family constraints for radios contributed by selected DJ family tiles. */
  readonly djGenreRadios?: readonly { readonly id: string; readonly families: readonly string[] }[];
  /** Signals consumed by the shared radio ranking. Old sessions have none. */
  readonly radioSignals?: readonly MagicSignal[];
  /** Tells this session apart from the others: its queue's context id. */
  readonly id: string;
  readonly seed: MagicSeed;
  /** Every song the session queued, each once: none comes back. */
  readonly used: readonly string[];
  /** One title and artist pair per credit, across the session's batches. */
  readonly usedSongs?: readonly string[];
  /** How many batches followed the first song so far. */
  readonly batches: number;
  /**
   * The share of each batch YouTube Music's candidates get (the Library's is
   * the rest): its level's (`magicQueueShare`) at the start, between 0 and 1.
   */
  readonly ytShare: number;
  /** The artists whose YouTube Music radios it draws on (`magicRadioArtists`); none without. */
  readonly radioArtists: readonly string[];
  /**
   * The seed songs' genre profile, by family key, which its YouTube Music
   * candidates are held to (`magicSeedProfile`); null when none has a genre.
   */
  readonly seedProfile: Readonly<Record<string, number>> | null;
  /**
   * The seed songs' style (`commonStyle` of theirs), retained for saved
   * session compatibility; eligibility comes from radios.
   */
  readonly seedStyle: string | null;
  /**
   * The seed songs' YouTube video ids (those downloaded from YouTube): whose
   * own radio a refill reads when its radio artists' bring nothing; none without.
   */
  readonly seedVideoIds: readonly string[];
}

/** What a Magic Queue's YouTube Music radio grows from, as `startMagicQueue` takes it. */
export interface MagicRadioSeed {
  readonly song?: MagicSongRadioSeed;
  /** An album's or a playlist's songs, whose radios its batches read in turn. */
  readonly songs?: readonly MagicSeedSong[];
  /** Each seed song's primary artist, by name, as YouTube Music is asked for them. */
  readonly artists: readonly string[];
  /** The seed songs' genre profile (`genreProfile`), or null when none has a genre. */
  readonly profile: GenreProfile | null;
  /** The seed songs' YouTube video ids, in the seed's order; none without. */
  readonly videoIds?: readonly string[];
}

/** [artists]' profiles together ([profileOf]), each known one counting alike; null when none is known. */
const averageProfile = (
  artists: Iterable<string>,
  profileOf: GenreProfileOf,
): GenreProfile | null => {
  const weights = new Map<string, number>();
  let known = 0;
  for (const artist of artists) {
    const profile = profileOf(artist);
    if (profile === null || profile === undefined || profile.size === 0) continue;
    known += 1;
    for (const [family, share] of profile) weights.set(family, (weights.get(family) ?? 0) + share);
  }
  if (known === 0) return null;
  return new Map([...weights].map(([family, weight]) => [family, weight / known]));
};

/**
 * The seed's known genre profile for ranking: saved tags first, then known
 * artist profiles.
 * Missing profiles remain neutral and never prevent a radio recording joining.
 */
export const magicSeedProfile = (
  session: MagicSession,
  profileOf?: GenreProfileOf,
): GenreProfile | null => {
  if (session.seedProfile !== null) return new Map(Object.entries(session.seedProfile));
  if (profileOf === undefined) return null;
  return averageProfile(session.radioArtists, profileOf);
};

/** The genre profile a faithful session follows, dropping list families below 10%. */
export const magicFaithfulGenreProfile = (
  session: MagicSession,
  profileOf?: GenreProfileOf,
): GenreProfile | null => {
  const profile = magicSeedProfile(session, profileOf);
  if (profile === null) return null;
  if (
    session.seed.kind !== "album" &&
    session.seed.kind !== "playlist" &&
    session.seed.kind !== "list"
  )
    return profile;
  const known = new Map([...profile].filter(([, share]) => share >= 0.1));
  return known.size === 0 ? null : known;
};

/** The context kind of a Magic Queue's queue; its id is the session's. */
export const MAGIC_QUEUE_CONTEXT = "magic";

/** YouTube Music's share of a batch: where it starts without a level, and how far it can go either way. */
const YT_SHARE_START = 0.5;
const YT_SHARE_MIN = 0;
const YT_SHARE_MAX = 1;

const clampShare = (share: number): number => Math.min(YT_SHARE_MAX, Math.max(YT_SHARE_MIN, share));

/**
 * The YouTube Music share a Magic Queue starts at for Discover's new-music
 * [level], on the mixes' scale (`DISCOVER_MIX_LEVELS`): from 0% at level 0
 * to 100% at level 5 (All new), 60% at level 3 (the default).
 */
export const magicQueueShare = (level: DiscoverMixLevel): number => (level * YT_SHARE_MAX) / 5;

/**
 * Starts a Magic Queue from [seed], whose songs are [seedSongs] (the song
 * itself for a song seed): it plays that song, or a random one of the
 * seed's otherwise. Its YouTube Music radio grows from [radio] (none
 * without). YouTube Music's share of a batch starts at [ytShare]
 * (`magicQueueShare`, kept within 0-100%), half without. [plainPlay] marks
 * a session a plain play of the song began (`MagicSession.plainPlay`), and
 * [tasteMembers] whose taste it follows (`MagicSession.tasteMembers`; none,
 * or an empty list, for the owner's own). [first] names the songs to start
 * with, the first of them among [seedSongs] played (a Jam's opening song,
 * `jamQueueSeeds`), and [dj] the ranking choices it keeps (DJ's Adjust, for
 * a Jam), whose New music sets the share in [ytShare]'s place. A Jam's
 * artists, which Artist variety measures from, are its members' top artists
 * (`jamSessionArtists`, the owner's from [ownTaste]) rather than its seed
 * songs'. Null when the seed has no songs.
 */
export const startMagicQueue = (
  seed: MagicSeed,
  seedSongs: readonly MagicSong[],
  {
    id,
    random,
    startedFrom,
    radio,
    ytShare = YT_SHARE_START,
    faithful = false,
    plainPlay = false,
    tasteMembers,
    first = [],
    dj,
    ownTaste = null,
  }: {
    readonly id: string;
    readonly random: RandomSource;
    readonly startedFrom?: MagicStartedFrom;
    readonly radio?: MagicRadioSeed;
    readonly ytShare?: number;
    readonly faithful?: boolean;
    readonly plainPlay?: boolean;
    readonly tasteMembers?: readonly MagicTasteMember[];
    readonly first?: readonly string[];
    readonly dj?: DjSettings;
    /** The owner's taste profile, for a Jam with the owner in it; null while it's unknown. */
    readonly ownTaste?: TasteProfile | null;
  },
): { readonly session: MagicSession; readonly first: string } | null => {
  const preferred = first
    .map((trackId) => seedSongs.find((candidate) => candidate.trackId === trackId))
    .find((candidate) => candidate !== undefined);
  const pick =
    preferred ??
    (seed.kind === "track"
      ? (seedSongs.find((candidate) => candidate.trackId === seed.id) ?? seedSongs[0])
      : seedSongs[Math.floor(random() * seedSongs.length)]);
  if (pick === undefined) return null;
  const seedArtists = radio === undefined ? [] : magicRadioArtists(seed, radio.artists);
  const jamArtists =
    tasteMembers !== undefined && magicSessionIsJam({ tasteMembers })
      ? jamSessionArtists(tasteMembers, ownTaste)
      : [];
  return {
    session: {
      id,
      ...(startedFrom === undefined ? {} : { startedFrom }),
      picks: {
        [pick.trackId]: {
          at: "first",
          ...magicPickGenre(
            pick,
            genreFit(radio?.profile, () => null, pick, true, []),
          ),
        },
      },
      ...(faithful ? { faithful: true } : {}),
      ...(plainPlay ? { plainPlay: true } : {}),
      ...(tasteMembers === undefined || tasteMembers.length === 0 ? {} : { tasteMembers }),
      ...(dj === undefined ? {} : { dj }),
      seed,
      ...(radio?.song === undefined ? {} : { radioSeed: radio.song }),
      ...(radio?.songs === undefined || radio.songs.length === 0
        ? {}
        : { seedSongs: mostPlayed(radio.songs), seedDraws: [] }),
      used: [pick.trackId],
      usedSongs: magicSongKeys(
        radio?.song?.kind !== "artist" && radio?.song
          ? radio.song
          : (radio?.songs?.find((s) => s.id === "song:" + pick.trackId) ?? {
              ...pick,
              title: pick.title ?? (seed.kind === "track" ? seed.title : ""),
            }),
      ),
      batches: 0,
      ytShare: clampShare(dj === undefined ? ytShare : djNewMusicShare(dj)),
      radioArtists: jamArtists.length > 0 ? jamArtists : seedArtists,
      seedProfile:
        radio === undefined || radio.profile === null ? null : Object.fromEntries(radio.profile),
      seedStyle: commonStyle(seedSongs.map((candidate) => candidate.style)),
      seedVideoIds: radio?.videoIds ?? [],
    },
    first: pick.trackId,
  };
};

/** The known stable identities of a song used when a Magic Queue starts. */
export interface MagicQueueSongIdentity {
  readonly trackId: string;
  readonly videoId?: string | null;
  readonly recordingKey?: string | null;
  readonly recording?: {
    readonly title: string;
    readonly artists: readonly string[];
    readonly durationMs: number;
  };
}

/** Whether a manual song seed is the playing recording, including across sources. */
export const magicQueueKeepsPlayingSong = (
  seed: string | MagicQueueSongIdentity,
  playing: string | MagicQueueSongIdentity | null,
): boolean => {
  if (playing === null) return false;
  if (typeof seed === "string" && typeof playing === "string") return seed === playing;
  const seedIdentity = typeof seed === "string" ? { trackId: seed } : seed;
  const playingIdentity = typeof playing === "string" ? { trackId: playing } : playing;
  return (
    seedIdentity.trackId === playingIdentity.trackId ||
    (seedIdentity.videoId !== undefined &&
      seedIdentity.videoId !== null &&
      seedIdentity.videoId === playingIdentity.videoId) ||
    (seedIdentity.recordingKey !== undefined &&
      seedIdentity.recordingKey !== null &&
      seedIdentity.recordingKey === playingIdentity.recordingKey) ||
    (seedIdentity.recording !== undefined &&
      playingIdentity.recording !== undefined &&
      recordingMatches(
        {
          title: seedIdentity.recording.title,
          artist: seedIdentity.recording.artists.join(", "),
          durationMs: seedIdentity.recording.durationMs,
        },
        {
          title: playingIdentity.recording.title,
          artists: playingIdentity.recording.artists,
          durationMs: playingIdentity.recording.durationMs,
        },
      ))
  );
};

/** Where a streamed song's Magic Queue starts (`streamedSongMagicStart`). */
export type StreamedSongMagicStart<T> =
  /** From the Library's file, seeded by its track, as that song's own menu would. */
  | { readonly from: "library"; readonly seed: MagicSeed; readonly track: T }
  /** From the stream's own radio (`startStreamedMagicQueue`). */
  | { readonly from: "stream" };

/**
 * Where the Magic Queue a streamed song's menu offers starts, given the
 * Library's song it is ([found], `libraryFinder`; null for none): from its
 * file when it has one, else from the stream.
 */
export const streamedSongMagicStart = <
  T extends { readonly id: number; readonly title: string; readonly path: string | null },
>(
  found: T | null,
): StreamedSongMagicStart<T> =>
  found === null || found.path === null
    ? { from: "stream" }
    : {
        from: "library",
        seed: { kind: "track", id: String(found.id), title: found.title },
        track: found,
      };

/** What tapping a song in Search plays (`searchSongTap`). */
export type SearchSongTap<S, T> =
  /** A Library song with no file on this phone: it downloads instead. */
  | { readonly play: "download"; readonly track: T }
  /** YouTube Music off: the Library's file alone, in a queue of one. */
  | { readonly play: "alone"; readonly track: T }
  /** Its Magic Queue, from the Library's file, as that song's own menu starts it. */
  | {
      readonly play: "magicQueue";
      readonly from: "library";
      readonly seed: MagicSeed;
      readonly track: T;
      /** The picked stream remains the session seed even when its file plays. */
      readonly song?: S;
    }
  /** Its Magic Queue, from the stream's own radio (`startStreamedMagicQueue`). */
  | { readonly play: "magicQueue"; readonly from: "stream"; readonly song: S }
  /** YouTube Music off and a streamed song the Library has no file of: nothing plays. */
  | { readonly play: "nothing" };

/**
 * What tapping [song] in Search plays, never the other results: with
 * YouTube Music on, its Magic Queue, as its menu's "Magic Queue" starts it
 * (a streamed song the Library has as a file starts from the file:
 * [found], `libraryFinder`, `streamedSongMagicStart`); with it off, the
 * song alone. A Library song with no file on this phone downloads instead.
 */
export const searchSongTap = <
  S extends YtSong,
  T extends { readonly id: number; readonly title: string; readonly path: string | null },
>(
  song: MixedSong<S, T>,
  { ytMusic, found = null }: { readonly ytMusic: boolean; readonly found?: T | null },
): SearchSongTap<S, T> => {
  if (song.source === "library" && song.track.path === null)
    return { play: "download", track: song.track };
  const file = song.source === "library" ? song.track : found;
  if (!ytMusic)
    return file === null || file.path === null
      ? { play: "nothing" }
      : { play: "alone", track: file };
  const start = streamedSongMagicStart(file);
  if (start.from === "library")
    return {
      play: "magicQueue",
      ...start,
      ...(song.source === "stream" ? { song: song.song } : {}),
    };
  // Only a streamed song lacks a file here: a Library song without one downloads above.
  return song.source === "stream"
    ? { play: "magicQueue", from: "stream", song: song.song }
    : { play: "nothing" };
};

/**
 * Starts a Magic Queue from a streamed YT Music [song] (Search, a YT Music
 * list, a Discover mix, the queue): it plays that song first, and its
 * batches read the song's own radio by its video, as a Library song's
 * session does. Its genre comes from its artists' known profiles
 * (`magicSeedProfile`), since a stream has no tags, or is Noise when its names
 * say so (`isNoiseRecording`), which its batches would leave out otherwise.
 */
export const startStreamedMagicQueue = (
  song: YtSong,
  {
    id,
    startedFrom,
    ytShare,
    faithful = false,
    plainPlay = false,
    firstTrackId,
    tasteMembers,
  }: {
    readonly id: string;
    readonly startedFrom?: MagicStartedFrom;
    readonly ytShare?: number;
    readonly faithful?: boolean;
    readonly plainPlay?: boolean;
    /** Queue id of a local file that will play for this streamed seed. */
    readonly firstTrackId?: string;
    /** Whose taste it follows (`MagicSession.tasteMembers`). */
    readonly tasteMembers?: readonly MagicTasteMember[];
  },
): { readonly session: MagicSession; readonly first: string } => {
  const trackId = ytTrackId(song.videoId);
  const started = startMagicQueue(
    { kind: "track", id: trackId, title: song.title },
    [{ trackId, artists: song.artists.map(magicArtistKey), genre: null, style: null }],
    {
      id,
      random: () => 0,
      ...(startedFrom === undefined ? {} : { startedFrom }),
      faithful,
      plainPlay,
      ...(tasteMembers === undefined ? {} : { tasteMembers }),
      radio: {
        song: {
          id: `song:${trackId}`,
          title: song.title,
          artists: song.artists,
          durationMs: song.durationMs,
          videoId: song.videoId,
        },
        artists: song.artists,
        profile: isNoiseRecording({ ...song, credit: song.artists.join(", ") })
          ? NOISE_PROFILE
          : null,
        videoIds: [song.videoId],
      },
      ...(ytShare === undefined ? {} : { ytShare }),
    },
  );
  // A song seed always has its song.
  return firstTrackId === undefined
    ? started!
    : { ...started!, session: { ...started!.session, used: [firstTrackId] } };
};

/** How many songs a list seed keeps to draw its radios from. */
const MAX_SEED_SONGS = 200;

/** Up to `MAX_SEED_SONGS` of [songs], the most played, in their order. */
const mostPlayed = (songs: readonly MagicSeedSong[]): readonly MagicSeedSong[] => {
  if (songs.length <= MAX_SEED_SONGS) return songs;
  const kept = new Set([...songs].sort((a, b) => b.plays - a.plays).slice(0, MAX_SEED_SONGS));
  return songs.filter((song) => kept.has(song));
};

/**
 * The radios [session]'s next batch reads: a list seed draws
 * up to 3 of its songs by different artists, the most played most often,
 * leaving out songs drawn for earlier batches while others remain
 * (`drawSeedSongs`). The draw is made once a batch; [session] comes back
 * with it, to save, and the same while that batch's draw stands. A song or
 * an artist seed reads its own radio (`radioSeed`); none for an old session
 * without one.
 */
export const magicBatchRadios = (
  session: MagicSession,
  random: RandomSource,
): { readonly session: MagicSession; readonly seeds: readonly MagicSongRadioSeed[] } => {
  const songs = session.seedSongs;
  if (songs === undefined || songs.length === 0)
    return { session, seeds: session.radioSeed === undefined ? [] : [session.radioSeed] };
  if (session.seed.kind === "dj" && (session.djArtistSeeds?.length ?? 0) > 0)
    return djBatchRadios(session, songs, random);
  const byId = new Map(songs.map((song) => [song.id, song]));
  if (session.seedRadios?.batch === session.batches)
    return { session, seeds: session.seedRadios.ids.flatMap((id) => byId.get(id) ?? []) };
  if (magicSessionIsJam(session) && songs.some((song) => (song.members?.length ?? 0) > 0))
    return jamBatchRadios(session, songs, random);
  const drawn = drawSeedSongs(
    songs.map((song) => ({ id: song.id, artist: song.artists[0] ?? "", plays: song.plays })),
    { weight: "plays", recent: session.seedDraws ?? [], random },
  ).map((song) => song.id);
  const artistTileIds = new Set(
    (session.djArtistSeeds ?? []).map((name) => `artist:${magicArtistKey(name)}`),
  );
  const artistTileKeys = new Set((session.djArtistSeeds ?? []).map(magicArtistKey));
  const firstDjBatch = session.seed.kind === "dj" && session.batches === 0;
  const requested = firstDjBatch
    ? [
        ...(session.djArtistSeeds ?? []).slice(0, 10).flatMap((name) => {
          const seed = songs.find((candidate) => candidate.id === `artist:${magicArtistKey(name)}`);
          return seed === undefined ? [] : [seed.id];
        }),
        ...drawn.filter((id) => {
          const seed = byId.get(id);
          return (
            !artistTileIds.has(id) &&
            !seed?.artists.some((artist) => artistTileKeys.has(magicArtistKey(artist)))
          );
        }),
      ]
    : drawn;
  const again = new Set(requested);
  return {
    session: {
      ...session,
      seedDraws: [...(session.seedDraws ?? []).filter((id) => !again.has(id)), ...drawn],
      seedRadios: { batch: session.batches, ids: requested },
    },
    seeds: requested.flatMap((id) => byId.get(id) ?? []),
  };
};

/** A Jam's batch reads at most this many radios, each from a different member's seeds. */
const JAM_BATCH_RADIOS = 3;

/**
 * `magicBatchRadios` for a Jam: its members take turns, from the one whose
 * turn it is (`MagicSession.jamTurn`), each giving one of their seed songs
 * (the most played most often, those drawn lately left out while others
 * remain), up to 3. A member with no seed is passed over. The next batch
 * starts its turns further on, never with the member this one started with.
 */
const jamBatchRadios = (
  session: MagicSession,
  songs: readonly MagicSeedSong[],
  random: RandomSource,
): { readonly session: MagicSession; readonly seeds: readonly MagicSongRadioSeed[] } => {
  const members = (session.tasteMembers ?? []).map(magicTasteMemberId);
  const turn = session.jamTurn ?? 0;
  const recent = session.seedDraws ?? [];
  const drawn: MagicSeedSong[] = [];
  let turns = 0;
  for (let at = 0; at < members.length && drawn.length < JAM_BATCH_RADIOS; at++) {
    turns += 1;
    const member = members[(turn + at) % members.length]!;
    const own = songs.filter((song) => song.members?.includes(member) && !drawn.includes(song));
    const [song] = drawSeedSongs(
      own.map((candidate) => ({ ...candidate, artist: candidate.artists[0] ?? "" })),
      { count: 1, weight: "plays", recent, random },
    );
    const picked = song === undefined ? undefined : own.find((each) => each.id === song.id);
    if (picked !== undefined) drawn.push(picked);
  }
  // Moving on by a whole round would start the next batch with the same member.
  const step = turns % members.length === 0 ? turns + 1 : turns;
  const ids = drawn.map((song) => song.id);
  const again = new Set(ids);
  return {
    session: {
      ...session,
      jamTurn: (turn + step) % Math.max(1, members.length),
      seedDraws: [...recent.filter((id) => !again.has(id)), ...ids],
      seedRadios: { batch: session.batches, ids },
    },
    seeds: drawn,
  };
};

/** A DJ batch draws at most three selected artists' radios. */
const DJ_BATCH_TURNS = 3;

/**
 * `magicBatchRadios` for a DJ session over selected artists: its next batch's
 * turns (`djRoundTurns`), drawn once a batch and saved with the session, and
 * the radios of the selected artists they turn to, in the turns' order, each
 * once. A neighbour's turn reads no radio of its own: the selected artists'
 * radios bring their neighbours.
 */
const djBatchRadios = (
  session: MagicSession,
  songs: readonly MagicSeedSong[],
  random: RandomSource,
): { readonly session: MagicSession; readonly seeds: readonly MagicSongRadioSeed[] } => {
  const planned =
    session.djTurns?.batch === session.batches
      ? session
      : (() => {
          const { turns, round } = djRoundTurns(
            (session.djArtistSeeds ?? []).map(magicArtistKey),
            session.djRound ?? null,
            session.dj?.variety ?? "medium",
            DJ_BATCH_TURNS,
            random,
          );
          return { ...session, djRound: round, djTurns: { batch: session.batches, turns } };
        })();
  const radioOf = new Map<string, MagicSeedSong>();
  for (const song of songs)
    if (song.kind === "artist" && song.artists[0] !== undefined) {
      const key = magicArtistKey(song.artists[0]);
      if (!radioOf.has(key)) radioOf.set(key, song);
    }
  const seeds = new Set<MagicSeedSong>();
  for (const turn of planned.djTurns?.turns ?? []) {
    const radio = turn === null ? undefined : radioOf.get(turn);
    if (radio !== undefined) seeds.add(radio);
  }
  return { session: planned, seeds: [...seeds] };
};

/**
 * Something the owner did to a song of the session:
 * - `skip`: tapped Next within its first 30 s (`magicPlaySignal`).
 * - `removed`: took a recommendation out of Up Next; it counts as a skip.
 * - `favorite`, `download`, `playedThrough`: positive, strongest first.
 * - `added`: lined it up with Play Next or Add to Queue; positive.
 */
export type MagicSignalKind =
  "skip" | "removed" | "favorite" | "download" | "playedThrough" | "added";

export interface MagicSignal {
  readonly kind: MagicSignalKind;
  readonly song: MagicSong;
  /** Recording metadata for a favorite, download or hand addition's song radio. */
  readonly radio?: MagicSongRadioSeed;
  /**
   * The play that taught it, by its id in this phone's history: a `skip` or `playedThrough`
   * whose play is on record. Sessions saved before #2632 have none.
   */
  readonly play?: number;
  /** Its play is removed from Listening History: it counts for nothing until Undo. */
  readonly playRemoved?: true;
}

/** The signals of [signals] that count: all but those whose play is removed. */
export const countedMagicSignals = (signals: readonly MagicSignal[]): readonly MagicSignal[] =>
  signals.some((signal) => signal.playRemoved)
    ? signals.filter((signal) => !signal.playRemoved)
    : signals;

/** A downloaded Library track and its streamed recording share one radio. */
const sameRadio = (a: MagicSongRadioSeed, b: MagicSongRadioSeed): boolean =>
  a.id === b.id ||
  (a.kind !== "artist" &&
    b.kind !== "artist" &&
    ((a.videoId !== undefined && a.videoId === b.videoId) ||
      recordingMatches(
        { title: a.title, artist: a.artists.join(", "), durationMs: a.durationMs ?? 0 },
        b,
      )));

/**
 * Records a ranking signal and marks its song used. Positive actions can add
 * a radio; signals never change New music's share.
 * Legacy affinity and exclusion fields are ignored when old sessions load.
 */
export const magicSignal = (
  learning: MagicSession,
  { kind, song, radio, play }: MagicSignal,
): MagicSession => {
  const session = {
    ...learning,
    ...(radio !== undefined &&
    (kind === "favorite" || kind === "download" || kind === "added") &&
    ![
      ...(learning.likedRadios ?? []),
      ...(learning.radioSeed === undefined ? [] : [learning.radioSeed]),
    ].some((seed) => sameRadio(seed, radio))
      ? { likedRadios: [...(learning.likedRadios ?? []), radio] }
      : {}),
    radioSignals: [
      ...(learning.radioSignals ?? []),
      { kind, song, ...(play === undefined ? {} : { play }) },
    ],
  };
  const used = session.used.includes(song.trackId) ? session.used : [...session.used, song.trackId];
  const keys = magicSongKeys(radio !== undefined && radio.kind !== "artist" ? radio : song);
  return {
    ...session,
    used,
    ...(keys.length ? { usedSongs: [...new Set([...(session.usedSongs ?? []), ...keys])] } : {}),
  };
};

/**
 * [session] as if [trackIds] had never been taken out of Up Next: Undo put them back, so each
 * one's latest "removed" signal goes. Every other signal stays, whenever it came.
 */
export const magicRemovalUndone = (
  session: MagicSession,
  trackIds: readonly string[],
): MagicSession => {
  const { radioSignals = [], ...rest } = session;
  const kept = [...radioSignals];
  for (const trackId of trackIds) {
    const at = kept.findLastIndex(
      ({ kind, song }) => kind === "removed" && song.trackId === trackId,
    );
    if (at >= 0) kept.splice(at, 1);
  }
  if (kept.length === radioSignals.length) return session;
  return kept.length === 0 ? rest : { ...rest, radioSignals: kept };
};

/** The plays [session]'s signals came from, each once: those whose removal it follows. */
export const magicSignalPlays = (session: MagicSession): readonly number[] => [
  ...new Set(
    (session.radioSignals ?? []).flatMap(({ play }) => (play === undefined ? [] : [play])),
  ),
];

/**
 * [session] with what the plays [removed] taught set aside, and what any other play taught
 * counting: Undo makes a signal count again in its place. A signal is told by its play, not its
 * song, which another play may have taught about too. The same session when nothing changes.
 */
export const magicPlaysRemoved = (
  session: MagicSession,
  removed: ReadonlySet<number>,
): MagicSession => {
  let changed = false;
  const radioSignals = (session.radioSignals ?? []).map((signal): MagicSignal => {
    const gone = signal.play !== undefined && removed.has(signal.play);
    if (gone === (signal.playRemoved === true)) return signal;
    changed = true;
    const { playRemoved: _was, ...counts } = signal;
    return gone ? { ...counts, playRemoved: true } : counts;
  });
  return changed ? { ...session, radioSignals } : session;
};

/** Tapping Next before this much of a song played is a skip; later, it's neutral. */
export { MAGIC_SKIP_MS };

/**
 * What a play's end tells a Magic Queue: Next (moving on to the following
 * entry) within its first 30 s is a skip, played to the end is positive;
 * anything else (Next later, Previous, picking another Up Next entry, a
 * replay, stopped, cut short) says nothing (null).
 */
export const magicPlaySignal = ({
  play,
  byNext,
}: {
  readonly play: Pick<PlayEnd["play"], "endReason" | "listenedMs">;
  readonly byNext: PlayEnd["byNext"];
}): "skip" | "playedThrough" | null => {
  if (play.endReason === "completed") return "playedThrough";
  return play.endReason === "skipped" && byNext && play.listenedMs < MAGIC_SKIP_MS ? "skip" : null;
};

/**
 * Whether [state] is [session]'s queue: started by it (its context) and not
 * replaced since. Playing something else ends the session.
 */
export const isMagicQueue = (session: Pick<MagicSession, "id">, state: QueueState): boolean =>
  state.context?.kind === MAGIC_QUEUE_CONTEXT && state.context.id === session.id;

/** A recommendation: a context entry of a Magic Queue (songs lined up by hand have none). */
const recommended = (entry: QueueState["entries"][number]): boolean => entry.contextIndex !== null;

/**
 * A song's length by track id: null while it isn't known, `cantPlay` for one
 * that can't play now (streamed, with YT Music off).
 */
export type MagicSongLength = (trackId: string) => number | null | "cantPlay";

/**
 * How early a Magic Queue asks for its next batch, so a slow batch (a slow
 * network, a phone that held it back) lands before Up Next runs dry: once
 * [songs] recommendations or fewer are left after the song playing, or once
 * those left play for less than [ms], whichever comes first. A song of
 * unknown length counts as [unknownSongMs], a typical song.
 */
export const MAGIC_ASK_AHEAD = {
  songs: 2,
  ms: 8 * 60_000,
  unknownSongMs: 210_000,
} as const;

/**
 * Whether the recommendations after the song playing in [state] are few
 * enough, or short enough, to ask for the next batch (`MAGIC_ASK_AHEAD`).
 * Only those that can play now count.
 */
const fewLeft = (state: QueueState, length: MagicSongLength | null): boolean => {
  let songs = 0;
  let ms = 0;
  for (const entry of state.entries.slice(state.index + 1)) {
    if (!recommended(entry)) continue;
    const known = length?.(entry.trackId) ?? MAGIC_ASK_AHEAD.unknownSongMs;
    if (known === "cantPlay") continue;
    songs += 1;
    ms += known;
    if (songs > MAGIC_ASK_AHEAD.songs && ms >= MAGIC_ASK_AHEAD.ms) return false;
  }
  return true;
};

/**
 * Whether [session] should add its next batch to [state]: it's still the
 * session's queue and Up Next is running low on recommendations
 * (`MAGIC_ASK_AHEAD`, by the songs' [length]s), so the batch is picked
 * while the previous one still plays, early enough to land in time. Songs
 * lined up by hand don't hold it back, nor do the songs a continued queue
 * still has to play: its first batch joins them at once.
 */
export const wantsMagicBatch = (
  session: MagicSession,
  state: QueueState,
  length: MagicSongLength | null = null,
): boolean =>
  state.upNextCleared !== true &&
  (!session.continuation || state.repeat === "off") &&
  isMagicQueue(session, state) &&
  state.index >= 0 &&
  ((session.continuation === true && session.batches === 0) || fewLeft(state, length));

/**
 * Whether Up Next shows [session]'s next batch loading (skeleton rows where
 * it will land): a batch is being picked for it ([picking] is the id of the
 * session one is picked for, null while none is) and [state] still wants it.
 * So the loading goes the moment the batch lands in Up Next, and the moment
 * something else plays, whenever the picking itself ends.
 */
export const magicBatchLoading = (
  session: MagicSession | null,
  picking: MagicSession["id"] | null,
  state: QueueState,
  length: MagicSongLength | null = null,
): boolean => session !== null && picking === session.id && wantsMagicBatch(session, state, length);

/**
 * Whether Up Next shows that [session]'s next batch couldn't be picked (a
 * quiet line with Try Again): its last pick failed ([failed] is the id of
 * the session whose pick failed, null while none has) and [state] still
 * wants the batch. So the line goes once a batch lands, and once something
 * else plays.
 */
export const magicBatchFailed = (
  session: MagicSession | null,
  failed: MagicSession["id"] | null,
  state: QueueState,
  length: MagicSongLength | null = null,
): boolean => session !== null && failed === session.id && wantsMagicBatch(session, state, length);

/**
 * Whether Up Next says that [session]'s last pick found no songs (a quiet
 * line with Try Again, #638): it came back empty ([empty] is the id of the
 * session whose pick did, null while none has) and [state] still wants the
 * batch. So the line goes once a batch lands, and once something else plays.
 */
export const magicBatchEmpty = (
  session: MagicSession | null,
  empty: MagicSession["id"] | null,
  state: QueueState,
  length: MagicSongLength | null = null,
): boolean => session !== null && empty === session.id && wantsMagicBatch(session, state, length);

/**
 * Whether the footnote "More songs arrive as the Magic Queue learns…" sits
 * under the last song of Up Next (#1376): [state] is [session]'s queue, Up
 * Next holds songs, and more batches can still come (no Repeat over a
 * continuation). It gives way to the loading rows, the failure line and the
 * empty line ([marks]: the ids `magicBatchLoading`, `magicBatchFailed` and
 * `magicBatchEmpty` read).
 */
export const magicQueueFootnote = (
  session: MagicSession | null,
  marks: {
    readonly picking: MagicSession["id"] | null;
    readonly failed: MagicSession["id"] | null;
    readonly empty: MagicSession["id"] | null;
  },
  state: QueueState,
  length: MagicSongLength | null = null,
): boolean =>
  session !== null &&
  isMagicQueue(session, state) &&
  state.upNextCleared !== true &&
  state.index >= 0 &&
  state.index < state.entries.length - 1 &&
  (!session.continuation || state.repeat === "off") &&
  !magicBatchLoading(session, marks.picking, state, length) &&
  !magicBatchFailed(session, marks.failed, state, length) &&
  !magicBatchEmpty(session, marks.empty, state, length);

/**
 * Whether [session] should pick its next batch now: it wants one
 * (`wantsMagicBatch`) and its last pick didn't come back empty ([empty]:
 * the id of the session whose did). After an empty pick, moving through the
 * queue doesn't pick again (the same inputs would find the same nothing);
 * Try Again, a new signal or a slider move clears the mark first.
 */
export const magicPickDue = (
  session: MagicSession,
  empty: MagicSession["id"] | null,
  state: QueueState,
  length: MagicSongLength | null = null,
): boolean => empty !== session.id && wantsMagicBatch(session, state, length);

/** What follows a batch's picking once it ends (`magicPickEnded`). */
export interface MagicPickEnd {
  /** The session a batch is picked for now: still the one that took over, if another did. */
  readonly picking: MagicSession["id"] | null;
  /** Whether to pick again, now for the session under way. */
  readonly again: boolean;
}

/**
 * What follows the picking of a batch for session [ran] once it ends,
 * however it ended, while a batch is picked for [picking] and [session] is
 * under way in [state]: it clears only its own picking, so an older
 * session's pick ending leaves a newer one loading; and when another
 * session took over meanwhile and wants its batch, that one is picked at
 * once rather than at the next queue change. The session it ran for never
 * picks again on its own (a failed or empty pick would go round): the next
 * queue change asks again, after an empty pick only once its mark is
 * cleared (`magicPickDue`).
 */
export const magicPickEnded = (
  ran: MagicSession["id"],
  picking: MagicSession["id"] | null,
  session: MagicSession | null,
  state: QueueState,
  length: MagicSongLength | null = null,
): MagicPickEnd => ({
  picking: picking === ran ? null : picking,
  again: session !== null && session.id !== ran && wantsMagicBatch(session, state, length),
});

/** What the owner did to a Magic Queue between two states of it, by track id. */
export interface MagicQueueEdits {
  /** Songs lined up by hand (Play Next, Add to Queue): positive. */
  readonly added: readonly string[];
  /** Recommendations taken out of Up Next: skips. */
  readonly removed: readonly string[];
  /** Recommendations Undo put back in Up Next: no longer skips (`magicRemovalUndone`). */
  readonly restored: readonly string[];
}

const NO_EDITS: MagicQueueEdits = { added: [], removed: [], restored: [] };

/**
 * The edits that took [session]'s queue from [before] to [after]: entries
 * lined up by hand that weren't there (a batch's entries are the session's
 * own), and recommendations in Up Next that are gone or that Undo put back. None once either
 * isn't the session's queue (a new play replaced it).
 */
export const magicQueueEdits = (
  session: MagicSession,
  before: QueueState,
  after: QueueState,
): MagicQueueEdits => {
  if (before === after || !isMagicQueue(session, before) || !isMagicQueue(session, after))
    return NO_EDITS;
  // Clearing Up Next, and its Undo, judge no song.
  if (before.upNextCleared !== after.upNextCleared) return NO_EDITS;
  // A skip keeps the very same entries: nothing came or went.
  if (before.entries === after.entries) return NO_EDITS;
  const beforeKeys = new Set(before.entries.map((entry) => entry.key));
  const afterKeys = new Set(after.entries.map((entry) => entry.key));
  const arrived = after.entries.filter((entry) => !beforeKeys.has(entry.key));
  // An older key is an entry Undo put back, lined up or recommended before.
  const isBack = (entry: QueueState["entries"][number]) => Number(entry.key) < before.nextKey;
  const added = arrived
    .filter((entry) => !recommended(entry) && !isBack(entry))
    .map((entry) => entry.trackId);
  const restored = arrived
    .filter((entry) => recommended(entry) && isBack(entry))
    .map((entry) => entry.trackId);
  const removed = before.entries
    .slice(before.index + 1)
    .filter(
      (entry) =>
        recommended(entry) && !afterKeys.has(entry.key) && !after.refinedOut?.includes(entry.key),
    )
    .map((entry) => entry.trackId);
  return added.length + removed.length + restored.length === 0
    ? NO_EDITS
    : { added, removed, restored };
};

/**
 * The entries of [session]'s queue a dislike takes out, by key: the
 * recommendations not yet played whose song is in [disliked] (by its queue
 * track id: the set holds a Library song's Track id and its video alike).
 * The song playing stays, as does what played already and what the owner
 * lined up by hand; none when [state] isn't the session's queue. The app
 * removes each (`remove`), which the session then learns as a
 * recommendation taken out (`magicQueueEdits`).
 */
export const magicQueueDislikedEntries = (
  session: MagicSession,
  state: QueueState,
  disliked: DislikedSongs,
): string[] =>
  disliked.size === 0 || !isMagicQueue(session, state)
    ? []
    : state.entries
        .slice(state.index + 1)
        .filter((entry) => recommended(entry) && disliked.has(entry.trackId))
        .map((entry) => entry.key);

/** How many artists' radios a Magic Queue's YouTube Music candidates come from. */
const RADIO_ARTISTS = 2;

/**
 * The artists whose YouTube Music radio a Magic Queue started from [seed]
 * draws on: an artist seed's own; else the most credited of its songs'
 * artists ([seedArtists], one name per song), two at most, the most
 * credited first (the first credited on a tie).
 */
export const magicRadioArtists = (
  seed: MagicSeed,
  seedArtists: readonly string[],
): readonly string[] => {
  if (seed.kind === "artist") return [seed.title];
  const counts = new Map<string, number>();
  for (const artist of seedArtists) counts.set(artist, (counts.get(artist) ?? 0) + 1);
  const ranked = [...counts.entries()];
  ranked.sort((a, b) => b[1] - a[1]);
  return ranked.slice(0, RADIO_ARTISTS).map(([artist]) => artist);
};

/** A YouTube Music candidate of a Magic Queue: a song it weighs, with the radio's [song] it is. */
export type MagicYtCandidate<S extends DiscoverRadioSong> = MagicSong & { readonly song: S };

/** [seed]'s name as a line says it: an untagged song's artist or album in the app's language. */
export const magicSeedTitle = ({ kind, title }: MagicSeed, catalogue: Catalogue): string =>
  kind === "album" || kind === "artist" ? displayTagIn(title, kind, catalogue) : title;

/**
 * What Up Next says over a Magic Queue: "Magic Queue · from <seed>", "from DJ"
 * for a DJ seed, "Related · from <song>" over one a plain play of a song
 * began (`MagicSession.plainPlay`), or "Magic Queue · <name>'s orbit" over
 * one that follows another account's taste alone (`magicSessionOrbit`), or
 * "Magic Queue · Jam with <names>" over a Jam, the owner named "you".
 */
export const magicQueueLabel = (session: MagicSession, catalogue: Catalogue = en): string => {
  const orbit = magicSessionOrbit(session);
  const title = magicSeedTitle(session.seed, catalogue);
  if (magicSessionIsJam(session))
    return catalogue.playbackText.magicQueueJam(
      (session.tasteMembers ?? []).map((member) =>
        isTasteAccount(member) ? member.name : catalogue.playbackText.jamYou,
      ),
    );
  return orbit !== null
    ? catalogue.playbackText.magicQueueOrbit(orbit.name)
    : session.seed.kind === "dj"
      ? catalogue.dj.magicQueueFromDj
      : session.plainPlay === true
        ? catalogue.playbackText.relatedFrom(title)
        : catalogue.playbackText.magicQueueFrom(title);
};

/**
 * The sliders [session]'s batches rank with: a DJ session's own choices
 * (`djMixSliders`), whatever [discover] (Discover's sliders) says; any other
 * session follows Discover's.
 */
export const magicSessionSliders = (session: MagicSession, discover: MixSliders): MixSliders =>
  session.dj === undefined ? discover : djMixSliders(session.dj);

const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

const isWeights = (value: unknown): value is Record<string, number> =>
  isRecord(value) && Object.values(value).every((weight) => typeof weight === "number");

const SEED_KINDS: ReadonlySet<unknown> = new Set([
  "track",
  "album",
  "artist",
  "playlist",
  "list",
  "dj",
]);

/** Whether [value] is a saved `MagicSongRadioSeed`. */
const isRadioSeed = (value: unknown): value is Record<string, unknown> =>
  isRecord(value) &&
  typeof value["id"] === "string" &&
  typeof value["title"] === "string" &&
  isStrings(value["artists"]) &&
  (value["durationMs"] === null || typeof value["durationMs"] === "number") &&
  (value["videoId"] === undefined || typeof value["videoId"] === "string") &&
  (value["kind"] === undefined || value["kind"] === "song" || value["kind"] === "artist");

/** A saved `MagicTasteMember`, or null for one that can't be read. */
const parseTasteMember = (value: unknown): MagicTasteMember | null => {
  if (!isRecord(value)) return null;
  if ("owner" in value) return value["owner"] === true ? OWNER_TASTE_MEMBER : null;
  const { accountId, name, photo } = value;
  if (typeof accountId !== "string" || typeof name !== "string") return null;
  if (photo !== undefined && photo !== null && typeof photo !== "string") return null;
  const summary = parseOrbitSummary(value["summary"]);
  if (summary === null) return null;
  return { accountId, name, ...(photo === undefined ? {} : { photo }), summary };
};

/** A saved single taste owner, as sessions kept it before their members: undefined for none. */
const parseTasteOwner = (value: unknown): readonly MagicTasteAccount[] | null | undefined => {
  if (value === undefined) return undefined;
  const member = parseTasteMember(value);
  return member === null || !isTasteAccount(member) ? null : [member];
};

/**
 * A session's saved taste members ([members]), else its single taste owner
 * as saved before ([owner]): undefined for none (or an empty list), null
 * when either can't be read.
 */
const parseTasteMembers = (
  members: unknown,
  owner: unknown,
): readonly MagicTasteMember[] | null | undefined => {
  const single = parseTasteOwner(owner);
  if (single === null) return null;
  if (members === undefined) return single;
  if (!Array.isArray(members)) return null;
  const parsed: MagicTasteMember[] = [];
  for (const value of members) {
    const member = parseTasteMember(value);
    if (member === null) return null;
    parsed.push(member);
  }
  return parsed.length === 0 ? undefined : parsed;
};

const GENRE_FIT_NAMES: ReadonlySet<unknown> = new Set(GENRE_FITS);
const BESIDE_NAMES: ReadonlySet<unknown> = new Set(BESIDE_TAGS);
const STARTS: ReadonlySet<unknown> = new Set(MAGIC_STARTS);

/** Whether [value] is a saved `MagicPick`. */
const isPick = (value: unknown): value is MagicPick => {
  if (!isRecord(value) || !GENRE_FIT_NAMES.has(value["fit"])) return false;
  if (value["beside"] !== undefined && !BESIDE_NAMES.has(value["beside"])) return false;
  const at = value["at"];
  return (
    at === "first" ||
    at === "stand-in" ||
    (isRecord(at) && Number.isInteger(at["batch"]) && Number.isInteger(at["place"]))
  );
};

/**
 * [session] as it's saved, the JSON `parseMagicSession` reads: its DJ
 * choices as `storedDjSettings` keeps them, so an older build reads the
 * first of several moods.
 */
export const storedMagicSession = (session: MagicSession): string =>
  JSON.stringify(
    session.dj === undefined ? session : { ...session, dj: storedDjSettingsRecord(session.dj) },
  );

/**
 * Reads a saved session (`JSON.parse` of one), or null when it isn't a valid
 * one, or follows a taste member that can't be read. A session saved before it
 * kept its radio (or with an unreadable one) reads back with none.
 */
export const parseMagicSession = (value: unknown): MagicSession | null => {
  if (!isRecord(value)) return null;
  const { id, seed, used, batches, ytShare, radioArtists, seedProfile, seedStyle, seedVideoIds } =
    value;
  if (typeof id !== "string" || !isRecord(seed)) return null;
  if (!SEED_KINDS.has(seed["kind"])) return null;
  if (typeof seed["id"] !== "string" || typeof seed["title"] !== "string") return null;
  if (!isStrings(used)) return null;
  if (typeof batches !== "number" || !Number.isInteger(batches) || batches < 0) return null;
  const radioSeed = value["radioSeed"];
  const likedRadios = value["likedRadios"];
  const radioSignals = value["radioSignals"];
  const djGenreRadios = value["djGenreRadios"];
  const djRound = parseDjRound(value["djRound"]);
  const djTurns = parseDjBatchTurns(value["djTurns"]);
  const validDjGenreRadios =
    Array.isArray(djGenreRadios) &&
    djGenreRadios.every(
      (radio) => isRecord(radio) && typeof radio["id"] === "string" && isStrings(radio["families"]),
    );
  const tasteMembers = parseTasteMembers(value["tasteMembers"], value["tasteOwner"]);
  // A session that followed someone else's taste never falls back to the owner's own.
  if (tasteMembers === null) return null;
  const validSeed = isRadioSeed(radioSeed);
  const seedSongs = value["seedSongs"];
  const seedDraws = value["seedDraws"];
  const seedRadios = value["seedRadios"];
  const validSeedSongs =
    Array.isArray(seedSongs) &&
    seedSongs.every(
      (song) =>
        isRadioSeed(song) &&
        typeof song["plays"] === "number" &&
        (song["members"] === undefined || isStrings(song["members"])),
    );
  const jamTurn = value["jamTurn"];
  const jamAttribution = value["jamAttribution"];
  const startedFrom = value["startedFrom"];
  const picks = value["picks"];
  const validSeedRadios =
    isRecord(seedRadios) &&
    typeof seedRadios["batch"] === "number" &&
    Number.isInteger(seedRadios["batch"]) &&
    isStrings(seedRadios["ids"]);
  const validSignals =
    Array.isArray(radioSignals) &&
    radioSignals.every(
      (signal) =>
        isRecord(signal) &&
        ["skip", "removed", "favorite", "download", "playedThrough", "added"].includes(
          String(signal["kind"]),
        ) &&
        isRecord(signal["song"]) &&
        typeof signal["song"]["trackId"] === "string" &&
        isStrings(signal["song"]["artists"]) &&
        (signal["song"]["genre"] === null || typeof signal["song"]["genre"] === "string") &&
        (signal["song"]["style"] === null || typeof signal["song"]["style"] === "string"),
    );
  return {
    ...(STARTS.has(startedFrom) ? { startedFrom: startedFrom as MagicStartedFrom } : {}),
    ...(isRecord(picks) && Object.values(picks).every(isPick)
      ? { picks: picks as Readonly<Record<string, MagicPick>> }
      : {}),
    ...(validSeed ? { radioSeed: radioSeed as unknown as MagicSongRadioSeed } : {}),
    ...(value["continuation"] === true ? { continuation: true } : {}),
    ...(value["continuesOwnList"] === true ? { continuesOwnList: true } : {}),
    ...(value["faithful"] === true ? { faithful: true } : {}),
    ...(value["plainPlay"] === true ? { plainPlay: true } : {}),
    ...(tasteMembers === undefined ? {} : { tasteMembers }),
    ...(Array.isArray(likedRadios) && likedRadios.every(isRadioSeed)
      ? { likedRadios: likedRadios as unknown as readonly MagicSongRadioSeed[] }
      : {}),
    // A Jam keeps DJ's Adjust choices too.
    ...(seed["kind"] === "dj" ||
    (tasteMembers !== undefined && magicSessionIsJam({ tasteMembers }) && value["dj"] !== undefined)
      ? { dj: parseDjSettings(value["dj"]) }
      : {}),
    ...(typeof jamTurn === "number" && Number.isInteger(jamTurn) && jamTurn >= 0
      ? { jamTurn }
      : {}),
    ...(isRecord(jamAttribution) && Object.values(jamAttribution).every(isStrings)
      ? { jamAttribution: jamAttribution as Readonly<Record<string, readonly string[]>> }
      : {}),
    ...(isStrings(value["djArtistSeeds"]) ? { djArtistSeeds: value["djArtistSeeds"] } : {}),
    ...(isStrings(value["djStartedArtists"])
      ? { djStartedArtists: value["djStartedArtists"] }
      : {}),
    ...(djRound === null ? {} : { djRound }),
    ...(djTurns === null ? {} : { djTurns }),
    ...(validDjGenreRadios
      ? {
          djGenreRadios: djGenreRadios as unknown as NonNullable<MagicSession["djGenreRadios"]>,
        }
      : {}),
    ...(validSignals ? { radioSignals: radioSignals as unknown as readonly MagicSignal[] } : {}),
    // A list session saved before its seed songs were kept reads its old radio, if any.
    ...(validSeedSongs
      ? {
          seedSongs: seedSongs as unknown as readonly MagicSeedSong[],
          seedDraws: isStrings(seedDraws) ? seedDraws : [],
          ...(validSeedRadios
            ? { seedRadios: seedRadios as unknown as NonNullable<MagicSession["seedRadios"]> }
            : {}),
        }
      : {}),
    id,
    seed: { kind: seed["kind"] as MagicSeed["kind"], id: seed["id"], title: seed["title"] },
    used,
    ...(isStrings(value["usedSongs"]) ? { usedSongs: value["usedSongs"] } : {}),
    batches,
    // A session saved before YouTube Music joined starts its share afresh.
    ytShare:
      typeof ytShare === "number" && Number.isFinite(ytShare)
        ? clampShare(ytShare)
        : YT_SHARE_START,
    radioArtists: isStrings(radioArtists) ? radioArtists : [],
    seedProfile: isWeights(seedProfile) ? seedProfile : null,
    // Before styles were saved, family overlap and closeness are both required.
    seedStyle: typeof seedStyle === "string" ? seedStyle : null,
    // Before the seed's video ids were saved, a refill reads only its artists' radios.
    seedVideoIds: isStrings(seedVideoIds) ? seedVideoIds : [],
  };
};
