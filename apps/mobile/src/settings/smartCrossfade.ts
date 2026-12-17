import { readBeatOffset, readSmartCrossfade, snapBeatOffset } from "@wave/core";

import { persistedSetting } from "@/lib/persistedSetting";

export { BEAT_OFFSET } from "@wave/core";

/**
 * Smart Crossfade (Settings › Playback): on, albums stay gapless and other
 * songs join on the beat, set by the beats slider; off, the seconds slider
 * returns. A design proposal: the playback service doesn't read these yet.
 */
const smartCrossfade = persistedSetting<boolean>({
  key: "settings.smartCrossfade",
  read: readSmartCrossfade,
  write: String,
});

/** Where the next song's first beat lands, in beats from the playing song's next beat. */
const beatOffset = persistedSetting<number>({
  key: "settings.crossfadeBeats",
  read: readBeatOffset,
  write: String,
  persistDelayMs: 300,
});

export const useSmartCrossfade = smartCrossfade.useValue;
export const setSmartCrossfade = smartCrossfade.set;
export const useBeatOffset = beatOffset.useValue;
export const setBeatOffset = (value: number): void => beatOffset.set(snapBeatOffset(value));
