import * as Haptics from "expo-haptics";

import { openPlayingActions, type PlayingCard } from "./ActionsMenu";

const hold = (card: PlayingCard): void => {
  void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  openPlayingActions(card);
};

/**
 * A hold on the mini player's song or its Play/Pause: the long-press haptic, the light impact a
 * song row's hold gives, then the playing song's full card (stories 37a and 38d, #1627). The
 * slots aren't on screen there, so no action leaves the card for being in one.
 */
export const holdPlayingActions = (): void => hold("full");

/**
 * A hold on Now Playing's Play/Pause: the same haptic, then the card without the actions the
 * seven slots hold, since those buttons sit under the finger (story 38d).
 */
export const holdPlayingActionsWithoutSlots = (): void => hold("withoutSlots");
