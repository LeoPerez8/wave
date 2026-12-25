import {
  isMagicQueue,
  jamPlaylist,
  magicSessionIsJam,
  queuePlaylist,
  type MagicSession,
} from "@wave/core";

import { currentLocalisation } from "@/localisation/localisation";
import { offerImportUndo, saveImportedPlaylist } from "@/library/importPlaylists";
import { createPlaylist, playlistNames } from "@/library/playlists";
import { openPlaylist } from "@/library/routes";
import { leaveNowPlayingFor } from "@/nowPlaying/leaveNowPlaying";
import { showError } from "@/overlay/alert";
import { followUp } from "@/overlay/overlay";
import { showToast } from "@/overlay/toast";

import { magicSession } from "./magicSessionStore";
import type { SaveQueueEntry } from "./playingSongCardRows";
import { queueState } from "./Queue";
import { queuedYtSong, queueTracks, type QueuedYtSong } from "./queueTracks";

/** The Jam the queue is, if it is one (Core's `magicSessionIsJam`). */
const playingJam = (): MagicSession | null => {
  const session = magicSession.get();
  return session !== null && magicSessionIsJam(session) && isMagicQueue(session, queueState.get())
    ? session
    : null;
};

/** Opens the saved playlist, from under Now Playing when the toast shows over it. */
const openSaved = (id: number): void => leaveNowPlayingFor(() => openPlaylist(id));

/** The queue's streamed songs as they are now, by queue track id. */
const streamedNow = (): ((trackId: string) => QueuedYtSong | null) => {
  const tracks = queueTracks.get();
  return (trackId) => {
    const track = tracks.get(trackId);
    return track === undefined ? null : queuedYtSong(track);
  };
};

/**
 * Runs [save], then confirms it with a toast that opens the playlist, or shows [failed]. [save]
 * resolves null when it showed a toast of its own.
 */
const saving = (
  save: () => Promise<{ readonly playlistId: number; readonly name: string } | null>,
  failed: "jamSaveFailed" | "queueSaveFailed",
): void => {
  void followUp(async () => {
    try {
      const saved = await save();
      if (saved === null) return;
      const now = currentLocalisation().strings.playbackText;
      void showToast(now.queueSaved(saved.name), {
        label: now.openSavedQueue,
        run: () => openSaved(saved.playlistId),
      });
    } catch (error) {
      await showError(currentLocalisation().strings.playbackText[failed], error);
    }
  });
};

/**
 * Saves [session] as an ordinary playlist (Core's `jamPlaylist`): the queue's songs, played
 * then Up Next, under "Jam · <names>", asking Replace or Keep Both when the name is taken as
 * a saved Discover mix does.
 */
const saveJam = (session: MagicSession): void => {
  const { name, songs } = jamPlaylist(
    session,
    queueState.get().entries.map((entry) => entry.trackId),
    streamedNow(),
    currentLocalisation().strings,
  );
  saving(async () => {
    const saved = await saveImportedPlaylist(name, songs);
    return offerImportUndo(saved) ? null : saved;
  }, "jamSaveFailed");
};

/**
 * Saves the playing song and Up Next, as they are at the tap, as an ordinary playlist
 * (Core's `queuePlaylist`), which gets a number instead of a question when its name is taken.
 */
const saveQueue = (): void => {
  const queue = queueState.get();
  const session = magicSession.get();
  const streamed = streamedNow();
  const date = new Date();
  const { language } = currentLocalisation();
  saving(async () => {
    const names = await playlistNames();
    const { name, songs } = queuePlaylist({ queue, session, streamed, names, date, language });
    return createPlaylist(name, songs);
  }, "queueSaveFailed");
};

/**
 * The playing song's card entry that saves the queue as a playlist: a Jam's own, which leads the
 * card (spec #2118), or any other queue's, in sixth place (spec #2629).
 */
export const saveQueueEntry = (): SaveQueueEntry => {
  const jam = playingJam();
  return {
    place: jam === null ? "sixth" : "first",
    entry: {
      action: "saveAsPlaylist",
      label: currentLocalisation().strings.playbackText.saveQueueAsPlaylist,
      onPress: jam === null ? saveQueue : () => saveJam(jam),
    },
  };
};
