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
};

/** Group roots by shared storage and attach each exclusion to its most specific covering root. */
export const groupMusicFolders = (
  roots: readonly MusicFolderRoot[],
  excluded: readonly string[],
  labels: { readonly internal: string; readonly sd: string; readonly other: string },
): MusicFolderGroup[] => {
  const groups = new Map<
    string,
    { storage: string; roots: { path: string; exclusions: string[] }[] }
  >();
  const orderedRoots = [...roots].sort((a, b) => b.path.length - a.path.length);
  const assigned = new Map<string, string[]>();
  for (const path of excluded) {
    const root = orderedRoots.find((candidate) => isWithin(path, candidate.path));
    if (root !== undefined) assigned.set(root.path, [...(assigned.get(root.path) ?? []), path]);
  }
  for (const root of roots) {
    const detected = describeFolder(root.path).storage;
    const storage =
      detected === "Internal storage"
        ? labels.internal
        : detected === "SD card"
          ? labels.sd
          : labels.other;
    const group = groups.get(storage) ?? { storage, roots: [] };
    group.roots.push({ path: root.path, exclusions: assigned.get(root.path) ?? [] });
    groups.set(storage, group);
  }
  return [...groups.values()];
};
