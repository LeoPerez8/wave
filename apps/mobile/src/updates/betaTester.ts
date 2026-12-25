import { appLog } from "@/log/appLog";

import { followNewChannel } from "./appUpdates";
import { betaTesterChoice, followedChannel } from "./followedChannel";
import { versionHistory } from "./versionHistory";

/**
 * Beta tester (Settings › Version History): whether this phone follows the `ti` channel. A change
 * drops what the other channel offered and looks at the new one at once.
 */
export const setBetaTester = (on: boolean): void => {
  const before = followedChannel();
  betaTesterChoice.set(on);
  const channel = followedChannel();
  if (channel === before) return;
  appLog("info", "WaveUpdates", `This phone now follows the ${channel} channel`);
  followNewChannel();
  versionHistory.startOver();
};
