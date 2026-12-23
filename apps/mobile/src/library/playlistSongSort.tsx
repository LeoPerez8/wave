import {
  PLAYLIST_SONG_SORTS,
  playlistSongSortLabelFor,
  playlistSpineEntries,
  sortPlaylistSongs,
  type PlaylistSongSort,
  type ReleaseAnswer,
} from "@wave/core";
import IconArrowsSort from "@tabler/icons-react-native/IconArrowsSort";
import { IconButton } from "@/components/IconButton";
import { showToast } from "@/overlay/toast";
import { useLocalisation } from "@/localisation/localisation";
import type { PlaylistEntryRow } from "@wave/client";
import { playlistSongSetting, usePlaylistSongSort } from "./playlistSongSetting";
import { ensureReleaseNotice } from "./releaseDates";
import { openSortMenu } from "./SortMenu";
import { entryReleaseSong, releaseSongDate } from "./releaseSong";

/**
 * [entries] in [sort]'s order (Core's `sortPlaylistSongs`), each read as release dates read it
 * (`entryReleaseSong`). [answers] and [typed] default to the stored ones; a memo passes the
 * values it re-renders on. Under a date sort they come with their date spine
 * (`playlistSpineEntries`), from the dates the sort just read.
 */
export const orderPlaylistEntries = (
  entries: readonly PlaylistEntryRow[],
  sort: PlaylistSongSort,
  answers?: Readonly<Record<string, ReleaseAnswer>>,
  typed?: Readonly<Record<string, string>>,
) => {
  const sorted = sortPlaylistSongs(
    entries.map((entry) => {
      const song = entryReleaseSong(entry);
      return {
        ...song,
        entry,
        album: song.album ?? "",
        addedAt: entry.addedAt ?? 0,
        releaseDate: sort.key === "releaseDate" ? releaseSongDate(song, answers, typed) : null,
      };
    }),
    sort,
  );
  return { items: sorted.map(({ entry }) => entry), spine: playlistSpineEntries(sorted, sort) };
};

export function PlaylistSongSortButton({ id }: { id: string }) {
  const setting = playlistSongSetting(id);
  const current = usePlaylistSongSort(id);
  const { strings, language } = useLocalisation();
  const label = playlistSongSortLabelFor(language);
  const choose = async (sort: PlaylistSongSort) => {
    if (sort.key === "releaseDate") await ensureReleaseNotice();
    if (!setting.set(sort)) void showToast(strings.playlists.sortsFull);
  };
  return (
    <IconButton
      icon={IconArrowsSort}
      label={strings.library.sortButton(label(current))}
      opensMenu
      onPress={() => openSortMenu(PLAYLIST_SONG_SORTS, current, (sort) => void choose(sort))}
    />
  );
}
