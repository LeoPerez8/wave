import type { SongRow } from "@wave/client";
import { withSmartSongTags, type SmartSongTags } from "@wave/client/db/smartRuleValues";
import {
  localDay,
  madeForYouHomeCards,
  releasesForYouPlaylist,
  playlistMosaic,
  type MadeForYouEntry,
  type MadeForYouId,
  type MadeForYouListening,
  type MadeForYouPlaylist,
  type MadeForYouThrowbacks,
  type SmartSong,
} from "@wave/core";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { shareReleaseCandidates } from "../playback/releaseCandidates";
import { snapshotSection, useSnapshotted } from "@/home/homeSnapshot";
import { useReadEachRender } from "@/lib/readEachRender";
import { useLastDefined } from "@/home/useLocalDay";
import { dislikesReadNow, useDislikedSongs } from "@/library/dislikes";
import { typedReleaseDates } from "@/library/typedReleaseDates";
import { libraryQuery, useLibraryQuery } from "@/library/sharedQueries";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { useYtMusicEnabled } from "@/settings/ytMusic";

import {
  chartCopiesQuery,
  NO_CHART_COPIES,
  useGlobalChartRead,
  useKeptGlobalChart,
  type ChartCopies,
} from "./globalChart";
import type { MadeForYouCard } from "./madeForYouCard";
import {
  libraryAlbumIds,
  madeForYouMoment,
  madeForYouPlaylistsOf,
  needsMadeForYouListening,
  needsSmartPlaylistSongs,
  NO_LISTENING,
  onMadeForYouDay,
  readMadeForYouAdded,
  releasePlaylistInputs,
  readMadeForYouListening,
  readMadeForYouThrowbacks,
  readSmartPlaylistFacts,
  readSmartSongTags,
  sameFields,
  songsToRead,
  type MadeForYouLibrary,
  type MadeForYouSources,
} from "./madeForYouInputs";
import { readPickedRows } from "./pickedRows";
import { keptReleasesForYouNow, useKeptReleasesForYou } from "./releasesForYou";
import { smartPlaylistsShown } from "./smartPlaylistsShown";
import { useTakenOutLists } from "./takenOut";
import { useSmartRules } from "./smartRules";

/** A smart playlist as the app draws it: Library songs, and YouTube Music's for one that streams. */
export type SmartPlaylist = MadeForYouPlaylist<SongRow, NativeYtSong>;
/** One song of a smart playlist, with what its row shows besides the song (a release, a chart place). */
export type SmartEntry = MadeForYouEntry<SongRow, NativeYtSong>;

/**
 * The kept global chart's Library copies (`chartCopiesQuery`): none without a
 * chart, undefined while they are first read.
 */
const useChartCopies = (chart: MadeForYouSources["chart"]): ChartCopies | undefined => {
  const query = useMemo(
    () =>
      chart === null
        ? null
        : chartCopiesQuery(
            chart.readAt,
            chart.entries.map((entry) => entry.song),
          ),
    [chart],
  );
  const copies = useLastDefined(useLibraryQuery<ChartCopies | undefined>(query, undefined));
  return chart === null ? NO_CHART_COPIES : copies;
};

/** What Made for you reads first from the Library: Just arrived's songs and the new releases' albums. */
type MadeForYouAdded = Pick<MadeForYouLibrary, "arrived" | "arrivedKeys" | "albums">;

/**
 * Made for you's Library read for the local [day]: the songs added since Just
 * arrived's start (Core's `justArrivedFrom`) and the songs of [albumIds], the
 * Library albums New releases for you's kept releases are (those kept now, by
 * default). Re-read when songs change, and under a new key when the day or
 * the albums do.
 */
export const madeForYouQuery = (
  day: string,
  albumIds: readonly number[] = libraryAlbumIds(keptReleasesForYouNow()),
) =>
  libraryQuery<MadeForYouAdded>(
    `home:madeForYou:${day}:${albumIds.join(",")}`,
    { tracks: true },
    readMadeForYouAdded(albumIds),
  );

/**
 * Forgotten favorites' and Never played's light read for the local [day]: the
 * listening of the songs either can pick (Core's `MadeForYouListening`), one
 * small row each, never the Library's full rows. Re-read when songs, plays or
 * stars change, and under a new key when the day does.
 */
export const madeForYouListeningQuery = (day: string) =>
  libraryQuery(
    `home:madeForYou:listening:${day}`,
    { tracks: true, plays: true, favorites: true },
    readMadeForYouListening,
  );

/**
 * Throwbacks' read for the local [day]: the oldest counted play and the counted
 * plays inside its steps' weeks only (Core's `throwbackWindows`), never the
 * whole history. Re-read when songs or plays change, and under a new key when
 * the day does, as the weeks move a day at midnight.
 */
export const madeForYouThrowbacksQuery = (day: string) =>
  libraryQuery(
    `home:madeForYou:throwbacks:${day}`,
    { tracks: true, plays: true },
    readMadeForYouThrowbacks,
  );

/**
 * Every Library song's light row with its length for the local [day] (Core's `SmartSong`), its
 * keys aside (`smartSongTagsQuery`): what the playlists that follow the owner's rules pick from,
 * and what the rules editor counts. Re-read when songs, plays or stars change, and under a new
 * key when the day or the release dates the owner typed ([typed], their revision) do.
 */
export const smartPlaylistSongsQuery = (day: string, typed = 0) =>
  libraryQuery(
    `home:madeForYou:smartSongs:${day}:${typed}`,
    { tracks: true, plays: true, favorites: true },
    readSmartPlaylistFacts,
  );

/**
 * Every Library song's genre, album and artists' keys, which the genre, artist and album rules
 * read: re-read only when songs change, never on a play or a star.
 */
export const smartSongTagsQuery = libraryQuery(
  "home:madeForYou:smartTags",
  { tracks: true },
  readSmartSongTags,
);

/** A number for each set of typed release dates seen, so a query keyed by it reads them anew. */
const typedRevisions = new WeakMap<object, number>();
let typedRevision = 0;
const revisionOf = (typed: object): number => {
  let revision = typedRevisions.get(typed);
  if (revision === undefined) typedRevisions.set(typed, (revision = ++typedRevision));
  return revision;
};

/**
 * Every Library song's light row with its keys (`smartPlaylistSongsQuery` and
 * `smartSongTagsQuery`) while [needed]; undefined otherwise or first.
 */
export const useSmartPlaylistSongs = (needed: boolean): readonly SmartSong[] | undefined => {
  const day = localDay(useMadeForYouMoment());
  const typed = revisionOf(typedReleaseDates.useValue());
  const query = useMemo(
    () => (needed ? smartPlaylistSongsQuery(day, typed) : null),
    [needed, day, typed],
  );
  const facts = useLastDefined(useLibraryQuery<readonly SmartSong[] | undefined>(query, undefined));
  const tags = useLastDefined(
    useLibraryQuery<ReadonlyMap<number, SmartSongTags> | undefined>(
      needed ? smartSongTagsQuery : null,
      undefined,
    ),
  );
  return useMemo(
    () =>
      facts === undefined || tags === undefined
        ? undefined
        : (withSmartSongTags(facts, tags) as readonly SmartSong[]),
    [facts, tags],
  );
};

/** The full rows of the songs [ids] (sorted) that Core picked: Throwbacks' 25 a step and 100 more. */
const madeForYouRowsQuery = (ids: readonly number[]) =>
  libraryQuery(`home:madeForYou:rows:${ids.join(",")}`, { tracks: ids }, readPickedRows(ids));

const NO_IDS: readonly number[] = [];
/** Stands for "no light rows needed", so the lists don't wait for them. */
const NO_SMART_SONGS: readonly SmartSong[] = [];
const NO_ROWS: ReadonlyMap<number, SongRow> = new Map();

/** Ids that keep the array they had while they are the same ids, so a read keyed by them keeps its query. */
const stableIds = (): ((ids: readonly number[]) => readonly number[]) => {
  let last = NO_IDS;
  return (ids) => {
    if (ids.length !== last.length || ids.some((id, index) => id !== last[index])) last = ids;
    return last;
  };
};

/**
 * The last of [compute]'s answers, shared by every screen: worked out again
 * only when one of its input's fields is another value than last time, else
 * the same answer (the same object) for all of them.
 */
const sharedLast = <I extends object, R>(compute: (input: I) => R): ((input: I) => R) => {
  let last: { readonly input: I; readonly result: R } | null = null;
  return (input) => {
    if (last !== null && sameFields(last.input, input)) return last.result;
    const result = compute(input);
    last = { input, result };
    return result;
  };
};

const stableAlbumIds = stableIds();

/** New releases for you's Library albums now (`libraryAlbumIds`). */
const albumIdsNow = sharedLast(({ releases }: Pick<MadeForYouSources, "releases">) =>
  stableAlbumIds(libraryAlbumIds(releases)),
);

const stablePicked = stableIds();

/** The songs whose full rows the rules need now (`songsToRead`). */
const pickedNow = sharedLast(
  (input: MadeForYouSources & Pick<MadeForYouLibrary, "listening" | "throwbacks" | "smartSongs">) =>
    stablePicked(songsToRead(input, input.listening, input.throwbacks, input.smartSongs)),
);

/** The picked rows by id, one map per read shared by every screen. */
const rowsById = new WeakMap<readonly SongRow[], ReadonlyMap<number, SongRow>>();
const byId = (rows: readonly SongRow[]): ReadonlyMap<number, SongRow> => {
  let map = rowsById.get(rows);
  if (map === undefined) {
    map = new Map(rows.map((row) => [row.id, row]));
    rowsById.set(rows, map);
  }
  return map;
};

/**
 * The full rows of the songs Throwbacks, Forgotten favorites and Never played
 * pick ([picked]), by id; undefined while the picked ones' read is on its way,
 * so a list never draws short.
 */
const usePickedRows = (
  picked: readonly number[] | undefined,
): ReadonlyMap<number, SongRow> | undefined => {
  const query = useMemo(
    () => (picked === undefined || picked.length === 0 ? null : madeForYouRowsQuery(picked)),
    [picked],
  );
  const rows = useLibraryQuery<readonly SongRow[] | undefined>(query, undefined);
  if (picked === undefined) return undefined;
  if (picked.length === 0) return NO_ROWS;
  return rows === undefined ? undefined : byId(rows);
};

/** Every reader's moment of today (`madeForYouMoment`), moving just after local midnight. */
const useMadeForYouMoment = (): number => useSyncExternalStore(onMadeForYouDay, madeForYouMoment);

function useReleaseAlbums() {
  const now = useMadeForYouMoment();
  const day = localDay(now);
  const releases = useKeptReleasesForYou();
  const albumIds = albumIdsNow({ releases });
  const query = useMemo(() => madeForYouQuery(day, albumIds), [day, albumIds]);
  const added = useLastDefined(useLibraryQuery<MadeForYouAdded | undefined>(query, undefined));
  return { now, day, releases, added };
}

function useShareReleases(
  list: SmartPlaylist | undefined,
  releases: MadeForYouSources["releases"],
  day: string,
) {
  useEffect(() => {
    if (!list) return;
    shareReleaseCandidates(
      list.songs.flatMap((entry) => (entry.source === "stream" ? [entry.song] : [])),
      () => releases === keptReleasesForYouNow() && day === localDay(Date.now()),
    );
  }, [list, releases, day]);
}

/** Home needs one smart playlist, without the chart, listening history or custom rule reads. */
export function useReleasesForYouPlaylist(): SmartPlaylist | undefined {
  const { now, day, releases, added } = useReleaseAlbums();
  const ytMusic = useYtMusicEnabled();
  const dislikedSongs = useDislikedSongs();
  const ready = useReadEachRender(dislikesReadNow);
  const list = useMemo(
    () =>
      !ready || !added || !releases
        ? undefined
        : releasesForYouPlaylist(
            releasePlaylistInputs({ now, releases, ytMusic, dislikedSongs }, added.albums),
          ),
    [ready, added, now, releases, ytMusic, dislikedSongs],
  );
  useShareReleases(list, releases, day);
  return list;
}

/** Today's smart playlists, worked out once per change of what they're made from, for every screen. */
const playlistsNow = sharedLast((input: MadeForYouSources & MadeForYouLibrary) =>
  madeForYouPlaylistsOf(input, input),
);

/**
 * Every smart playlist at this moment, in Home's order (Core's
 * `madeForYouPlaylists`, from `madeForYouInputs.ts`), or undefined until the
 * Library and the dislikes are first read. The reads are shared queries and
 * the lists are worked out once per change for every screen showing them
 * (`playlistsNow`), so a page opened from Home draws what Home worked out and
 * works out nothing on the tap path. Re-worked when songs, plays or stars
 * change (at most every 1.5 s while in sight, once when the screen comes
 * back), when a dislike changes, when New releases for you's lookup answers,
 * when YouTube Music is switched, when a new global chart is kept and when the
 * local day changes; while a re-pick's rows are read, the last lists stay.
 * With YT Music on, the chart is read again when it's due (`globalChart.ts`),
 * off the tap path, and its Library copies are read before the lists are
 * worked out.
 */
export const useMadeForYou = (): readonly SmartPlaylist[] | undefined => {
  const { now, day, releases, added } = useReleaseAlbums();
  const smartRules = useSmartRules();
  // Not read while Forgotten favorites and Never played both follow the owner's rules.
  const needsListening = needsMadeForYouListening({ smartRules });
  const listeningQuery = useMemo(
    () => (needsListening ? madeForYouListeningQuery(day) : null),
    [day, needsListening],
  );
  const readListening = useLastDefined(
    useLibraryQuery<readonly MadeForYouListening[] | undefined>(listeningQuery, undefined),
  );
  const listening = needsListening ? readListening : NO_LISTENING;
  const throwbacksQuery = useMemo(() => madeForYouThrowbacksQuery(day), [day]);
  const throwbacks = useLastDefined(
    useLibraryQuery<MadeForYouThrowbacks | undefined>(throwbacksQuery, undefined),
  );
  const shown = smartPlaylistsShown.useValue();
  const ytMusic = useYtMusicEnabled();
  const dislikedSongs = useDislikedSongs();
  const kept = useKeptGlobalChart();
  const takenOut = useTakenOutLists();
  const sources: MadeForYouSources = {
    now,
    shown,
    ytMusic,
    dislikedSongs,
    releases,
    chart: ytMusic ? kept : null,
    takenOut,
    smartRules,
  };
  const needsSmartSongs = needsSmartPlaylistSongs(sources);
  const readSmartSongs = useSmartPlaylistSongs(needsSmartSongs);
  // Undefined while the playlists with the owner's rules wait for every song's light row.
  const smartSongs = needsSmartSongs ? readSmartSongs : NO_SMART_SONGS;
  const picked =
    listening === undefined || throwbacks === undefined || smartSongs === undefined
      ? undefined
      : pickedNow({
          ...sources,
          listening,
          throwbacks,
          smartSongs: needsSmartSongs ? smartSongs : undefined,
        });
  const rows = usePickedRows(picked);
  const chartCopies = useChartCopies(sources.chart);
  useGlobalChartRead(ytMusic, day);
  const playlists =
    added === undefined ||
    listening === undefined ||
    throwbacks === undefined ||
    rows === undefined ||
    chartCopies === undefined ||
    !dislikesReadNow()
      ? undefined
      : playlistsNow({
          ...sources,
          arrived: added.arrived,
          arrivedKeys: added.arrivedKeys,
          albums: added.albums,
          listening,
          throwbacks,
          rows,
          chartCopies,
          smartSongs: needsSmartSongs ? smartSongs : undefined,
        });
  useShareReleases(
    playlists?.find((list) => list.id === "releases-for-you"),
    releases,
    day,
  );
  return useLastDefined(playlists);
};

/** The cover [entry] shows: a Library song's file cover (the small one for a card), or YT Music's. */
const coverOf = (entry: SmartEntry, small: boolean): string | null =>
  entry.source === "stream"
    ? entry.song.artworkUrl
    : small
      ? (entry.track.thumbPath ?? entry.track.artworkPath)
      : (entry.track.artworkPath ?? entry.track.thumbPath);

/** The covers of a playlist's mosaic, from its songs' small covers in order. */
export const cardMosaic = (playlist: SmartPlaylist): readonly string[] =>
  playlistMosaic(playlist.songs.map((entry) => coverOf(entry, true)));

/** Home's cards for [playlists]: those with songs (Core's `madeForYouHomeCards`). */
const madeForYouCards = (playlists: readonly SmartPlaylist[]): readonly MadeForYouCard[] =>
  madeForYouHomeCards(playlists).map((playlist) => ({
    id: playlist.id,
    count: playlist.songs.length,
    paths: cardMosaic(playlist),
  }));

const sameCards = (
  a: readonly MadeForYouCard[] | undefined,
  b: readonly MadeForYouCard[],
): boolean =>
  a !== undefined &&
  a.length === b.length &&
  a.every(
    (card, index) =>
      card.id === b[index]!.id &&
      card.count === b[index]!.count &&
      card.paths.length === b[index]!.paths.length &&
      card.paths.every((path, place) => path === b[index]!.paths[place]),
  );

/**
 * Home's Made for you cards (`madeForYouCards`), or undefined until the first
 * read answers. At a cold start, the cards Home showed last time
 * (`homeSnapshot.ts`) until then; a change that leaves the cards as they were
 * (a song added long ago edited) draws nothing again.
 */
export const useMadeForYouCards = (): readonly MadeForYouCard[] | undefined => {
  const playlists = useMadeForYou();
  const read = useMemo(
    () => (playlists === undefined ? undefined : madeForYouCards(playlists)),
    [playlists],
  );
  const [kept, keep] = useState(read);
  const cards = read !== undefined && sameCards(kept, read) ? kept : read;
  if (cards !== kept && cards !== undefined) keep(cards);
  return useSnapshotted("madeForYou", cards);
};

/**
 * Today's smart playlist [id] as a card (its count and mosaic), from the lists
 * every screen shares (`useMadeForYou`), whether or not Home shows a card for
 * it (a Throwbacks step shown in Playlists stays below 5 songs); Home's
 * snapshot's card at a cold start until the lists are first worked out.
 * Undefined while it has no songs today: Recently played's smart card.
 */
export const useSmartPlaylistCard = (id: MadeForYouId): MadeForYouCard | undefined => {
  const playlists = useMadeForYou();
  return useMemo(() => {
    if (playlists === undefined) {
      return snapshotSection("madeForYou")?.find((card) => card.id === id);
    }
    const playlist = playlists.find((list) => list.id === id);
    return playlist === undefined || playlist.songs.length === 0
      ? undefined
      : { id, count: playlist.songs.length, paths: cardMosaic(playlist) };
  }, [playlists, id]);
};

/** A smart playlist's big mosaic, from its songs' full covers in order. */
export const pageMosaic = (playlist: SmartPlaylist): readonly string[] =>
  playlistMosaic(playlist.songs.map((entry) => coverOf(entry, false)));

/** Total length of [playlist]'s songs, in ms. */
export const smartDuration = (playlist: SmartPlaylist): number =>
  playlist.songs.reduce(
    (sum, entry) =>
      sum + (entry.source === "library" ? entry.track.durationMs : (entry.song.durationMs ?? 0)),
    0,
  );
