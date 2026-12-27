import { RADIUS } from "@wave/core";
import {
  entryDivider,
  joinArtists,
  tryAgainSearches,
  unavailableEntryActionLabel,
  unavailableEntryActions,
  unavailableEntryView,
  unavailableSearchQuery,
  type PlaylistPlace,
  type UnavailableEntryAction,
  type UnavailableSong,
} from "@wave/core";
import { useMemo } from "react";
import { View } from "react-native";

import { Artwork } from "@/catalog/Artwork";
import { MENU_COVER, MenuArtwork } from "@/overlay/MenuArtwork";
import { TextButton } from "@/components/TextButton";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import { CardEntries } from "@/overlay/CardEntries";
import { CardHeading, CardHeadingLines } from "@/overlay/CardHeading";
import { useOverlayFlow } from "@/overlay/flow";
import { MenuChoices, type MenuChoice } from "@/overlay/MenuChoices";
import { MenuRow } from "@/overlay/MenuRow";
import { openOverlay } from "@/overlay/overlay";
import { showToast } from "@/overlay/toast";
import { openSearch } from "@/search/queryRequest";
import { useTabBar } from "@/settings/tabBar";
import { useYtMusicEnabled } from "@/settings/ytMusic";

import type { PlaylistEntryRow } from "@wave/client";
import { useRemovalPlaylistName } from "@/playback/songRemovalLines";
import { removePlaylistEntry } from "./playlists";
import { tryAgainUnavailable, useTryingAgain } from "./tryAgainUnavailable";

/** Tapping an unavailable entry says why it doesn't play (Core's `unavailableEntryView`). */
export const explainUnavailable = (song: UnavailableSong): void => {
  void showToast(unavailableEntryView(song, currentLocalisation().language).notice);
};

/**
 * Opens an unavailable entry's long-press menu as a sheet: Remove from
 * Playlist, and Search while Search is on the tab bar, which opens it with
 * the song's title and main artist (Core's `unavailableEntryActions`,
 * `unavailableSearchQuery`).
 */
export const openUnavailableEntryActions = (
  song: UnavailableSong,
  playlistItem?: PlaylistPlace,
  extraEntries: readonly MenuChoice[] = [],
): void => {
  openOverlay({
    label: song.title,
    anchor: pressedRect(),
    sheet: true,
    render: (close) => (
      <UnavailableEntryMenu
        song={song}
        playlistItem={playlistItem}
        extraEntries={extraEntries}
        close={close}
      />
    ),
  });
};

const run = (
  action: UnavailableEntryAction,
  song: UnavailableSong,
  playlistItem?: PlaylistPlace,
): void => {
  switch (action) {
    case "removeFromPlaylist":
      if (playlistItem !== undefined) removePlaylistEntry(playlistItem);
      return;
    case "search":
      openSearch(unavailableSearchQuery(song));
      return;
  }
};

/** The menu card: the song as its row shows it, then its entries. */
function UnavailableEntryMenu({
  song,
  playlistItem,
  extraEntries,
  close,
}: {
  extraEntries: readonly MenuChoice[];
  song: UnavailableSong;
  playlistItem: PlaylistPlace | undefined;
  close: () => void;
}) {
  const ytMusic = useYtMusicEnabled();
  const { language } = useLocalisation();
  const search = useTabBar().includes("search");
  const playlist = useRemovalPlaylistName(playlistItem?.playlistId);
  const entries = unavailableEntryActions({ search }).filter(
    (action) => playlistItem !== undefined || action !== "removeFromPlaylist",
  );
  const choose = (index: number) => {
    const action = entries[index];
    if (action === undefined) return;
    close();
    run(action, song, playlistItem);
  };
  const flow = useOverlayFlow();
  return (
    <>
      <CardHeading>
        <MenuArtwork title={song.title} uri={ytMusic ? (song.artworkUrl ?? undefined) : undefined}>
          <View className="opacity-45">
            <Artwork
              identity={{ title: song.title, artist: song.artists.join(", "), album: song.album }}
              uri={ytMusic ? (song.artworkUrl ?? undefined) : undefined}
              size={MENU_COVER}
              radius={RADIUS.row}
            />
          </View>
        </MenuArtwork>
        <CardHeadingLines
          title={song.title}
          subtitle={joinArtists(song.artists) || unavailableEntryView(song, language).line}
        />
      </CardHeading>
      <CardEntries>
        {entries.map((action, index) => (
          <MenuRow
            key={action}
            action={action}
            label={unavailableEntryActionLabel(action, language)}
            line={action === "removeFromPlaylist" ? playlist : undefined}
            onPress={() => choose(index)}
            divider={entryDivider(index, entries.length, flow)}
          />
        ))}
      </CardEntries>
      {extraEntries.length > 0 && (
        <MenuChoices
          cards={[]}
          entries={extraEntries.map((entry) => ({
            ...entry,
            onPress: () => {
              close();
              entry.onPress();
            },
          }))}
        />
      )}
    </>
  );
}

/**
 * Try Again under a playlist's count line, while YT Music is on and it has
 * unavailable entries that can be searched again (Core's `tryAgainSearches`;
 * never a local file with no artist): it searches them once more, and
 * reads "Searching…", not tappable, until it ends.
 */
export function UnavailableTryAgain({
  playlistId,
  items,
}: {
  playlistId: number;
  items: readonly PlaylistEntryRow[] | undefined;
}) {
  const ytMusic = useYtMusicEnabled();
  const { strings } = useLocalisation();
  const trying = useTryingAgain(playlistId);
  const searchable = useMemo(
    () => items !== undefined && tryAgainSearches(items).length > 0,
    [items],
  );
  if (!ytMusic || !(searchable || trying)) return null;
  return (
    <View className="flex-row items-center">
      <TextButton
        label={trying ? strings.library.searching : strings.library.tryAgain}
        disabled={trying}
        onPress={() => {
          if (items !== undefined) tryAgainUnavailable(playlistId, items);
        }}
      />
    </View>
  );
}
