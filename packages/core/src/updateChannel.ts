/**
 * Which update channel this phone follows (docs/spec.md, Build and CI): `ti` with Beta tester on,
 * and `main` without it, whichever channel its APK was built for.
 */
import { type LatestApk, versionOrder } from "./updatePolicy.ts";

export type UpdateChannel = "ti" | "main";

/** Beta tester as the phone keeps it: off until someone turns it on. */
export const readBetaTester = (stored: string | null): boolean => stored === "1";

/** Null in a build that follows none: a local or PR one, whose updates are off. */
export const followedUpdateChannel = ({
  apkChannel,
  betaTester,
}: {
  readonly apkChannel: string | null;
  readonly betaTester: boolean;
}): UpdateChannel | null => {
  if (apkChannel !== "ti" && apkChannel !== "main") return null;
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

/** Check the release itself too. A stale Expo response can name the channel the phone left. */
export const acceptsUpdate = (offer: {
  readonly runningVersion: string | null;
  readonly channel: string | null;
  readonly offeredVersion: string | null;
}): boolean =>
  offer.offeredVersion !== null &&
  versionOrder(offer.offeredVersion) !== null &&
  releaseChannelOf(offer.offeredVersion) === offer.channel &&
  !goesBackAcrossChannels(offer);

/** The channel's newest APK, or null when this phone may not go to it, so it's never downloaded. */
export const apkForChannel = ({
  latest,
  runningVersion,
  channel,
}: {
  readonly latest: LatestApk | null;
  readonly runningVersion: string | null;
  readonly channel: string | null;
}): LatestApk | null =>
  latest !== null &&
  latest.channel === channel &&
  acceptsUpdate({ runningVersion, channel, offeredVersion: latest.version })
    ? latest
    : null;
