import { FALLBACK_BEAT_MS, readBeatOffset, readSmartCrossfade, snapBeatOffset } from "@wave/core";

import { persistedSetting } from "@/lib/persistedSetting";

import { WavePlayer } from "@/native/wavePlayer";

let applying = false;
const send = (): void => {
  // Reading the second store for the first time also runs its onValue.
  if (applying) return;
  applying = true;
  try {
    void WavePlayer.setSmartCrossfade(smartCrossfade.get(), beatOffset.get()).catch(
      (error: unknown) => console.warn("[wave] Couldn't apply Smart Crossfade", error),
    );
  } finally {
    applying = false;
  }
};

export { BEAT_OFFSET } from "@wave/core";

/**
 * Smart Crossfade (Settings › Playback): on, albums stay gapless and other
 * songs join on the beat, set by the beats slider; off, the seconds slider
 * returns.
 */
const smartCrossfade = persistedSetting<boolean>({
  key: "settings.smartCrossfade",
  synced: true,
  onValue: send,
  read: readSmartCrossfade,
  write: String,
});

/** Where the next song's first beat lands, in beats from the playing song's next beat. */
const beatOffset = persistedSetting<number>({
  key: "settings.crossfadeBeats",
  synced: true,
  onValue: send,
  read: readBeatOffset,
  write: String,
  persistDelayMs: 300,
});

export const useSmartCrossfade = smartCrossfade.useValue;
export const setSmartCrossfade = smartCrossfade.set;
export const useBeatOffset = beatOffset.useValue;
export const setBeatOffset = (value: number): void => beatOffset.set(snapBeatOffset(value));

export const applySmartCrossfade = (): void => {
  smartCrossfade.get();
};
export const smartOverlapMs = (): number | null =>
  smartCrossfade.get() ? Math.max(0, -beatOffset.get() * FALLBACK_BEAT_MS) : null;
