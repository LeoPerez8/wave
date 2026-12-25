// The version the weekly promotion takes to the main channel (docs/spec.md, Promotion): the newest
// phone -ti release that has been out for 48 hours, unless this Tuesday is the one to skip.
//   node scripts/ci/weekly-promotion.ts <tags file> <releases file>
// Takes the repo's tags (one per line) and its GitHub Releases (one DatedRelease in JSON per line).
// Env: SKIP_PROMOTION_ON, the Tuesday to skip. Prints the -ti tags that can go out, newest first,
// or nothing, with the reason on stderr. Fails when SKIP_PROMOTION_ON names no Tuesday.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { byVersion, parseRelease } from "./previous-tag.ts";
import { phoneFiles } from "./promote-version.ts";

const HOUR = 60 * 60 * 1000;
/** How long a release is tested on ti first (docs/spec.md, Promotion). */
const TESTED_FOR = 48 * HOUR;

export type DatedRelease = {
  tagName: string;
  publishedAt: string;
  assets: readonly { name: string; createdAt: string }[];
};

const saoPauloDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const TUESDAY = 2;

/**
 * The Tuesday a scheduled run belongs to, as São Paulo's date. GitHub can start the run hours late,
 * so it is the last Tuesday there, today included, and not today's date.
 */
const promotionTuesday = (now: Date): string => {
  const day = new Date(`${saoPauloDate.format(now)}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() - TUESDAY + 7) % 7));
  return day.toISOString().slice(0, 10);
};

const isTuesday = (date: string) => {
  const day = new Date(`${date}T00:00:00Z`);
  return (
    /^\d{4}-\d\d-\d\d$/.test(date) &&
    !Number.isNaN(day.getTime()) &&
    day.toISOString().startsWith(date) &&
    day.getUTCDay() === TUESDAY
  );
};

/** When the phone's part of a release was out: the desktop may have made the release earlier. */
const phoneReleasedAt = ({ tagName, publishedAt, assets }: DatedRelease): number | undefined => {
  const uploads = phoneFiles(tagName.slice(1)).map(
    (file) => assets.find(({ name }) => name === file)?.createdAt,
  );
  const times = [publishedAt, ...uploads].map((time) => Date.parse(time ?? ""));
  return times.some(Number.isNaN) ? undefined : Math.max(...times);
};

/** The -ti tags the weekly promotion can take, newest first, or why there is none. */
export const weeklyCandidates = (input: {
  now: Date;
  /** SKIP_PROMOTION_ON: a Tuesday's date in São Paulo, or empty. */
  skip: string;
  tags: readonly string[];
  releases: readonly DatedRelease[];
}): { tags: string[]; reason?: string } => {
  const skip = input.skip.trim();
  if (skip && !isTuesday(skip))
    throw new Error(
      `SKIP_PROMOTION_ON is "${skip}", which isn't a Tuesday as YYYY-MM-DD. Nothing is promoted ` +
        `until it is one or is deleted.`,
    );
  if (skip && skip === promotionTuesday(input.now))
    return { tags: [], reason: `The promotion of ${skip} is skipped (SKIP_PROMOTION_ON).` };

  // By tag: a stable version whose publishing failed is taken too.
  const stable = input.tags
    .flatMap((tag) => parseRelease(tag) ?? [])
    .filter((release) => !release.ti)
    .toSorted(byVersion)
    .at(-1);
  const tags = input.releases
    .flatMap((release) => {
      const parsed = parseRelease(release.tagName);
      const out = phoneReleasedAt(release);
      return parsed?.ti && out !== undefined && input.now.getTime() - out >= TESTED_FOR
        ? [parsed]
        : [];
    })
    .filter((release) => !stable || byVersion(release, stable) > 0)
    .toSorted((a, b) => byVersion(b, a))
    .map((release) => release.tag);
  return tags.length > 0
    ? { tags }
    : {
        tags,
        reason: `No phone -ti release above ${stable?.tag ?? "none"} has been out for 48 hours.`,
      };
};

const lines = (path: string) => readFileSync(path, "utf8").split(/\r?\n/).filter(Boolean);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const [tagsFile = "", releasesFile = ""] = process.argv.slice(2);
    const { tags, reason } = weeklyCandidates({
      now: new Date(),
      skip: process.env.SKIP_PROMOTION_ON ?? "",
      tags: lines(tagsFile),
      releases: lines(releasesFile).map((line) => JSON.parse(line) as DatedRelease),
    });
    if (reason) console.error(reason);
    for (const tag of tags) console.log(tag);
  } catch (cause) {
    console.error(`::error::${cause instanceof Error ? cause.message : String(cause)}`);
    process.exitCode = 1;
  }
}
