import { compareStrings, sortKey } from "./library.ts";
import type { SongSortKey } from "./songSort.ts";
import type { MixedSong } from "./ytDiscover.ts";
import { libraryMatches, type LibrarySongKey, type YtSong } from "./ytMusic.ts";
import type { SongRowLeading } from "./songRowView.ts";

/** A displayed artist song with its rank, shared by the rows and playback. */
export type RankedArtistSong<S extends YtSong, L> = MixedSong<S, L> & {
  readonly popularRank: number | undefined;
};

const byRank = (
  a: { readonly popularRank: number | undefined },
  b: { readonly popularRank: number | undefined },
): number =>
  (a.popularRank ?? Number.MAX_SAFE_INTEGER) - (b.popularRank ?? Number.MAX_SAFE_INTEGER);

/**
 * The artist's displayed songs and ranks. With Popular and the online list
 * showing, files and streams share YouTube Music's order and consecutive
 * ranks; unranked songs follow in song name order. Library Popular orders
 * the Library's songs by their place in the saved list, gaps kept where it
 * holds songs that aren't shown, the rest after them in [songs]' order.
 * Other sorts keep [songs]' order with no ranks. A null list means no
 * ranking is saved yet.
 * Returns fresh rows so a ranking arriving cannot change an existing queue.
 */
export const artistSongOrder = <S extends YtSong, L extends LibrarySongKey>(
  songs: readonly MixedSong<S, L>[],
  popular: readonly YtSong[] | null,
  context: { readonly sort: SongSortKey; readonly online: boolean },
): RankedArtistSong<S, L>[] => {
  if (context.sort !== "popular" || popular === null)
    return songs.map((row) => ({ ...row, popularRank: undefined }));
  const matches = libraryMatches(
    songs.flatMap((row) => (row.source === "library" ? [row.track] : [])),
  );
  const tracks = new Map<L, number>();
  const videos = new Map<string, number>();
  popular.forEach((song, index) => {
    if (!videos.has(song.videoId)) videos.set(song.videoId, index + 1);
    for (const track of matches(song)) if (!tracks.has(track)) tracks.set(track, index + 1);
  });
  const seenVideos = new Set<string>();
  const ranked = songs
    .filter((row) => {
      if (!context.online || row.source === "library") return true;
      if (seenVideos.has(row.song.videoId)) return false;
      seenVideos.add(row.song.videoId);
      return true;
    })
    .map((row) => ({
      ...row,
      popularRank: row.source === "library" ? tracks.get(row.track) : videos.get(row.song.videoId),
    }));
  // With Library selected only the Library's songs are ranked.
  if (!context.online)
    return ranked
      .map((row) => (row.source === "library" ? row : { ...row, popularRank: undefined }))
      .sort(byRank);
  // Only equal ranks compare names, so a name is folded when first compared, once.
  const names = new Map<(typeof ranked)[number], string>();
  const nameOf = (row: (typeof ranked)[number]): string => {
    let name = names.get(row);
    if (name === undefined) {
      name = sortKey(row.source === "library" ? row.track.title : row.song.title);
      names.set(row, name);
    }
    return name;
  };
  ranked.sort((a, b) => byRank(a, b) || compareStrings(nameOf(a), nameOf(b)));
  return ranked.map((row, index) => ({
    ...row,
    popularRank: row.popularRank === undefined ? undefined : index + 1,
  }));
};

/**
 * A YouTube Music artist page's songs ranked as its Popular shows them: the page lists every song
 * of the artist in YouTube Music's order, so each row's rank is its place in that list (1, 2, 3…),
 * which In Library keeps with its gaps. Returns fresh rows.
 */
export const ytArtistPageRanks = <R extends MixedSong<YtSong, unknown>>(
  rows: readonly R[],
): (R & { readonly popularRank: number })[] =>
  rows.map((row, index) => ({ ...row, popularRank: index + 1 }));

/**
 * The leading cell of an artist page's song row, whatever the page was read from: while its list
 * is [ranked] (Popular with YouTube Music's list known, or a YouTube Music artist's list itself),
 * every row keeps the rank's cell so the covers line up, empty for a song without a rank; under
 * another sort only a song that still has a rank keeps it, and the rest lead with their cover.
 */
export const artistSongLeading = (rank: number | undefined, ranked: boolean): SongRowLeading =>
  ranked || rank !== undefined ? { kind: "rankedCover", number: rank } : { kind: "cover" };

/** What the In Library filter shows of an artist's ranked songs. */
export type InLibraryFilter<R> = {
  /** Whether the pill shows: the rows mix Library songs with ones the filter drops. */
  readonly offered: boolean;
  readonly rows: readonly R[];
};

/**
 * In Library over [rows] (`artistSongOrder`'s output): a row is in the Library
 * when it's a Library song (a file or a missing song) or a stream whose video
 * id is in [favoritesWithoutFile]. Offered only when the rows hold a Library
 * song and a row the filter would drop; then, with [on], the Library's rows,
 * ranks kept with their gaps. Otherwise [rows] come back unchanged.
 */
export const artistLibraryRows = <R extends MixedSong<YtSong, unknown>>(
  rows: readonly R[],
  favoritesWithoutFile: ReadonlySet<string>,
): readonly R[] =>
  rows.filter((row) => row.source === "library" || favoritesWithoutFile.has(row.song.videoId));

export const inLibraryFilter = <R extends MixedSong<YtSong, unknown>>(
  rows: readonly R[],
  favoritesWithoutFile: ReadonlySet<string>,
  on: boolean,
): InLibraryFilter<R> => {
  const kept = artistLibraryRows(rows, favoritesWithoutFile);
  const offered = kept.length > 0 && kept.length < rows.length;
  return { offered, rows: offered && on ? kept : rows };
};
