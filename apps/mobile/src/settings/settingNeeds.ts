import type { SettingNeed } from "@wave/core";
import { useCallback } from "react";

import { WaveNative } from "@/native/waveNative";

import type { SignedIn } from "./accountsSummary";
import { useSmartCrossfade } from "./smartCrossfade";
import { waveAccountAvailable } from "./waveAccount";
import { useYtMusicEnabled } from "./ytMusic";

/**
 * What the settings' rows need, as their pages decide it, for Search in Settings (Core's
 * `settingsIndex`). It reads nothing of its own: the accounts are those Settings already shows.
 */
export const useSettingNeeds = ({ yt, wave }: SignedIn): ((need: SettingNeed) => boolean) => {
  const smartCrossfade = useSmartCrossfade();
  const ytMusic = useYtMusicEnabled();
  return useCallback(
    (need) => {
      switch (need) {
        case "smartCrossfade":
          return smartCrossfade;
        case "ytMusic":
          return ytMusic;
        case "ytAccount":
          return yt;
        case "waveAccount":
          return wave;
        case "waveService":
          return waveAccountAvailable;
        case "songLinks":
          return WaveNative.songLinkHandling !== undefined;
        case "copiedLinks":
          return WaveNative.readClipHint !== undefined;
      }
    },
    [smartCrossfade, ytMusic, yt, wave],
  );
};
