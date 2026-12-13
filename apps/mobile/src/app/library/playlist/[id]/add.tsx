import { useLocalisation } from "@/localisation/localisation";
import {
  playlistAddVisit,
  playlistSongKey,
  settlePlaylistAddVisit,
  stepPlaylistAddVisit,
  type PlaylistAddVisit,
} from "@wave/core";
import { useLocalSearchParams } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";

import { usePlaylist } from "@/library/hooks";
import {
  PlaylistSongSearch,
  searchedPlaylistSong,
  type SearchedSong,
} from "@/library/PlaylistSongSearch";
import { parseId } from "@/library/routes";
import { addToPlaylist, undoAddToPlaylist } from "@/library/playlists";
import { showError } from "@/overlay/alert";
import { showToast } from "@/overlay/toast";
import type { SongListSelection } from "@/songs/SongList";

/** The focused, song-only search that adds songs to one playlist without playing them. */
export default function AddPlaylistSongsScreen() {
  const { strings } = useLocalisation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const playlistId = parseId(id);
  const detail = usePlaylist(playlistId);
  const playlist = detail?.playlist;
  const [text, setText] = useState("");

  const [visit, setVisit] = useState<PlaylistAddVisit | null>(null);
  // The visit every tap and settled write reads and updates, ahead of renders.
  const visitRef = useRef<PlaylistAddVisit | null>(null);
  const initialVisit = useMemo(() => {
    if (detail?.items === undefined) return null;
    return playlistAddVisit(
      detail.items.map((entry) => {
        if (entry.source === "library")
          return { source: "library", trackId: entry.track.id } as const;
        if (entry.source === "stream") return { source: "stream", song: entry.song } as const;
        if (entry.source === "unsearched")
          return { source: "unsearched", song: entry.song } as const;
        return { source: "unavailable", song: entry.song } as const;
      }),
    );
  }, [detail]);
  const shownVisit = visit ?? initialVisit;
  const updateVisit = useCallback((next: PlaylistAddVisit) => {
    visitRef.current = next;
    setVisit(next);
  }, []);

  const toggle = useCallback(
    async (song: SearchedSong) => {
      const current = visitRef.current ?? initialVisit;
      if (current === null) return;
      const playlistSong = searchedPlaylistSong(song);
      const step = stepPlaylistAddVisit(current, playlistSong);
      if (step.action === "none") return;
      updateVisit(step.visit);
      const settle = (outcome: "done" | "failed" | "held") => {
        const now = visitRef.current;
        if (now !== null) updateVisit(settlePlaylistAddVisit(now, playlistSong, outcome));
      };
      try {
        if (step.action === "add") {
          const answer = await addToPlaylist(playlistId, [playlistSong]);
          if (answer.added > 0) {
            settle("done");
            void showToast(strings.playlists.addedToPlaylist(playlist?.name ?? ""));
          } else settle("held");
        } else {
          await undoAddToPlaylist(playlistId, playlistSong);
          settle("done");
        }
      } catch (error) {
        settle("failed");
        void showError(strings.playlists.couldntAdd, error);
      }
    },
    [initialVisit, playlistId, playlist, strings, updateVisit],
  );

  const selection = useMemo<SongListSelection<SearchedSong>>(
    () => ({
      selecting: true,
      isChecked: (song) => {
        const current = shownVisit;
        if (current === null) return false;
        const key = playlistSongKey(searchedPlaylistSong(song));
        return current.alreadyIn.has(key) || current.added.has(key);
      },
      toggle: (song) => void toggle(song),
      start: (song) => void toggle(song),
    }),
    [shownVisit, toggle],
  );
  return (
    <PlaylistSongSearch
      heading={playlist?.name ?? strings.playlists.addSongs}
      text={text}
      onChange={setText}
      autoFocus
      selection={selection}
      onPick={(song) => void toggle(song)}
      extraData={shownVisit}
    />
  );
}
