import { placeDiscoverMixSongs, type BlendedDiscoverMix } from "@wave/core";

import * as Effect from "effect/Effect";

import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";
import { currentLocalisation } from "@/localisation/localisation";
import { readChartCopies } from "@/madeForYou/globalChart";
import { showError } from "@/overlay/alert";
import { playDiscoverSongs } from "@/playback/actions";
import { queueState } from "@/playback/Queue";
import { ytMusicEnabled } from "@/settings/ytMusic";

import { currentDiscoverMix, savedMixById } from "./discoverMixes";

let latest = 0;

/** A later tap or a changed queue supersedes a mix still waiting on the Library. */
export async function playHomeMix(pressed: BlendedDiscoverMix): Promise<void> {
  const request = ++latest;
  const queue = queueState.get();
  const saved = savedMixById(pressed.id);
  if (!saved || !ytMusicEnabled()) return;
  const current = () =>
    request === latest &&
    queue === queueState.get() &&
    ytMusicEnabled() &&
    savedMixById(pressed.id) === saved;
  try {
    // Re-blending may replace deleted or newly excluded songs with others in this pool.
    const familiar = saved.familiar ?? [];
    const ids = familiar.flatMap((entry) => (entry.source === "library" ? [entry.track.id] : []));
    const streams = [
      ...saved.songs,
      ...familiar.flatMap((entry) => (entry.source === "stream" ? [entry.song] : [])),
    ];
    const [files, copies] = await Promise.all([
      ids.length
        ? appRuntime.runPromise(Effect.flatMap(LibraryStore, (store) => store.songsByIds(ids)))
        : [],
      streams.length ? appRuntime.runPromise(readChartCopies(streams)) : null,
    ]);
    if (!current()) return;
    const tracks = new Map(files.map((song) => [song.id, song]));

    // The shortcut may have disappeared under the latest explicit or dislike filters.
    const mix = currentDiscoverMix(pressed.id, tracks);
    if (mix === null) return;
    const listed = placeDiscoverMixSongs(mix, {
      find: (song) =>
        copies?.byVideo.get(song.videoId) ?? copies?.byRecording.get(song.videoId) ?? null,
      track: (id) => tracks.get(id) ?? null,
    });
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
