/**
 * Try Again on a playlist's "N unavailable" line (docs/spec.md, YT Music,
 * "Unavailable entries"): which of its unavailable entries are searched on
 * YouTube Music once more, and what each answer settles.
 */

import { catalogueOf, type AppLanguage } from "./localisation.ts";
import {
  firstAdded,
  playlistSongKey,
  type AddedEntry,
  type PlaylistItem,
  type PlaylistSong,
  type UnavailableSong,
} from "./playlistEntries.ts";
import {
  artistNames,
  spotifySearchQuery,
  spotifyYtMatch,
  type YtSongSearch,
} from "./spotifyImport.ts";
import type { YtSong } from "./ytMusic.ts";

/** One search Try Again asks: the entry, the song its source listed, and what is sent. */
export interface TryAgainSearch {
  readonly itemId: number;
  readonly song: UnavailableSong;
  /** The song's title and artists, as an import searched it (`spotifySearchQuery`). */
  readonly query: string;
}

/**
 * What Try Again searches of a playlist holding [entries] (in playlist
 * order): each entry a source listed that wasn't found on YouTube Music,
 * in that order. A local file on Spotify with no artist is never searched.
 */
export const tryAgainSearches = <S extends YtSong, L>(
  entries: readonly (PlaylistItem<S, L> & { readonly itemId: number })[],
): TryAgainSearch[] =>
  entries.flatMap((entry) =>
    entry.source === "unavailable" &&
    entry.song.reason === "notFound" &&
    artistNames(entry.song.artists).length > 0
      ? [{ itemId: entry.itemId, song: entry.song, query: spotifySearchQuery(entry.song) }]
      : [],
  );

/** A Try Again search and YouTube Music's answer to it. */
export interface TryAgainAnswered<S extends YtSong> {
  readonly search: TryAgainSearch;
  readonly answer: YtSongSearch<S>;
}

/** What Try Again's answers settle, and how many were found and how many searches failed. */
export interface TryAgainSettled<S extends YtSong> {
  /** Entries found: each becomes its YT Music song in its place. */
  readonly replace: readonly { readonly itemId: number; readonly song: S }[];
  /** The entries of a song found that were added later than its first one: removed rather than doubled. */
  readonly drops: readonly number[];
  readonly found: number;
  readonly failed: number;
}

/**
 * What [answered] settles in a playlist: an entry whose answer has a result that is the
 * recording (the first, by the rules imports use, `spotifyYtMatch`) becomes that YT Music song in
 * its place. A playlist never holds a song twice, so of those that become one song and the
 * entries that are it already ([held]), only the one added first stays (`firstAdded`). An entry
 * no longer [waiting] (by item id: removed meanwhile, or the Library's song) counts as found and
 * changes nothing. An entry not found stays unavailable, and so does one whose search failed
 * (offline, refused, YT Music off), counted as failed.
 */
export const tryAgainSettles = <S extends YtSong>(
  answered: readonly TryAgainAnswered<S>[],
  waiting: ReadonlyMap<number, AddedEntry>,
  held: readonly (AddedEntry & { readonly itemId: number; readonly song: PlaylistSong })[],
): TryAgainSettled<S> => {
  const matches: { itemId: number; song: S; key: string; added: AddedEntry }[] = [];
  let found = 0;
  let failed = 0;
  for (const { search, answer } of answered) {
    if (!answer.ok) {
      failed += 1;
      continue;
    }
    const song = spotifyYtMatch(search.song, answer.songs);
    if (song === null) continue;
    found += 1;
    const added = waiting.get(search.itemId);
    if (added === undefined) continue;
    const key = playlistSongKey({ source: "stream", song });
    matches.push({ itemId: search.itemId, song, key, added });
  }
  const keys = new Set(matches.map(({ key }) => key));
  const already = held.flatMap(({ itemId, song, ...added }) => {
    const key = playlistSongKey(song);
    return keys.has(key) ? [{ itemId, key, added }] : [];
  });
  const first = new Map<string, { readonly itemId: number; readonly added: AddedEntry }>();
  for (const { itemId, key, added } of [...matches, ...already]) {
    const before = first.get(key);
    if (before === undefined || firstAdded(added, before.added) < 0)
      first.set(key, { itemId, added });
  }
  const stays = ({ itemId, key }: { readonly itemId: number; readonly key: string }) =>
    first.get(key)?.itemId === itemId;
  return {
    replace: matches.filter(stays).map(({ itemId, song }) => ({ itemId, song })),
    drops: [...matches, ...already].filter((entry) => !stays(entry)).map(({ itemId }) => itemId),
    found,
    failed,
  };
};

/**
 * What Try Again says once it ends: how many of the [searched] songs were
 * found ("Found 2 of 3"), and how many searches failed, if any.
 */
export const tryAgainNotice = (
  {
    searched,
    found,
    failed,
  }: {
    readonly searched: number;
    readonly found: number;
    readonly failed: number;
  },
  language: AppLanguage = "en",
): string => {
  const text = catalogueOf(language).library.unavailable;
  const line = text.found(found, searched);
  return failed === 0 ? line : `${line} · ${text.searchesFailed(failed)}`;
};
