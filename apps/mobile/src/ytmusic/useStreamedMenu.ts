import type { MixedSong } from "@wave/core";
import type { SongRow } from "@wave/client";

import { useLocalisation } from "@/localisation/localisation";
import type { NativeYtSong } from "@/native/waveYtMusic";
import type { MenuChoice } from "@/overlay/MenuChoices";
import {
  runMixedSongsAction,
  type MixedSongsAction,
  type MixedSongsSource,
} from "@/playback/mixedSongsActions";

import { toggleDownloadGroup } from "./DownloadGroupControls";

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
