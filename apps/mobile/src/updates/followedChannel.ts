import { followedUpdateChannel, readBetaTester, type UpdateChannel } from "@wave/core";
import * as Updates from "expo-updates";

import { persistedSetting } from "@/lib/persistedSetting";

/** The Beta tester choice, kept on this phone alone; null until someone makes one. */
export const betaTesterChoice = persistedSetting<boolean | null>({
  key: "updates.betaTester",
  read: readBetaTester,
  write: (on) => (on === null ? null : on ? "1" : "0"),
});

/** The APK's own channel, which Wave's `expo-updates` patch keeps apart from a followed one. */
export const APK_CHANNEL: string | null = Updates.channel;

const channelFor = (betaTester: boolean | null): UpdateChannel | null =>
  Updates.isEnabled ? followedUpdateChannel({ apkChannel: APK_CHANNEL, betaTester }) : null;

/** The channel this phone follows, which everything about updates asks; null with updates off. */
export const followedChannel = (): UpdateChannel | null => channelFor(betaTesterChoice.get());
export const useFollowedChannel = (): UpdateChannel | null =>
  channelFor(betaTesterChoice.useValue());
