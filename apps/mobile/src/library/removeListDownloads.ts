import { currentEntry, removeDownloadsLine } from "@wave/core";
import type { DownloadsOf } from "@wave/client/db/removeDownloads";
import { useContext, useEffect, useState } from "react";

import { currentLocalisation } from "@/localisation/localisation";
import { online } from "@/native/waveNative";
import { afterCardDrawn } from "@/overlay/afterCardDrawn";
import { showAlert, showError } from "@/overlay/alert";
import { OverlayId } from "@/overlay/overlay";
import { streamPlayingInstead } from "@/playback/actions";
import { queueState } from "@/playback/Queue";
import { ytMusicEnabled } from "@/settings/ytMusic";

import { deleteConfirmedSongs } from "./deleteSongs";
import { currentFavoriteIds, currentFavoriteWithoutFileVideos } from "./favorites";
import { LibraryStore } from "./LibraryStore";
import { createRemoveDownloads, readRemoval, type RemoveDownloadsPorts } from "./removeDownloads";
import { appRuntime } from "./runtime";

const reads: Pick<RemoveDownloadsPorts, "read" | "stars"> = {
  read: (list) =>
    appRuntime
      // oxlint-disable-next-line react/rules-of-hooks -- Effect service access.
      .runPromise(LibraryStore.use((store) => store.listDownloads(list)))
      .then(({ songs }) => songs),
  stars: () =>
    Promise.all([currentFavoriteIds(), currentFavoriteWithoutFileVideos()]).then(
      ([ids, videos]) => ({ ids, videos }),
    ),
};

/** Remove Downloads in a playlist's or album's menu (`createRemoveDownloads`). */
export const removeListDownloads = createRemoveDownloads({
  ...reads,
  online,
  ytMusicOn: ytMusicEnabled,
  language: () => currentLocalisation().language,
  ask: async (alert) => (await showAlert(alert)) === "action",
  failed: (error) =>
    showError(currentLocalisation().strings.playbackText.couldntLoadTheSongs, error),
  playing: () => currentEntry(queueState.get())?.trackId ?? null,
  leaving: (track) =>
    appRuntime
      // oxlint-disable-next-line react/rules-of-hooks -- Effect service access.
      .runPromise(LibraryStore.use((store) => store.leavingSong(track.id)))
      .catch(() => null),
  deleteSongs: deleteConfirmedSongs,
  streamInstead: streamPlayingInstead,
});

/** Holds the line's height until it's read, so the rows under it never move (#1644). */
const UNREAD_LINE = "\u00A0";

/**
 * What Remove Downloads frees of [list], under its label in the menu this renders in: read once
 * the menu's first frame is drawn, blank until then. Null reads nothing.
 */
export function useRemoveDownloadsLine(list: DownloadsOf | null): string {
  const [line, setLine] = useState(UNREAD_LINE);
  const card = useContext(OverlayId);
  useEffect(() => {
    if (list === null) return;
    let open = true;
    const stop = afterCardDrawn(card, () => {
      void readRemoval(list, reads).then(
        (removal) => {
          if (open) setLine(removeDownloadsLine(removal, currentLocalisation().language));
        },
        // The tap reads again, and says when it can't.
        () => {},
      );
    });
    return () => {
      open = false;
      stop();
    };
  }, [card, list]);
  return line;
}
