import { placeDiscoverMixSongs, type BlendedDiscoverMix } from "@wave/core";

import { currentLocalisation } from "@/localisation/localisation";
import { showError } from "@/overlay/alert";
import { playDiscoverSongs } from "@/playback/actions";
import { queueState } from "@/playback/Queue";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { currentLibraryFinder } from "@/ytmusic/libraryFinder";

import { currentDiscoverMix } from "./discoverMixes";

let latest = 0;

/** A later tap or a changed queue supersedes a mix still waiting on the Library. */
export async function playHomeMix(pressed: BlendedDiscoverMix): Promise<void> {
  const request = ++latest;
  const queue = queueState.get();
  const current = () => request === latest && queue === queueState.get() && ytMusicEnabled();
  try {
    const find = await currentLibraryFinder();
    if (!current()) return;
    const tracks = find.tracks();
    const mix = currentDiscoverMix(pressed.id, tracks) ?? pressed;
    const listed = placeDiscoverMixSongs(mix, { find, track: (id) => tracks.get(id) ?? null });
    await playDiscoverSongs(
      listed,
      undefined,
      { kind: "discoverMix", id: mix.id },
      { shuffle: false },
    );
  } catch (error) {
    if (current()) await showError(currentLocalisation().strings.discover.openMixFailed, error);
  }
}
