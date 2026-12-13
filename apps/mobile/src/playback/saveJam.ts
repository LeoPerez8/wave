import { isMagicQueue, jamPlaylist, magicSessionIsJam, type MagicSession } from "@wave/core";

import { currentLocalisation } from "@/localisation/localisation";
import { saveImportedPlaylist } from "@/library/importPlaylists";
import { openPlaylist } from "@/library/routes";
import { closeNowPlayingForLink, isNowPlayingShown } from "@/nowPlaying/sheet";
import { showError } from "@/overlay/alert";
import type { MenuChoice } from "@/overlay/MenuChoices";
import { followUp } from "@/overlay/overlay";
import { showToast } from "@/overlay/toast";

import { magicSession } from "./magicSessionStore";
import { queueState } from "./Queue";
import { queuedYtSong, queueTracks } from "./queueTracks";

/** The Jam the queue is, if it is one (Core's `magicSessionIsJam`). */
const playingJam = (): MagicSession | null => {
  const session = magicSession.get();
  return session !== null && magicSessionIsJam(session) && isMagicQueue(session, queueState.get())
    ? session
    : null;
};

/** Opens the saved playlist, from under Now Playing when the toast shows over it. */
const openSaved = (id: number): void => {
  const go = () => openPlaylist(id);
  if (isNowPlayingShown()) closeNowPlayingForLink(go);
  else go();
};

/**
 * Saves [session] as an ordinary playlist (Core's `jamPlaylist`): the queue's songs, played
 * then Up Next, under "Jam · <names>", asking Replace or Keep Both when the name is taken as
 * a saved Discover mix does. A toast confirms it and opens it.
 */
const saveJam = (session: MagicSession): void => {
  const { strings } = currentLocalisation();
  const tracks = queueTracks.get();
  const { name, songs } = jamPlaylist(
    session,
    queueState.get().entries.map((entry) => entry.trackId),
    (trackId) => {
      const track = tracks.get(trackId);
      return track === undefined ? null : queuedYtSong(track);
    },
    strings,
  );
  void followUp(async () => {
    try {
      const saved = await saveImportedPlaylist(name, songs);
      const now = currentLocalisation().strings.playbackText;
      void showToast(now.jamSaved(saved.name), {
        label: now.openJamPlaylist,
        run: () => openSaved(saved.playlistId),
      });
    } catch (error) {
      await showError(currentLocalisation().strings.playbackText.jamSaveFailed, error);
    }
  });
};

/**
 * The playing song's card entry that saves the Jam as a playlist (spec #2118), while the
 * queue is a Jam; none otherwise.
 */
export const jamCardEntries = (): readonly MenuChoice[] => {
  const session = playingJam();
  return session === null
    ? []
    : [
        {
          action: "saveAsPlaylist",
          label: currentLocalisation().strings.playbackText.saveJamAsPlaylist,
          onPress: () => saveJam(session),
        },
      ];
};
