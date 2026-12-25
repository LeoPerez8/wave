import * as Updates from "expo-updates";

import { persistedSetting } from "@/lib/persistedSetting";

/**
 * Beta tester (Settings › Version History): whether this phone follows the `ti` channel. Kept on
 * this phone alone, and starts as the APK's own channel.
 */
const betaTester = persistedSetting<boolean>({
  key: "updates.betaTester",
  read: (stored) => (stored === null ? Updates.channel === "ti" : stored === "1"),
  write: (on) => (on ? "1" : "0"),
});

export const setBetaTester = betaTester.set;
export const useBetaTester = betaTester.useValue;
