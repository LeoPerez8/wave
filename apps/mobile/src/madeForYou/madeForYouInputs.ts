/**
 * What Made for you's rules read (Core's `MadeForYouInputs`), gathered one
 * way for Home, the page and Android Auto: what isn't the Library
 * (`MadeForYouSources`: the shown ids, YT Music's switch, the dislikes, the
 * kept release lookup and chart, the day) and the Library's reads
 * (`MadeForYouLibrary`). A playlist that needs a new input adds it here once:
 * the phone reads the Library's part through shared queries
 * (`madeForYou.ts`), the car directly (`madeForYouNow.ts`), from the same
 * reads.
 */
import type { SongRow } from "@wave/client";
import {
  forgottenFavoritesBefore,
  justArrivedFrom,
  localDay,
  madeForYouPlaylists,
  madeForYouReadsListening,
  madeForYouSongsToRead,
  madeForYouToday,
  smartSongsWithTypedDates,
  ytTrackId,
  type DislikedSongs,
  type FollowRelease,
  type KeptReleasesForYou,
  type MadeForYouInputs,
  type MadeForYouListening,
  type MadeForYouRelease,
  type MadeForYouReleases,
  type MadeForYouSong,
  type MadeForYouThrowbacks,
  type TakenOutLists,
  type SmartSong,
  type YtGlobalChartKept,
} from "@wave/core";
import { withSmartSongTags } from "@wave/client/db/smartRuleValues";
import * as Effect from "effect/Effect";

import { onLocalDay } from "@/lib/localDay";
import { currentDislikedSongs } from "@/library/dislikes";
import { LibraryStore, type LibraryStoreError } from "@/library/LibraryStore";
import { typedReleaseDates } from "@/library/typedReleaseDates";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { ytMusicEnabled } from "@/settings/ytMusic";

import { keptGlobalChart, NO_CHART_COPIES, readChartCopies, type ChartCopies } from "./globalChart";
import { keptReleasesForYouNow } from "./releasesForYou";
import { smartPlaylistsShown } from "./smartPlaylistsShown";
import { takenOutListsNow } from "./takenOut";
import { anyOwnSmartRules, smartRulesNow, type SmartRulesNow } from "./smartRules";

/** What the rules read besides the Library. */
export interface MadeForYouSources {
  /** A moment of today (`madeForYouMoment`): every rule depends on the local day only. */
  readonly now: number;
  /** The ids shown in Playlists (a Throwbacks step shown there stays below 5 songs). */
  readonly shown: readonly string[];
  readonly ytMusic: boolean;
  readonly dislikedSongs: DislikedSongs;
  /** New releases for you's kept lookup; null before the first answered. */
  readonly releases: KeptReleasesForYou | null;
  /** Global top's kept chart while YT Music is on; null otherwise or before the first read. */
  readonly chart: YtGlobalChartKept | null;
  /** The songs taken out of Forgotten favorites, Just arrived and Never played (`takenOut.ts`). */
  readonly takenOut: TakenOutLists;
  /** The owner's rules for Forgotten favorites, Just arrived and Never played (`smartRules.ts`). */
  readonly smartRules: SmartRulesNow;
}

/** What the rules read from the Library. */
export interface MadeForYouLibrary {
  /** Just arrived's songs (`readMadeForYouAdded`). */
  readonly arrived: readonly SongRow[];
  /** Their recording keys, by id, those keyed: a song taken out of Just arrived goes by it. */
  readonly arrivedKeys: ReadonlyMap<number, string>;
  /** New releases for you's Library albums' songs, by album id. */
  readonly albums: ReadonlyMap<number, readonly SongRow[]>;
  /** Forgotten favorites' and Never played's light read. */
  readonly listening: readonly MadeForYouListening[];
  readonly throwbacks: MadeForYouThrowbacks;
  /** The full rows of the songs picked from the light reads (`songsToRead`), by id. */
  readonly rows: ReadonlyMap<number, SongRow>;
  /** The kept chart's Library copies. */
  readonly chartCopies: ChartCopies;
  /**
   * Every Library song's light row (`readSmartPlaylistSongs`), read only while a playlist
   * follows the owner's rules; undefined otherwise.
   */
  readonly smartSongs?: readonly SmartSong[] | undefined;
}

let moment = Date.now();
const momentListeners = new Set<() => void>();
let stopFollowingDay: (() => void) | null = null;

/**
 * A moment of today, the same for every reader until the local day changes:
 * every rule depends on the local day only (Core's `justArrivedFrom`,
 * `forgottenFavoritesBefore`, Never played's seed, Throwbacks' weeks), so the
 * lists change at midnight and at no other moment, and every screen and the
 * car ask with the same moment.
 */
export const madeForYouMoment = (): number => {
  const now = Date.now();
  if (localDay(now) !== localDay(moment)) moment = now;
  return moment;
};

/** Calls [listener] when the local day changes (`onLocalDay`) while it follows; returns how to stop. */
export const onMadeForYouDay = (listener: () => void): (() => void) => {
  momentListeners.add(listener);
  stopFollowingDay ??= onLocalDay(madeForYouMoment(), () => {
    for (const each of momentListeners) each();
  });
  return () => {
    momentListeners.delete(listener);
    if (momentListeners.size > 0) return;
    stopFollowingDay?.();
    stopFollowingDay = null;
  };
};

/** Every source as it is now, the dislikes read first if they haven't been: the car's. */
export const madeForYouSourcesNow = Effect.promise(currentDislikedSongs).pipe(
  Effect.map((dislikedSongs): MadeForYouSources => {
    const ytMusic = ytMusicEnabled();
    return {
      now: madeForYouMoment(),
      shown: smartPlaylistsShown.get(),
      ytMusic,
      dislikedSongs,
      releases: keptReleasesForYouNow(),
      chart: ytMusic ? keptGlobalChart() : null,
      takenOut: takenOutListsNow(),
      smartRules: smartRulesNow(),
    };
  }),
);

/** The Library albums of the kept releases, in a steady order (their read's key). */
export const libraryAlbumIds = (releases: KeptReleasesForYou | null): readonly number[] =>
  [
    ...new Set(
      (releases?.releases ?? []).flatMap((release) =>
        typeof release.libraryAlbumId === "number" ? [release.libraryAlbumId] : [],
      ),
    ),
  ].sort((a, b) => a - b);

/**
 * Just arrived's songs with their recording keys, and the songs of New releases for you's
 * Library albums [albumIds].
 */
export const readMadeForYouAdded = (albumIds: readonly number[]) =>
  Effect.gen(function* () {
    const store = yield* LibraryStore;
    const arrived = yield* store.songsAddedSince(justArrivedFrom(Date.now()));
    const arrivedKeys: ReadonlyMap<number, string> =
      arrived.length === 0 ? new Map() : yield* store.recordingKeys(arrived.map((song) => song.id));
    const albums: ReadonlyMap<number, readonly SongRow[]> =
      albumIds.length === 0 ? new Map() : yield* store.albumsSongs(albumIds);
    return { arrived, arrivedKeys, albums };
  });

/** Forgotten favorites' and Never played's light read: one small row per song either can pick. */
export const readMadeForYouListening = Effect.flatMap(LibraryStore, (store) => {
  const now = Date.now();
  return store.madeForYouListening(madeForYouToday(now), forgottenFavoritesBefore(now));
});

/**
 * Every Library song's light row with its length, for the playlists that follow the owner's
 * rules and the editor's live count (Core's `SmartSong`), its genre, album and artists' keys
 * aside (`readSmartSongTags`), each dated as Wave shows it: a release date the owner typed, here
 * or on another phone, wins (Core's `smartSongsWithTypedDates`; the songs' names are read only
 * while there is one).
 */
export const readSmartPlaylistFacts: Effect.Effect<
  readonly SmartSong[],
  LibraryStoreError,
  LibraryStore
> = Effect.suspend(() => {
  const typed = typedReleaseDates.get();
  return Effect.map(
    Effect.flatMap(LibraryStore, (store) =>
      store.smartPlaylistFacts(madeForYouToday(Date.now()), Object.keys(typed).length > 0),
    ),
    (songs) => smartSongsWithTypedDates(songs as readonly (SmartSong & NamedSong)[], typed),
  );
});

/** Every Library song's genre, album and artists' keys, by id: they change only with the songs. */
export const readSmartSongTags = Effect.flatMap(LibraryStore, (store) => store.smartSongTags());

/** Every Library song's light row with its keys, as the car reads it: both reads at once. */
const readSmartPlaylistSongs = Effect.gen(function* () {
  const facts = yield* readSmartPlaylistFacts;
  return withSmartSongTags(facts, yield* readSmartSongTags) as readonly SmartSong[];
});

/** A light row read with its names (`readSmartPlaylistFacts`), or one without, which no typed date fits. */
type NamedSong = {
  readonly title: string;
  readonly artist: string;
  readonly album?: string | null;
};

/** Whether [sources] has a playlist that follows the owner's rules, which reads every song's light row. */
export const needsSmartPlaylistSongs = (sources: Pick<MadeForYouSources, "smartRules">): boolean =>
  anyOwnSmartRules(sources.smartRules);

/**
 * Whether [sources] needs Forgotten favorites' and Never played's light listening read: only
 * while one of them follows Wave's own rules (Core's `madeForYouReadsListening`).
 */
export const needsMadeForYouListening = (sources: Pick<MadeForYouSources, "smartRules">): boolean =>
  madeForYouReadsListening(sources.smartRules);

/** Stands for the listening read when no playlist needs it. */
export const NO_LISTENING: readonly MadeForYouListening[] = [];

/** Throwbacks' read: the oldest counted play and the counted plays inside its steps' weeks. */
export const readMadeForYouThrowbacks = Effect.flatMap(LibraryStore, (store) =>
  store.madeForYouThrowbacks(Date.now()),
);

/** The full rows of the songs [ids]. */
export const readMadeForYouRows = (ids: readonly number[]) =>
  Effect.flatMap(LibraryStore, (store) => store.madeForYouRows(ids));

/**
 * The songs Throwbacks, Forgotten favorites and Never played pick from the
 * light reads (Core's `madeForYouSongsToRead`), by id in ascending order:
 * the ones whose full rows the rules need.
 */
export const songsToRead = (
  sources: MadeForYouSources,
  listening: readonly MadeForYouListening[],
  throwbacks: MadeForYouThrowbacks,
  smartSongs?: readonly SmartSong[],
): readonly number[] =>
  madeForYouSongsToRead({
    now: sources.now,
    listening,
    throwbacks,
    shown: sources.shown,
    disliked: dislikedBy(sources.dislikedSongs),
    // Only the lists matter to the picks: Just arrived's keys aren't among them.
    takenOut: { lists: sources.takenOut, arrivedKeys: NO_KEYS },
    smartRules: sources.smartRules,
    smartSongs,
  }).sort((a, b) => a - b);

/** The Library part read as the car reads it: one after the other, now. */
export const readMadeForYouLibrary = (sources: MadeForYouSources) =>
  Effect.gen(function* () {
    const { arrived, arrivedKeys, albums } = yield* readMadeForYouAdded(
      libraryAlbumIds(sources.releases),
    );
    const listening = needsMadeForYouListening(sources)
      ? yield* readMadeForYouListening
      : NO_LISTENING;
    const throwbacks = yield* readMadeForYouThrowbacks;
    const smartSongs = needsSmartPlaylistSongs(sources) ? yield* readSmartPlaylistSongs : undefined;
    const picked = songsToRead(sources, listening, throwbacks, smartSongs);
    const rows = picked.length === 0 ? [] : yield* readMadeForYouRows(picked);
    const chartCopies =
      sources.chart === null
        ? NO_CHART_COPIES
        : yield* readChartCopies(sources.chart.entries.map((entry) => entry.song));
    return {
      arrived,
      arrivedKeys,
      albums,
      listening,
      throwbacks,
      rows: new Map(rows.map((row) => [row.id, row])),
      chartCopies,
      smartSongs,
    } satisfies MadeForYouLibrary;
  });

const NO_KEYS: ReadonlyMap<number, string> = new Map();

const dislikedBy =
  (dislikedSongs: DislikedSongs) =>
  (song: MadeForYouSong): boolean =>
    dislikedSongs.has(String(song.id));

/** A song of a release's YouTube Music album (Core's follow `ReleaseSong`). */
type ReleaseSong = NonNullable<FollowRelease["songs"]>[number];

/** A release's YouTube Music song as the app streams it. */
const streamed = (song: ReleaseSong, release: FollowRelease): NativeYtSong => ({
  videoId: song.videoId,
  title: song.title,
  artists: song.artists,
  album: release.title,
  albumId: release.browseId,
  durationMs: song.durationMs,
  artworkUrl: song.artworkUrl,
  explicit: release.explicit,
});

/** A kept release as Core reads it: the Library album's songs, YouTube Music's, or neither. */
const releaseOf = (
  release: FollowRelease,
  albums: ReadonlyMap<number, readonly SongRow[]>,
): MadeForYouRelease<SongRow, NativeYtSong> => {
  const files =
    typeof release.libraryAlbumId === "number" ? albums.get(release.libraryAlbumId) : undefined;
  return {
    key: release.key,
    artistKey: release.artistKey,
    type: release.type,
    releaseDate: release.releaseDate,
    library: files === undefined ? null : files.map((song) => ({ title: song.title, song })),
    ytMusic:
      release.songs === undefined
        ? null
        : release.songs.map((song) => ({ title: song.title, song: streamed(song, release) })),
  };
};

/**
 * New releases for you's input: the [kept] lookup's releases, each with its
 * Library album's songs from [albums], and its hidden ones; null before the
 * first lookup answered.
 */
const releasesInput = (
  kept: KeptReleasesForYou | null,
  albums: ReadonlyMap<number, readonly SongRow[]>,
): MadeForYouReleases<SongRow, NativeYtSong> | null =>
  kept === null
    ? null
    : {
        releases: kept.releases.map((release) => releaseOf(release, albums)),
        hidden: kept.hidden,
      };

/** The same release lookup and exclusions for the Home shortcut and the full smart list. */
export const releasePlaylistInputs = (
  sources: Pick<MadeForYouSources, "now" | "releases" | "ytMusic" | "dislikedSongs">,
  albums: MadeForYouLibrary["albums"],
) => ({
  now: sources.now,
  disliked: dislikedBy(sources.dislikedSongs),
  dislikedStream: (song: NativeYtSong) => sources.dislikedSongs.has(ytTrackId(song.videoId)),
  ytMusic: sources.ytMusic,
  releases: releasesInput(sources.releases, albums),
});

/** Core's inputs from [sources] and [library]. */
const madeForYouInputs = (
  sources: MadeForYouSources,
  library: MadeForYouLibrary,
): MadeForYouInputs<SongRow, NativeYtSong> => ({
  ...releasePlaylistInputs(sources, library.albums),
  arrived: library.arrived,
  listening: library.listening,
  throwbacks: library.throwbacks,
  shown: sources.shown,
  rows: library.rows,
  chart: sources.chart?.entries ?? null,
  chartCopies: library.chartCopies,
  takenOut: { lists: sources.takenOut, arrivedKeys: library.arrivedKeys },
  smartRules: sources.smartRules,
  smartSongs: library.smartSongs,
});

/** Every smart playlist for [sources] and [library], in Home's order (Core's `madeForYouPlaylists`). */
export const madeForYouPlaylistsOf = (sources: MadeForYouSources, library: MadeForYouLibrary) =>
  madeForYouPlaylists<SongRow, NativeYtSong>(madeForYouInputs(sources, library));

/** Whether [a] and [b] hold the same values, field by field (by identity). */
export const sameFields = <T extends object>(a: T, b: T): boolean =>
  (Object.keys(a) as (keyof T)[]).every((key) => a[key] === b[key]);
