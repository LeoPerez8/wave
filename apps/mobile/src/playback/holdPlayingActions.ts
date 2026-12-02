import * as Haptics from "expo-haptics";

import { openPlayingActions } from "./ActionsMenu";

/**
 * A hold that opens the playing song's menu (the mini player's song, its Play/Pause and Now
 * Playing's Play/Pause): the long-press haptic, the light impact a song row's hold gives, then
 * the card (story 37a, #1627).
 */
export const holdPlayingActions = (): void => {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  openPlayingActions();
};
