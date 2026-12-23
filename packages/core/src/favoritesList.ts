/**
 * Library › Favorites (docs/spec.md, Favorites): the Library's starred songs
 * and the favorites without a file (`favoritesWithoutFile.ts`) in one list,
 * most recently starred first until the owner sorts it otherwise. A favorite
 * without a file is listed as a playlist's YT Music entry is (a song to
 * stream, an unsearched song, or an unavailable one), so it shows, plays and
 * has its menu as one.
 */

import { playedAgo } from "./artistStats.ts";
import type { Catalogue } from "./catalogueEn.ts";
import type { FavoriteWithoutFile } from "./favoritesWithoutFile.ts";
import type { IndexEntry } from "./browse.ts";
import { sortKey } from "./library.ts";
import type { StoredPlaylistSong } from "./playlistEntries.ts";
import {
  songSpineEntries,
  songSpineKeys,
  sortSongs,
  type SongSort,
  type SortableSong,
} from "./songSort.ts";
import { recordingKey } from "./sync.ts";

/** A starred Library song as the list sorts it: its track and when it was starred. */
export interface StarredSong extends SortableSong {
  readonly id: number;
  readonly starredAt: number;
}

/** A favorite without a file as the list holds it: its song, its id and when it was starred. */
export type FavoriteWithoutFileEntry = StoredPlaylistSong & {
  readonly favoriteId: string;
  readonly starredAt: number;
};

/** One of the Favorites list's songs: a Library song, or a favorite without a file. */
export type FavoriteEntry<L extends StarredSong = StarredSong> =
  { readonly source: "library"; readonly track: L } | FavoriteWithoutFileEntry;

const withoutFileEntry = ({
  id,
  song,
  addedAt,
}: FavoriteWithoutFile): FavoriteWithoutFileEntry => ({
  ...song,
  favoriteId: id,
  starredAt: addedAt,
});

/**
 * The Favorites list: [library]'s starred songs and the favorites without a
 * file [withoutFile], each given newest star first (as the store reads them),
 * merged most recently starred first; a Library song first on the same date.
 */
export const favoriteEntries = <L extends StarredSong>(
  library: readonly L[],
  withoutFile: readonly FavoriteWithoutFile[],
): FavoriteEntry<L>[] => {
  const entries: FavoriteEntry<L>[] = [];
  let next = 0;
  const takeWithoutFile = (starredAfter: number): void => {
    for (let favorite = withoutFile[next]; favorite !== undefined; favorite = withoutFile[next]) {
      if (favorite.addedAt <= starredAfter) return;
      entries.push(withoutFileEntry(favorite));
      next++;
    }
  };
  for (const track of library) {
    takeWithoutFile(track.starredAt);
    entries.push({ source: "library", track });
  }
  takeWithoutFile(Number.NEGATIVE_INFINITY);
  return entries;
};

/** The entry's key in the list: a Library song's track id, or a favorite without a file's id. */
export const favoriteEntryKey = (entry: FavoriteEntry<StarredSong>): string =>
  entry.source === "library" ? String(entry.track.id) : entry.favoriteId;

/** Below every Library album: a song without a file has none of the Library's. */
const NO_ALBUM = -1;

/**
 * What a favorite without a file sorts as: its title, first artist and
 * album as the Library files names (`sortKey`), and, having no file, its
 * star as when it was added.
 */
const sortableWithoutFile = (entry: FavoriteWithoutFileEntry): SortableSong => ({
  titleSort: sortKey(entry.song.title),
  artistSort: sortKey(entry.song.artists[0] ?? ""),
  albumSort: sortKey(entry.song.album ?? ""),
  albumId: NO_ALBUM,
  discNumber: null,
  trackNumber: null,
  addedAt: entry.starredAt,
  path: null,
  starredAt: entry.starredAt,
});

/** The sort fields of [entry]: a Library song's own, or what a favorite without a file sorts as. */
const sortable = <L extends StarredSong>(entry: FavoriteEntry<L>): SortableSong =>
  entry.source === "library" ? entry.track : sortableWithoutFile(entry);

/** When a favorite's latest counted play started (epoch ms), or undefined when it never played. */
export type LastPlayedOf<L extends StarredSong> = (entry: FavoriteEntry<L>) => number | undefined;

const NEVER_PLAYED: LastPlayedOf<StarredSong> = () => undefined;

/**
 * [entries] in [sort]'s order (Core's `sortSongs`), both kinds together. A
 * Library song sorts as its own row, uncopied, except under Last played, which
 * reads each favorite's latest counted play from [lastPlayedOf].
 */
export const sortFavoriteEntries = <L extends StarredSong>(
  entries: readonly FavoriteEntry<L>[],
  sort: SongSort,
  lastPlayedOf: LastPlayedOf<L> = NEVER_PLAYED,
): FavoriteEntry<L>[] => {
  const keyOf =
    sort.key === "lastPlayed"
      ? (entry: FavoriteEntry<L>): SortableSong => ({
          ...sortable(entry),
          lastPlayedAt: lastPlayedOf(entry),
        })
      : sortable;
  const entryOf = new Map(entries.map((entry) => [keyOf(entry), entry]));
  return sortSongs([...entryOf.keys()], sort).flatMap((song) => entryOf.get(song) ?? []);
};

/**
 * The counted plays (Core's `isCountedPlay`, BlackPlayer's imported ones included) Favorites' Last
 * played reads, each map holding the latest one's start (epoch ms):
 * - by Library track id, a song downloaded from YT Music counting its plays from when it streamed;
 * - by YT Music video id;
 * - by `favoritePlayKey` of the play's recording key, for a favorite without a file whose song
 *   left the Library.
 */
export interface FavoritePlays {
  readonly byTrack: ReadonlyMap<number, number>;
  readonly byVideo: ReadonlyMap<string, number>;
  readonly byRecording: ReadonlyMap<string, number>;
}

const RECORDING_SEPARATOR = "\u001f";

/**
 * The parts of a recording key (`recordingKey`) before its disc and track number: the album's
 * two (`albumKey`: title, album artist) and the song's title.
 */
const SONG_PARTS = 3;

/**
 * A recording key (`recordingKey`) without its disc and track number: a favorite without a file
 * knows its album and title but not where on the album it is. Looser than the key, which only
 * Last played's order uses, never Stats.
 */
export const favoritePlayKey = (key: string): string =>
  key.split(RECORDING_SEPARATOR).slice(0, SONG_PARTS).join(RECORDING_SEPARATOR);

const latest = (...plays: readonly (number | undefined)[]): number | undefined => {
  let last: number | undefined;
  for (const at of plays) if (at !== undefined && (last === undefined || at > last)) last = at;
  return last;
};

/**
 * When [entry] last played, from [plays]: a Library song by its track; a favorite without a file
 * by its video, and by its song's title, first artist and album, which finds the plays from when
 * its file was in the Library.
 */
export const favoriteLastPlayed = <L extends StarredSong>(
  entry: FavoriteEntry<L>,
  plays: FavoritePlays,
): number | undefined => {
  if (entry.source === "library") return plays.byTrack.get(entry.track.id);
  const { song } = entry;
  const key = recordingKey({
    title: song.title,
    album: song.album ?? null,
    albumArtist: song.artists[0] ?? "",
    discNumber: null,
    trackNumber: null,
  });
  return latest(
    entry.source === "stream" ? plays.byVideo.get(entry.song.videoId) : undefined,
    plays.byRecording.get(favoritePlayKey(key)),
  );
};

/**
 * What [entry]'s row shows on the right under Last played, in the length's place: how long ago it
 * last played ("6 months ago", "just now", "yesterday"; Stats' `playedAgo`). Undefined when it
 * never played: the row keeps its length, and its group's head says it never played.
 */
export const favoriteLastPlayedLabel = <L extends StarredSong>(
  entry: FavoriteEntry<L>,
  plays: FavoritePlays,
  now: number,
  strings: Catalogue,
): string | undefined => {
  const at = favoriteLastPlayed(entry, plays);
  return at === undefined ? undefined : playedAgo(at, now, strings);
};

/** A run of Last played's list: the favorites never played, or those played. */
export interface LastPlayedGroup {
  readonly kind: "never" | "played";
  /** Its favorites' count. */
  readonly count: number;
  /** Its first favorite's index in the sorted list. */
  readonly from: number;
}

/**
 * Last played's groups over [sorted] (in [sort]'s order, `sortFavoriteEntries`): never played
 * first for oldest first, last for newest first, a group with no favorite left out. Empty for any
 * other sort, which has no groups.
 */
export const lastPlayedGroups = <L extends StarredSong>(
  sorted: readonly FavoriteEntry<L>[],
  sort: SongSort,
  lastPlayedOf: LastPlayedOf<L>,
): readonly LastPlayedGroup[] => {
  if (sort.key !== "lastPlayed") return [];
  const never = sorted.filter((entry) => lastPlayedOf(entry) === undefined).length;
  const played = sorted.length - never;
  const groups: LastPlayedGroup[] = sort.descending
    ? [
        { kind: "played", count: played, from: 0 },
        { kind: "never", count: never, from: played },
      ]
    : [
        { kind: "never", count: never, from: 0 },
        { kind: "played", count: played, from: never },
      ];
  return groups.filter(({ count }) => count > 0);
};

/**
 * What each of [entries] (already in [sort]'s order) is filed under on the
 * A–Z spine (Core's `songSpineKeys`), both kinds alike; undefined when the
 * sort has no spine.
 */
export const favoriteSpineKeys = <L extends StarredSong>(
  entries: readonly FavoriteEntry<L>[],
  sort: SongSort,
): readonly string[] | undefined => songSpineKeys(entries.map(sortable), sort);

/** The spine of [entries] (already in [sort]'s order), both kinds alike (Core's `songSpineEntries`). */
export const favoriteSpineEntries = <L extends StarredSong>(
  entries: readonly FavoriteEntry<L>[],
  sort: SongSort,
): readonly IndexEntry[] => songSpineEntries(entries.map(sortable), sort);
