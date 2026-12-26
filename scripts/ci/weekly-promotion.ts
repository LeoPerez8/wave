// The version the weekly promotion takes to the main channel (docs/spec.md, Promotion): the newest
// phone -ti release that has been out for 48 hours, unless this Tuesday is the one to skip.
//   node scripts/ci/weekly-promotion.ts <tags file> <releases file>
// Takes the repo's tags (one per line) and its GitHub Releases (one DatedRelease in JSON per line).
// Env: SKIP_PROMOTION_ON, the Tuesday to skip. Prints the -ti tags that can go out, newest first,
// or nothing, with the reason on stderr. Fails when SKIP_PROMOTION_ON names no Tuesday.
import { fileURLToPath } from "node:url";

import { byVersion, parseRelease, previousTag } from "./previous-tag.ts";
import { lines, phoneFiles } from "./promote-version.ts";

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
  const newestStable = previousTag({ channel: "main", tags: input.tags, own: [] });
  const stable = newestStable ? parseRelease(newestStable) : undefined;
  const dueRelease = (release: DatedRelease) => {
    const parsed = parseRelease(release.tagName);
    if (!parsed?.ti || (stable && byVersion(parsed, stable) <= 0)) return [];
    const out = phoneReleasedAt(release);
    return out !== undefined && input.now.getTime() - out >= TESTED_FOR ? [parsed] : [];
  };
  const due = input.releases.flatMap(dueRelease).toSorted((a, b) => byVersion(b, a));
  if (due.length > 0) return { tags: due.map(({ tag }) => tag) };
  const above = stable ? ` above ${stable.tag}` : "";
  return { tags: [], reason: `No phone -ti release${above} has been out for 48 hours.` };
};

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
