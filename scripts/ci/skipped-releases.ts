// The versions a phone release goes out after whose notes never reached the update service:
// tagged by a run whose release gate failed, or by one that released only the desktop, so their
// GitHub Release, if any, holds no APK; or published by a run that found no PR for them (GitHub's
// search lagged the merge, as for 1.3.3-ti). The release carries their notes too, each under its
// own version (docs/spec.md, Patch notes). earlier-notes.sh lists the commit's tags, its own,
// GitHub's releases (one { tagName, assets } JSON line each) and, when the service answered, its
// notes (--noted):
//   <tags in its history> | node scripts/ci/skipped-releases.ts [--noted <notes file>] main|ti <releases file> [<its own tag>...]
// Prints the skipped tags, oldest first, one per line. earlier-notes.sh then gathers their notes:
//   node scripts/ci/skipped-releases.ts --entries [<version> <date> <notes file>]...
// Prints [{ version, date, notes }] as one line of JSON, the date in ISO 8601 UTC.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { type PublishedRelease, publishedIn } from "./changes.ts";

const RELEASE = /^v(\d+)\.(\d+)\.(\d+)(-ti)?$/;

/** How many of the channel's tags before the commit's are looked at. */
const WITHIN = 20;

type Release = { tag: string; numbers: readonly [number, number, number] };

const parse = (tag: string, ti: boolean): Release | undefined => {
  const parts = RELEASE.exec(tag);
  if (!parts || (parts[4] !== undefined) !== ti) return undefined;
  return { tag, numbers: [Number(parts[1]), Number(parts[2]), Number(parts[3])] };
};

const older = (a: Release, b: Release) =>
  a.numbers[0] - b.numbers[0] || a.numbers[1] - b.numbers[1] || a.numbers[2] - b.numbers[2];

/**
 * The channel's tags in the commit's history, its own left out, whose notes are owed, oldest
 * first: those whose GitHub Release holds no APK (or that have none), and, when the update
 * service's list is known (`noted`), those that published after it began keeping notes but have
 * none there (their run found no PR). A version the service holds notes for owes none. Only the
 * channel's `within` newest tags count, so a run builds the notes of a bounded number of them.
 */
export const skippedReleases = (commit: {
  channel: "main" | "ti";
  /** The tags in the commit's history, its own included. */
  tags: readonly string[];
  /** The tags on the commit itself. */
  own: readonly string[];
  /** GitHub's releases, with the names of their files. */
  published: readonly PublishedRelease[];
  /** The versions (no `v`) the channel's update service holds notes for, when known. */
  noted?: readonly string[];
  within?: number;
}): string[] => {
  const ti = commit.channel === "ti";
  const own = new Set(commit.own);
  const published = new Set(
    commit.published.filter((release) => publishedIn("phone", release)).map((r) => r.tagName),
  );
  const noted = (commit.noted ?? []).flatMap((version) => parse(`v${version}`, ti) ?? []);
  const notedTags = new Set(noted.map(({ tag }) => tag));
  const firstNoted = noted.toSorted(older)[0];
  const owed = (release: Release) =>
    !notedTags.has(release.tag) &&
    (!published.has(release.tag) || (firstNoted !== undefined && older(release, firstNoted) > 0));
  return commit.tags
    .filter((tag) => !own.has(tag))
    .flatMap((tag) => parse(tag, ti) ?? [])
    .toSorted(older)
    .slice(-(commit.within ?? WITHIN))
    .filter(owed)
    .map(({ tag }) => tag);
};

/** The earlier releases' notes for publish-notes.ts, from (version, date, notes) triples. */
export const earlierEntries = (
  args: readonly string[],
  read: (file: string) => string,
): { version: string; date: string; notes: unknown }[] => {
  if (args.length % 3 !== 0) throw new Error("Expected a version, a date and a notes file each.");
  return Array.from({ length: args.length / 3 }, (_, i) => {
    const [version = "", date = "", file = ""] = args.slice(i * 3, i * 3 + 3);
    return {
      version,
      date: new Date(date).toISOString(),
      notes: JSON.parse(read(file)) as unknown,
    };
  });
};

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === "--entries") {
  const entries = earlierEntries(process.argv.slice(3), (file) => readFileSync(file, "utf8"));
  console.log(JSON.stringify(entries));
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const lines = (text: string) => text.split(/\r?\n/).filter(Boolean);
  const args = process.argv.slice(2);
  // --noted <file>: the update service's /v1/notes answer for the channel ({ releases: [...] }).
  const notedFile = args[0] === "--noted" ? args.splice(0, 2)[1] : undefined;
  const noted =
    notedFile === undefined
      ? undefined
      : (
          JSON.parse(readFileSync(notedFile, "utf8")) as { releases: { version: string }[] }
        ).releases.map((release) => release.version);
  const [channel, publishedFile = "", ...own] = args;
  if (channel !== "main" && channel !== "ti")
    throw new Error(`Expected the channel, main or ti, not "${channel}".`);
  const tags = lines(readFileSync(0, "utf8"));
  const published = lines(readFileSync(publishedFile, "utf8")).map(
    (line) => JSON.parse(line) as PublishedRelease,
  );
  const known = noted === undefined ? {} : { noted };
  for (const tag of skippedReleases({ channel, tags, own, published, ...known })) console.log(tag);
}
