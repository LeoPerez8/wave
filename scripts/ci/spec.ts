// Keeps the spec (docs/spec.md and docs/spec/) small and its cited names alive. spec.test.ts runs
// it on the repo for every change, docs included.
import { execFileSync } from "node:child_process";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/** Each file's text by its path in the repo. */
type Files = ReadonlyMap<string, string>;

/** The most words each file may hold, in the groups of the index's map. Lower one after a cut. */
const LIMITS: Record<string, number> = {
  // The index
  "docs/spec.md": 6800,

  // YT Music, imports and links (#2771)
  "docs/spec/yt-music.md": 5250,
  "docs/spec/yt-music-downloads.md": 4700,
  "docs/spec/artist-and-album-pages.md": 5200,
  "docs/spec/importing.md": 7050,
  "docs/spec/links-and-sharing.md": 6250,
  "docs/spec/music-accounts.md": 1350,

  // Playback, recommendations and lyrics (#2772)
  "docs/spec/playback.md": 4550,
  "docs/spec/now-playing.md": 6050,
  "docs/spec/magic-queue.md": 4150,
  "docs/spec/dj.md": 4550,
  "docs/spec/discover.md": 4350,
  "docs/spec/smart-playlists.md": 1500,
  "docs/spec/playlist-recommendations.md": 4100,
  "docs/spec/party-requests.md": 800,
  "docs/spec/lyrics.md": 5350,
  "docs/spec/genius.md": 2050,
  "docs/spec/recognize.md": 3700,

  // Look, Library, Home and Settings (#2773)
  "docs/spec/visual-design.md": 5000,
  "docs/spec/navigation-motion.md": 500,
  "docs/spec/touch-and-motion.md": 2500,
  "docs/spec/state-changes.md": 2500,
  "docs/spec/state-changes-pages.md": 3000,
  "docs/spec/state-changes-settings.md": 1500,
  "docs/spec/looks.md": 2350,
  "docs/spec/home.md": 3900,
  "docs/spec/library.md": 6650,
  "docs/spec/playlists.md": 7250,
  "docs/spec/search.md": 2950,
  "docs/spec/stats.md": 4000,
  "docs/spec/stats-pages.md": 2600,
  "docs/spec/settings.md": 3600,
  "docs/spec/library-health.md": 3700,
  "docs/spec/automatic-fixes.md": 700,
  "docs/spec/updated-genres.md": 400,
  "docs/spec/language.md": 5100,

  // Sync, build and app log (#2774)
  "docs/spec/wave-account.md": 5800,
  "docs/spec/collaboration-and-orbits.md": 5000,
  "docs/spec/network.md": 3150,
  "docs/spec/security.md": 2100,
  "docs/spec/architecture.md": 2450,
  "docs/spec/performance.md": 3200,
  "docs/spec/app-log.md": 2800,
  "docs/spec/magic-queue-log.md": 700,
  "docs/spec/build-and-ci.md": 1950,
  "docs/spec/releases.md": 4200,
  "docs/spec/app-updates.md": 3150,
};

/** The files past their limit, and those without one. */
export const sizeProblems = (spec: Files, limits: Readonly<Record<string, number>> = LIMITS) => [
  ...[...spec].flatMap(([file, text]) => {
    const limit = limits[file];
    if (limit === undefined) return [`${file} has no limit: add it to scripts/ci/spec.ts.`];
    const words = text.split(/\s+/).filter(Boolean).length;
    return words <= limit
      ? []
      : [
          `${file} has ${words} words; its limit is ${limit}. Cut it, or split it, by "What belongs in the spec" in docs/spec.md. Don't raise the limit.`,
        ];
  }),
  ...Object.keys(limits)
    .filter((file) => !spec.has(file))
    .map((file) => `${file} is gone: remove its limit from scripts/ci/spec.ts.`),
];

/** A name without case, marks, issue numbers or closing punctuation. */
const plain = (name: string) =>
  name
    .toLowerCase()
    .replace(/[`*"]/g, "")
    .replaceAll("’", "'")
    .replace(/\s*\(#[^)]*\)/g, "")
    .replace(/\s+/g, " ")
    .replace(/[.:,;\s]+$/, "")
    .trim();

/** What a spec file offers to cite: headings, bold leads and "story <number>". */
const namesIn = (text: string) => {
  const names = new Set<string>();
  // With and without what it holds: "YT Music (downloads)", "Result actions (Core's …)".
  const add = (name: string) => {
    names.add(plain(name)).add(plain(name.replace(/ \([^)]*\)[.:]?$/, "")));
  };
  let stories = false;
  for (const line of text.split(/\r?\n/)) {
    const heading = /^#+ (.+)/.exec(line)?.[1];
    if (heading !== undefined) {
      stories = heading.startsWith("User stories");
      add(heading);
      // "Goal: fewer skips", "User stories: Search tab".
      for (const part of heading.split(": ")) add(part);
    }
    const story = /^ *(\d+[a-z]?)\. /.exec(line)?.[1];
    if (stories && story !== undefined) names.add(`story ${story}`);
    // A lead opens its line, list item or sentence.
    for (const lead of line.matchAll(/(?:^ *(?:[-*] |\d+[a-z]?\. )?|[.):] )\*\*(.+?)\*\*/g))
      add(lead[1] ?? "");
  }
  return names;
};

// Marks where a comment's paragraph ends, so a name never runs past it.
const END = "\u2029";

/** Text as one line, without the comment marks a wrapped citation crosses. */
const unwrap = (text: string) =>
  text
    .replace(/(?:\*\/|-->)[\s\S]*/, END)
    .replace(/(?:\r?\n[ \t]*(?:\*|\/\/[!/]?|#|--|>)?[ \t]*)+/g, (gap) =>
      gap.split("\n").length > 2 ? END : " ",
    );

/** The names a citation's text gives after the spec's path that `has` doesn't know. */
const missingIn = (after: string, has: (name: string) => boolean): string[] => {
  const missing: string[] = [];
  const need = (name: string) => {
    if (!has(name)) missing.push(name);
  };
  let rest = after.replace(/^`/, "");
  // Each name follows a comma or ›; a quoted first one may follow a space alone.
  for (let first = true; ; first = false) {
    const separator =
      /^(?:,? ›|,) /.exec(rest)?.[0] ?? (first && / (?=")/.exec(rest.slice(0, 2))?.[0]);
    if (!separator) return missing;
    rest = rest.slice(separator.length);

    const stories = /^stor(?:y|ies) ((?:\d+[a-z]?(?:, | and |–|-| to )?)+)/.exec(rest);
    const quoted = /^"([^"]+)"/.exec(rest);
    const open = /^[A-Z][^,;:.()›|\]"\u2029]*/.exec(rest);
    if (stories) {
      for (const [id] of stories[1]!.matchAll(/\d+[a-z]?/g)) need(`story ${id}`);
      rest = rest.slice(stories[0].length);
    } else if (quoted) {
      for (const name of quoted[1]!.split(" › ")) need(name);
      rest = rest.slice(quoted[0].length);
    } else if (open) {
      const name = open[0].trimEnd();
      const next = rest[open[0].length] ?? END;
      rest = rest.slice(name.length);
      if (/^\.\w/.test(rest)) return missing; // Another file: "docs/spec.md, AGENTS.md".
      if (next === '"') return missing; // A string cut in two: the rest of the name is elsewhere.
      if (!knownOpen(name, next, has)) missing.push(name);
    } else return missing;
  }
};

/** Whether an unquoted name is known, alone, as "X and Y", or as "Performance rules 3 and 4". */
const knownOpen = (name: string, next: string, has: (name: string) => boolean) => {
  if (has(name) || name.split(" and ").every((part) => has(part))) return true;
  if (has(name.replace(/ \d[\d and]*$/, ""))) return true;
  // Before a full stop or a bracket the sentence may go on after the name ("› Security applies.").
  if (next !== "." && next !== "(") return false;
  const words = name.split(" ");
  return words.some((_, i) => i > 0 && has(words.slice(0, i).join(" ")));
};

/** The names a map line gives an area: "- [dj.md](spec/dj.md): DJ Jam; Playback (DJ). Stories …". */
const mapped = (line: string) => {
  const [, area, list] = /^- \[[^\]]+\]\((spec\/[a-z-]+\.md)\): (.+)/.exec(line) ?? [];
  if (area === undefined || list === undefined) return undefined;
  const names = list
    .replace(/ \([^)]*\)/g, "")
    .split(/\. Stor(?:y|ies) /)[0]!
    .split("; ");
  return { path: `docs/${area}`, names };
};

/** Each citation of a section, lead, story or area file the spec doesn't have. */
export const citationProblems = (spec: Files, citing: Files): string[] => {
  const byFile = new Map([...spec].map(([file, text]) => [file, namesIn(text)]));
  const all = new Set([...byFile.values()].flatMap((names) => [...names]));
  const problems: string[] = [];
  // `cited` gives the names a citation of `path` has that the spec doesn't.
  const check = (at: string, path: string, cited: (has: (name: string) => boolean) => string[]) => {
    // The index stands for the whole spec; an area's path, for that file.
    const names = path === "docs/spec.md" ? all : byFile.get(path);
    if (names === undefined) problems.push(`${at} cites ${path}, which doesn't exist.`);
    else
      for (const name of cited((n) => names.has(plain(n))))
        problems.push(
          `${at} cites "${name}", which ${path} doesn't have. Keep the name in the spec, or cite the section that holds the subject now, its name in quotes.`,
        );
  };
  const unmapped = new Set([...spec.keys()].filter((file) => file !== "docs/spec.md"));
  for (const [i, line] of (spec.get("docs/spec.md") ?? "").split(/\r?\n/).entries()) {
    const entry = mapped(line);
    if (!entry) continue;
    unmapped.delete(entry.path);
    check(`docs/spec.md:${i + 1}`, entry.path, (has) => entry.names.filter((n) => !has(n)));
  }
  for (const file of unmapped) problems.push(`${file} isn't in docs/spec.md's map: add its line.`);
  for (const [file, text] of citing)
    for (const { 0: path, index } of text.matchAll(/docs\/spec(?:\/[a-z-]+)?\.md/g)) {
      const end = index + path.length;
      const before = unwrap(text.slice(Math.max(0, index - 400), index));
      const listed = /((?:"[^"]+"(?:, and |, | and )?)+) in (?:the )?`?$/.exec(before)?.[1] ?? "";
      check(`${file}:${text.slice(0, index).split("\n").length}`, path, (has) => [
        ...missingIn(unwrap(text.slice(end, end + 400)), has),
        ...[...listed.matchAll(/"([^"]+)"/g)].map((m) => m[1]!).filter((name) => !has(name)),
      ]);
    }
  return problems;
};

const root = fileURLToPath(new URL("../../", import.meta.url));
const read = (files: string[]): Files =>
  new Map(files.map((file) => [file, readFileSync(join(root, file), "utf8")]));

const isSpec = (file: string) => file === "docs/spec.md" || file.startsWith("docs/spec/");

/** The index and the area files. */
export const readSpec = () =>
  read(
    ["docs/spec.md", ...globSync("docs/spec/*.md", { cwd: root })].map((f) =>
      f.replaceAll("\\", "/"),
    ),
  );

/** Every other text file that names the spec's path, uncommitted ones included. */
export const readCiting = () =>
  read(
    execFileSync("git", ["grep", "--untracked", "-lIzE", "docs/spec(/[a-z-]+)?\\.md"], {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
    })
      .split("\0")
      // The test's made-up citations aren't the repo's.
      .filter((file) => file !== "" && !isSpec(file) && file !== "scripts/ci/spec.test.ts"),
  );
