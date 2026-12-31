/**
 * One open level of a music folder's tree (Settings › Music folders): a branch per subfolder, in
 * the Library or left out. Only that level is listed; what is left out deeper is counted from the
 * exclusions already in memory.
 */
import { compareNames } from "./compareNames.ts";
import { isWithin } from "./scanRoots.ts";

/** What was read inside a folder; `unlisted` where this APK can't list folders. */
export type FolderListing = readonly string[] | "reading" | "unreadable" | "unlisted";

export interface FolderBranchesInput {
  readonly folder: string;
  readonly listing: FolderListing;
  /** The folders left out whose tree this is. */
  readonly excluded: readonly string[];
  /** Every music folder: one inside another has a tree of its own. */
  readonly roots: readonly string[];
  /** How many folders the parts opened so far hold. */
  readonly shown: number;
}

export interface FolderBranch {
  readonly path: string;
  readonly name: string;
  /** Left out of the Library. */
  readonly out: boolean;
  /** How many folders are left out somewhere inside it. */
  readonly outInside: number;
  /** The trunk going on below it: full while a folder in the Library follows; null at the end. */
  readonly trunk: "full" | "dashed" | null;
}

export interface FolderBranches {
  readonly branches: readonly FolderBranch[];
  /** The folders waiting for the next part, and how many of them are left out. */
  readonly more: { readonly folders: number; readonly out: number } | null;
  readonly note: "empty" | "unreadable" | null;
}

export const folderBranches = ({
  folder,
  listing,
  excluded,
  roots,
  shown,
}: FolderBranchesInput): FolderBranches => {
  const base = folder.endsWith("/") ? folder : `${folder}/`;
  const listed = typeof listing === "string" ? [] : listing;
  const out = new Set(excluded);
  /** How many are left out below each subfolder, by its path. */
  const below = new Map<string, string[]>();
  for (const path of excluded) {
    if (!isWithin(path, folder) || path === folder) continue;
    const child = base + path.slice(base.length).split("/", 1)[0]!;
    below.set(child, [...(below.get(child) ?? []), path]);
  }
  const children = listed.map((name) => base + name);
  const present = new Set(children);
  // Not listed (yet, or any more): shown by itself, or nothing could put it back.
  const loose = [...below].flatMap(([child, paths]) => (present.has(child) ? [] : paths));
  const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
  const all = [...children.filter((path) => !roots.includes(path)), ...loose]
    .map((path) => ({ path, name: nameOf(path) }))
    .sort((a, b) => compareNames(a.name, b.name) || compareNames(a.path, b.path));
  // A part that would leave one folder behind takes it: its row is no shorter than the button.
  const end = all.length <= shown + 1 ? all.length : shown;
  const rows = all.slice(0, end);
  const waiting = all.slice(end);
  const lastIn = rows.findLastIndex(({ path }) => !out.has(path));
  return {
    branches: rows.map(({ path, name }, at) => ({
      path,
      name,
      out: out.has(path),
      outInside: out.has(path) ? 0 : (below.get(path)?.length ?? 0),
      trunk: at < lastIn ? "full" : at < all.length - 1 ? "dashed" : null,
    })),
    more:
      waiting.length === 0
        ? null
        : {
            folders: waiting.length,
            out: waiting.reduce(
              (sum, { path }) => sum + (out.has(path) ? 1 : (below.get(path)?.length ?? 0)),
              0,
            ),
          },
    note:
      listing === "unreadable"
        ? "unreadable"
        : typeof listing !== "string" && all.length === 0
          ? "empty"
          : null,
  };
};
