import type { MixedSong } from "@wave/core";
import { songHasFile, type SongRow } from "@wave/client";
import type { DownloadsOf } from "@wave/client/db/removeDownloads";
import { useMemo } from "react";

import { removeListDownloads, useRemoveDownloadsLine } from "@/library/removeListDownloads";
import { useLocalisation } from "@/localisation/localisation";
import type { NativeYtSong } from "@/native/waveYtMusic";
import type { MenuChoice } from "@/overlay/MenuChoices";
import {
  runMixedSongsAction,
  type MixedSongsAction,
  type MixedSongsSource,
} from "@/playback/mixedSongsActions";

import { toggleDownloadGroup } from "./DownloadGroupControls";

/** The Library songs [songs] all are, as files here; null when one isn't. */
const filesOf = (
  songs: readonly MixedSong<NativeYtSong, SongRow>[],
): Extract<DownloadsOf, { kind: "tracks" }> | null => {
  const trackIds = songs.flatMap((song) =>
    song.source === "library" && songHasFile(song.track) ? [song.track.id] : [],
  );
  return songs.length > 0 && trackIds.length === songs.length ? { kind: "tracks", trackIds } : null;
};

/**
 * Remove Downloads in a streamed [kind]'s menu, once all of [songs] are files here; null until
 * then. What it frees shows under it once read.
 */
export const useStreamedRemoval = (
  kind: "ytPlaylist" | "album",
  songs: readonly MixedSong<NativeYtSong, SongRow>[],
  label: string,
  close: () => void,
): MenuChoice | null => {
  const list = useMemo(() => filesOf(songs), [songs]);
  const line = useRemoveDownloadsLine(list);
  if (list === null) return null;
  return {
    action: "removeDownloads",
    label,
    line,
    onPress: () => {
      close();
      void removeListDownloads(list, kind);
    },
  };
};

/**
 * What a YouTube Music album's, artist's and playlist's menus share: entries that close the
 * sheet and then act on [songs], the songs [from] plays (the Library's files, the rest streamed).
 */
export const useStreamedMenu = (
  from: MixedSongsSource,
  songs: readonly MixedSong<NativeYtSong, SongRow>[],
  close: () => void,
) => {
  const { strings } = useLocalisation();
  const { labels, playLabels } = strings.itemActions;
  const closing = (action: () => void) => () => {
    close();
    action();
  };
  /** The entry [action], which closes the sheet and runs [run]. */
  const choice = (
    action: MenuChoice["action"] & keyof typeof labels,
    run: () => void,
  ): MenuChoice => ({ action, label: labels[action], onPress: closing(run) });
  return {
    strings,
    closing,
    choice,
    /** Play Next, Add to Queue, Magic Queue or Add to Playlist, for the songs. */
    songsChoice: (action: MixedSongsAction) =>
      choice(action, () => runMixedSongsAction(action, from, songs)),
    /** Pause or Resume Downloads, for the download group [group]. */
    downloadsChoice: (action: "pauseDownloads" | "resumeDownloads", group: string) =>
      choice(action, () => toggleDownloadGroup(group, action === "resumeDownloads")),
    /** The sheet's Play and Shuffle, playing with [run]. */
    play: (run: (shuffle: boolean) => void) => ({
      run: (shuffle: boolean) => {
        close();
        run(shuffle);
      },
      shuffleLabel: playLabels.shuffle,
    }),
  };
};
