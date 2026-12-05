import {
  entryDivider,
  PLAYLIST_SONG_SORTS,
  playlistSongSortLabelFor,
  sortPlaylistSongs,
  type PlaylistSongSort,
  type ReleaseAnswer,
} from "@wave/core";
import IconArrowsSort from "@tabler/icons-react-native/IconArrowsSort";
import { IconButton } from "@/components/IconButton";
import { CardChoiceRow } from "@/catalog/CardChoiceRow";
import { CardEntries } from "@/overlay/CardEntries";
import { openOverlay } from "@/overlay/overlay";
import { useOverlayFlow } from "@/overlay/flow";
import { showToast } from "@/overlay/toast";
import { pressedRect } from "@/motion/pressedRect";
import { useLocalisation } from "@/localisation/localisation";
import type { PlaylistEntryRow } from "@wave/client";
import { playlistSongSetting, usePlaylistSongSort } from "./playlistSongSetting";
import { ensureReleaseNotice } from "./releaseDates";
import { entryReleaseSong, releaseSongDate } from "./releaseSong";

/**
 * [entries] in [sort]'s order (Core's `sortPlaylistSongs`), each read as release dates read it
 * (`entryReleaseSong`). [answers] and [typed] default to the stored ones; a memo passes the
 * values it re-renders on.
 */
export const orderPlaylistEntries = (
  entries: readonly PlaylistEntryRow[],
  sort: PlaylistSongSort,
  answers?: Readonly<Record<string, ReleaseAnswer>>,
  typed?: Readonly<Record<string, string>>,
) =>
  sortPlaylistSongs(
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
  ).map(({ entry }) => entry);

function PlaylistSortChoices({
  choices,
  current,
  label,
  close,
  choose,
}: {
  choices: typeof PLAYLIST_SONG_SORTS;
  current: PlaylistSongSort;
  label: (sort: PlaylistSongSort) => string;
  close: () => void;
  choose: (sort: PlaylistSongSort) => Promise<void>;
}) {
  const flow = useOverlayFlow();
  return (
    <CardEntries>
      {choices.map((sort, index) => (
        <CardChoiceRow
          divider={entryDivider(index, choices.length, flow)}
          key={label(sort)}
          label={label(sort)}
          selected={sort.key === current.key && sort.descending === current.descending}
          onPress={async () => {
            close();
            await choose(sort);
          }}
        />
      ))}
    </CardEntries>
  );
}

export function PlaylistSongSortButton({ id }: { id: string }) {
  const setting = playlistSongSetting(id);
  const current = usePlaylistSongSort(id);
  const { strings, language } = useLocalisation();
  const choices = PLAYLIST_SONG_SORTS;
  const label = playlistSongSortLabelFor(language);
  return (
    <IconButton
      icon={IconArrowsSort}
      label={strings.library.sortButton(label(current))}
      opensMenu
      onPress={() =>
        openOverlay({
          label: strings.library.sortBy,
          anchor: pressedRect(),
          render: (close) => (
            <PlaylistSortChoices
              choices={choices}
              current={current}
              label={label}
              close={close}
              choose={async (sort) => {
                if (sort.key === "releaseDate") await ensureReleaseNotice();
                if (!setting.set(sort)) void showToast(strings.playlists.sortsFull);
              }}
            />
          ),
        })
      }
    />
  );
}
