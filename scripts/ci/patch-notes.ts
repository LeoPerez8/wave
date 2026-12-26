// A release's patch notes, built from the PRs merged since the previous version's tag:
// "New" and "Fixes", one line per PR, its title linked to it. patch-notes.sh gathers the
// release's commits (one per line), the issues labelled bug (one per line) and the
// merged PRs (one MergedPr JSON per line, on stdin):
//   <prs> | node scripts/ci/patch-notes.ts <commits file> <bug issues file> [desktop]
// With desktop, they're the desktop's notes (the PRs that reach what it's built from).
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { reachesDesktop, reachesPhone } from "./changes.ts";

export type MergedPr = {
  number: number;
  title: string;
  url: string;
  branch: string;
  base: string;
  body: string;
  mergeCommit: string;
  files: readonly string[] | null;
  issues: readonly number[];
};

export type PatchNotesInput = {
  commits: readonly string[];
  bugIssues: readonly number[];
  pullRequests: readonly MergedPr[];
};

const isMergedPr = (value: unknown): value is MergedPr =>
  typeof value === "object" &&
  value !== null &&
  "number" in value &&
  typeof value.number === "number" &&
  Number.isSafeInteger(value.number) &&
  "title" in value &&
  typeof value.title === "string" &&
  "url" in value &&
  typeof value.url === "string" &&
  "branch" in value &&
  typeof value.branch === "string" &&
  "base" in value &&
  typeof value.base === "string" &&
  "body" in value &&
  typeof value.body === "string" &&
  "mergeCommit" in value &&
  typeof value.mergeCommit === "string" &&
  "files" in value &&
  (value.files === null ||
    (Array.isArray(value.files) &&
      value.files.every((path: unknown) => typeof path === "string"))) &&
  "issues" in value &&
  Array.isArray(value.issues) &&
  value.issues.every((issue: unknown) => typeof issue === "number" && Number.isSafeInteger(issue));

export const parseMergedPr = (line: string, index: number): MergedPr => {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch {
    throw new Error(`Invalid merged PR on line ${index + 1}: expected valid JSON.`);
  }
  if (!isMergedPr(value))
    throw new Error(
      `Invalid merged PR on line ${index + 1}: expected an integer number; string title, url, branch, base, body and mergeCommit; files as a string array or null; and issues as an integer array.`,
    );
  return value;
};

// GitHub links closed issues only for PRs into the default branch, so a PR into a
// feature's branch names its issue in the body ("Closes #12") and nowhere else.
const CLOSING_KEYWORD = /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?):?\s+#(\d+)/gi;

const closedIssues = (pr: MergedPr) => [
  ...pr.issues,
  ...Array.from(pr.body.matchAll(CLOSING_KEYWORD), (match) => Number(match[1])),
];

// Users see what changes the APK or the sync service. A PR that changes only CI, docs or
// specs (by the change rule) isn't news to them, nor is one that changes only the desktop;
// one that changes the desktop and what the phone ships is. `files` is null when GitHub
// couldn't list them all.
export const isListed = (pr: Pick<MergedPr, "files">) =>
  pr.files === null || reachesPhone(pr.files);

// A title is plain text with `code` in it: Markdown would drop "<version>" as an HTML
// tag and let brackets end the link early.
const linkText = (title: string) =>
  title
    .split(/(`[^`]*`)/)
    .map((part) => (part.startsWith("`") ? part : part.replace(/[\\<>[\]]/g, "\\$&")))
    .join("");

const section = (heading: string, prs: readonly MergedPr[]) =>
  prs.length === 0
    ? []
    : [`## ${heading}\n\n${prs.map((pr) => `- [${linkText(pr.title)}](${pr.url})\n`).join("")}`];

/**
 * The PRs a release's notes list, in PR order: those merged in its commits, less the ones
 * users can't see and a feature branch's PR when its tickets' PRs are there. The version
 * bump counts the same ones.
 */
export const listedPullRequests = (
  { commits, pullRequests }: Pick<PatchNotesInput, "commits" | "pullRequests">,
  target: "android" | "desktop" | "release" = "android",
): MergedPr[] => {
  const inRelease = new Set(commits);
  const merged = pullRequests.filter((pr) => inRelease.has(pr.mergeCommit));
  // A feature built on its own branch reaches main as one PR, and its tickets' PRs
  // into that branch already say what it brings.
  const featureBranches = new Set(merged.map((pr) => pr.base));
  const visible = (pr: MergedPr) => {
    if (target !== "desktop" && isListed(pr)) return true;
    return target !== "android" && (pr.files === null || reachesDesktop(pr.files));
  };
  return merged
    .filter((pr) => !featureBranches.has(pr.branch) && visible(pr))
    .toSorted((a, b) => a.number - b.number);
};

/** The listed PRs, sorted into the notes' two sections. */
export const notesSections = (
  { commits, bugIssues, pullRequests }: PatchNotesInput,
  target: "android" | "desktop" = "android",
): { new: MergedPr[]; fixes: MergedPr[] } => {
  const bugs = new Set(bugIssues);
  const isFix = (pr: MergedPr) =>
    /^(?:fast\/)?fix\//.test(pr.branch) || closedIssues(pr).some((issue) => bugs.has(issue));
  const listed = listedPullRequests({ commits, pullRequests }, target);
  return { new: listed.filter((pr) => !isFix(pr)), fixes: listed.filter(isFix) };
};

/** The notes in Markdown: the phone's, or with "desktop" the desktop's. */
export const patchNotes = (
  input: PatchNotesInput,
  target: "android" | "desktop" = "android",
): string => {
  const sections = notesSections(input, target);
  return [...section("New", sections.new), ...section("Fixes", sections.fixes)].join("\n");
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [commitsFile = "", bugIssuesFile = "", target] = process.argv.slice(2);
  if (target !== undefined && target !== "desktop")
    throw new Error(`The notes' target is the phone's (none) or desktop, not "${target}".`);
  const lines = (text: string) => text.split(/\r?\n/).filter(Boolean);
  process.stdout.write(
    patchNotes(
      {
        commits: lines(readFileSync(commitsFile, "utf8")),
        bugIssues: lines(readFileSync(bugIssuesFile, "utf8")).map(Number),
        pullRequests: lines(readFileSync(0, "utf8")).map(parseMergedPr),
      },
      target,
    ),
  );
}
