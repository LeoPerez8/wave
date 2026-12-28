import { describeFolder, isWithin } from "@wave/core";

export type MusicFolderRoot = {
  readonly path: string;
  readonly trackCount?: number;
  readonly lastScannedAt?: number | null;
};

export type MusicFolderGroup = {
  readonly storage: string;
  readonly roots: readonly {
    readonly path: string;
    readonly exclusions: readonly string[];
  }[];
  /** Excluded paths not covered by any scan root, kept visible so they can be included again. */
  readonly unassigned: readonly string[];
};

/** Group roots by shared storage and attach each exclusion to its most specific covering root. */
export const groupMusicFolders = (
  roots: readonly MusicFolderRoot[],
  excluded: readonly string[],
  labels: { readonly internal: string; readonly sd: string; readonly other: string },
): MusicFolderGroup[] => {
  const groups = new Map<
    string,
    { storage: string; roots: { path: string; exclusions: string[] }[]; unassigned: string[] }
  >();
  const storageFor = (path: string): string => {
    const detected = describeFolder(path).storage;
    return detected === "Internal storage"
      ? labels.internal
      : detected === "SD card"
        ? labels.sd
        : labels.other;
  };
  const groupFor = (storage: string) => {
    const group = groups.get(storage) ?? { storage, roots: [], unassigned: [] };
    groups.set(storage, group);
    return group;
  };
  const orderedRoots = [...roots].sort((a, b) => b.path.length - a.path.length);
  const assigned = new Map<string, string[]>();
  const covered = new Set<string>();
  for (const path of excluded) {
    const root = orderedRoots.find((candidate) => isWithin(path, candidate.path));
    if (root === undefined) continue;
    covered.add(path);
    assigned.set(root.path, [...(assigned.get(root.path) ?? []), path]);
  }
  for (const root of roots) {
    const group = groupFor(storageFor(root.path));
    group.roots.push({ path: root.path, exclusions: assigned.get(root.path) ?? [] });
  }
  for (const path of excluded)
    if (!covered.has(path)) groupFor(storageFor(path)).unassigned.push(path);
  return [...groups.values()];
};
