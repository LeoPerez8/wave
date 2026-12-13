import { useLocalisation } from "@/localisation/localisation";
import { unavailableSearchQuery } from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useRef, useState } from "react";

import { router } from "@/lib/timingRouter";
import { usePlaylist } from "@/library/hooks";
import {
  PlaylistSongSearch,
  searchedPlaylistSong,
  type SearchedSong,
} from "@/library/PlaylistSongSearch";
import { parseId } from "@/library/routes";
import { replacePlaylistEntry } from "@/library/playlists";
import { showError } from "@/overlay/alert";
import { showToast } from "@/overlay/toast";

/**
 * Replace… on a playlist's unavailable or unsearched entry: a song-only
 * search, opened on the entry's title and main artist (Core's
 * `unavailableSearchQuery`), whose tapped song takes the entry's place
 * (Core's `entryReplacement`) and closes it. Leaving without a tap changes
 * nothing.
 */
export default function ReplacePlaylistEntryScreen() {
  const { strings } = useLocalisation();
  const params = useLocalSearchParams<{ id: string; item: string }>();
  const playlistId = parseId(params.id);
  const itemId = parseId(params.item);
  const detail = usePlaylist(playlistId);
  const playlist = detail?.playlist;
  const entry = detail?.items.find((item) => item.itemId === itemId);
  const listed =
    entry?.source === "unavailable" || entry?.source === "unsearched" ? entry.song : null;
  // The search starts on the entry's title and main artist, once the entry is read.
  const [typed, setTyped] = useState<string | null>(null);
  const text = typed ?? (listed === null ? "" : unavailableSearchQuery(listed));

  // One replacement at a time: a second tap while the first is saved does nothing.
  const replacing = useRef(false);
  const choose = useCallback(
    async (song: SearchedSong) => {
      if (replacing.current) return;
      replacing.current = true;
      const name = playlist?.name ?? "";
      try {
        const done = await replacePlaylistEntry({ playlistId, itemId }, searchedPlaylistSong(song));
        if (done.kind === "alreadyIn") {
          void showToast(strings.playlists.alreadyIn(name));
          return;
        }
        if (done.kind === "replace") void showToast(strings.playlists.replaced(name));
        router.back();
      } catch (error) {
        void showError(strings.playlists.couldntReplace, error);
      } finally {
        replacing.current = false;
      }
    },
    [playlistId, itemId, playlist, strings],
  );
  return (
    <PlaylistSongSearch
      heading={strings.playlists.replaceSong}
      subheading={listed === null ? undefined : strings.playlists.replacing(listed.title)}
      text={text}
      onChange={setTyped}
      onPick={(song) => void choose(song)}
    />
  );
}
