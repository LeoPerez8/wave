/**
 * Which desktop installers R2 keeps. A channel keeps the files of its 5 newest versions; an older
 * version keeps its signed manifest (`versions/<version>.json`) and its `history.json` entry, so
 * its notes stay, but its installer and blockmap go. wrangler can't list a bucket, so the files
 * are found from each version's signed manifest, which names the installer's digest.
 */

import {
  artifactName,
  compareDesktopVersions,
  desktopFileKey,
  desktopHistoryKey,
  desktopLatestKey,
  desktopPlatforms,
  desktopPublishedKey,
  type DesktopChannel,
} from "./desktopProtocol.ts";
import type { UpdateBucket } from "./release.ts";

export const KEPT_DESKTOP_VERSIONS = 5;

const readJson = async (bucket: UpdateBucket, key: string) =>
  JSON.parse((await bucket.read(key)) ?? "null");

/** The channel's published versions, newest first. */
export const desktopVersions = async (
  bucket: UpdateBucket,
  channel: DesktopChannel,
): Promise<string[]> => {
  const history = await readJson(bucket, desktopHistoryKey(channel));
  const releases = (history?.releases ?? []) as { version: string }[];
  return [...new Set(releases.map(({ version }) => version))].sort((a, b) =>
    compareDesktopVersions(b, a),
  );
};

/** The versions whose files stay: the 5 newest. A rollback can go back only to one of these. */
export const keptDesktopVersions = (versions: readonly string[]): readonly string[] =>
  versions.slice(0, KEPT_DESKTOP_VERSIONS);

/** A version's installer and blockmap keys, from its signed manifest. Empty when there's none. */
export const desktopVersionFiles = async (
  bucket: UpdateBucket,
  channel: DesktopChannel,
  version: string,
): Promise<{ key: string; size?: number }[]> => {
  const published = await readJson(bucket, desktopPublishedKey(channel, version));
  if (!published) return [];
  const files: { key: string; size?: number }[] = [];
  for (const platform of desktopPlatforms) {
    const signed = published[platform];
    if (!signed) continue;
    const { sha512, size } = JSON.parse(signed.payload) as { sha512: string; size: number };
    const name = artifactName(platform, version);
    const digest = Buffer.from(sha512, "base64").toString("hex");
    files.push({ key: desktopFileKey(channel, version, name, digest), size });
    if (platform === "win32")
      files.push({ key: desktopFileKey(channel, version, `${name}.blockmap`) });
  }
  return files;
};

/**
 * The files of versions past the kept ones. `limit` bounds how many of those versions it looks
 * at, oldest last, so a publish checks only the few that just fell out.
 */
export const desktopFilesPastRetention = async (
  bucket: UpdateBucket,
  channel: DesktopChannel,
  limit = Infinity,
): Promise<{ version: string; key: string; size?: number }[]> => {
  const versions = await desktopVersions(bucket, channel);
  const latest = await readJson(bucket, desktopLatestKey(channel));
  const current = latest?.win32 ? JSON.parse(latest.win32.payload).version : undefined;
  const kept = new Set([...keptDesktopVersions(versions), current]);
  const past = versions.filter((version) => !kept.has(version)).slice(0, limit);
  const files = [];
  for (const version of past)
    for (const file of await desktopVersionFiles(bucket, channel, version))
      files.push({ version, ...file });
  return files;
};

/**
 * Removes the files of the versions that fell out of the kept 5. It looks at the next 5 versions
 * too, so a removal that fails is tried again by the following publishes;
 * `scripts/desktop-retention.ts` removes anything older.
 */
export const pruneDesktop = async (bucket: UpdateBucket, channel: DesktopChannel) => {
  for (const { key } of await desktopFilesPastRetention(bucket, channel, KEPT_DESKTOP_VERSIONS))
    await bucket.remove(key);
};
