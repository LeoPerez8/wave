/**
 * Which update channel this phone follows (docs/spec.md, Build and CI): the one its owner chose
 * with Beta tester, or the APK's own.
 */
import { versionOrder } from "./updatePolicy.ts";

export type UpdateChannel = "ti" | "main";

/** The Beta tester choice as the phone keeps it; null when nobody has made one. */
export const readBetaTester = (stored: string | null): boolean | null => {
  if (stored === "1") return true;
  return stored === "0" ? false : null;
};

/** Null in a build that follows none: a local or PR one, whose updates are off. */
export const followedUpdateChannel = ({
  apkChannel,
  betaTester,
}: {
  readonly apkChannel: string | null;
  readonly betaTester: boolean | null;
}): UpdateChannel | null => {
  if (apkChannel !== "ti" && apkChannel !== "main") return null;
  if (betaTester === null) return apkChannel;
  return betaTester ? "ti" : "main";
};

/** The channel a version was released on: `-ti` versions on ti, the others on main. */
export const releaseChannelOf = (version: string): UpdateChannel =>
  version.endsWith("-ti") ? "ti" : "main";

/**
 * Whether [offeredVersion] on the followed channel is lower than a running version that came from
 * the other one. Such a phone waits for its channel to catch up. A lower version on the channel it
 * already runs is a rollback, which it takes.
 */
export const goesBackAcrossChannels = ({
  runningVersion,
  channel,
  offeredVersion,
}: {
  readonly runningVersion: string | null;
  readonly channel: string | null;
  readonly offeredVersion: string | null;
}): boolean => {
  if (runningVersion === null || offeredVersion === null) return false;
  if (releaseChannelOf(runningVersion) === channel) return false;
  const running = versionOrder(runningVersion);
  const offered = versionOrder(offeredVersion);
  return running !== null && offered !== null && offered < running;
};
