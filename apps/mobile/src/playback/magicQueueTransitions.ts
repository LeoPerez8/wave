import { parseTrackId, type MagicSong, type TransitionSound } from "@wave/core";

interface Profiles {
  readonly playableMagic: readonly MagicSong[];
  readonly previousFound: readonly MagicSong[];
  readonly moodFeatures: ReadonlyMap<string, TransitionSound>;
  readonly libraryMoodFeatures: ReadonlyMap<string, TransitionSound>;
}

export const mobileTransitionFeature = (data: Profiles, id: string) => {
  const ref = parseTrackId(id);
  return ref?.kind === "yt" ? data.moodFeatures.get(ref.videoId) : data.libraryMoodFeatures.get(id);
};

/** Resolve the live tail at the final slice, including manual entries outside the radio. */
export const mobileBatchTransitions = (
  id: string | undefined,
  shuffle: boolean,
  faithfulness: number,
  data: Profiles,
  queued: (id: string) => MagicSong | undefined,
  seedId?: string | null,
) => {
  if (!id) return null;
  const preceding =
    data.playableMagic.find((song) => song.trackId === id) ??
    data.previousFound.find((song) => song.trackId === id) ??
    queued(id);
  return preceding
    ? {
        preceding,
        ...(seedId === undefined
          ? {}
          : { seedSound: seedId ? (mobileTransitionFeature(data, seedId) ?? null) : null }),
        shuffle,
        faithfulness,
        featureOf: (key: string) => mobileTransitionFeature(data, key),
      }
    : null;
};
