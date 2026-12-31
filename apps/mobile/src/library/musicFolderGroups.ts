import { describeFolder, isWithin, type Catalogue } from "@wave/core";

export type MusicFolderRoot = {
  readonly path: string;
  readonly trackCount?: number;
  readonly lastScannedAt?: number | null;
};

export type MusicFolderLabel = {
  readonly name: string;
  readonly location: string | null;
  readonly actionName: string;
};

export type MusicFolderGroup = {
  readonly storage: string;
  readonly labelFor: (path: string) => MusicFolderLabel;
  readonly roots: readonly {
    readonly path: string;
    readonly exclusions: readonly string[];
  }[];
  /** Excluded paths not covered by any scan root, kept visible so they can be included again. */
  readonly unassigned: readonly string[];
};

function repeated(values: readonly string[]): Set<string> {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return duplicates;
}

/** Group roots by shared storage and attach each exclusion to its most specific covering root. */
export const groupMusicFolders = (
  roots: readonly MusicFolderRoot[],
  excluded: readonly string[],
  strings: Catalogue,
): MusicFolderGroup[] => {
  const paths = [...roots.map((root) => root.path), ...excluded];
  const folders = new Map(paths.map((path) => [path, describeFolder(path, strings)]));
  const groups = new Map<
    string,
    { storage: string; roots: { path: string; exclusions: string[] }[]; unassigned: string[] }
  >();
  const groupFor = (path: string) => {
    const { storage, relativePath } = folders.get(path)!;
    // The prefix removed by Core is the volume, even when two cards share a translated name.
    const volume =
      storage === null ? "" : relativePath ? path.slice(0, -relativePath.length - 1) : path;
    const group = groups.get(volume) ?? {
      storage: storage ?? strings.settings.otherMusicLocations,
      roots: [],
      unassigned: [],
    };
    groups.set(volume, group);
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
    const group = groupFor(root.path);
    group.roots.push({ path: root.path, exclusions: assigned.get(root.path) ?? [] });
  }
  for (const path of excluded) if (!covered.has(path)) groupFor(path).unassigned.push(path);
  // Actions and confirmations must identify a folder without the section heading, even
  // when the other folder is under a collapsed root or outside the current scan roots.
  const labels = [...folders.values()];
  const sharedNames = repeated(labels.map((folder) => folder.name));
  const sharedPaths = repeated(labels.map((folder) => folder.relativePath));
  const sharedStorage = repeated([...groups.values()].map((group) => group.storage));
  return [...groups].map(([volume, group]) => {
    const storage = sharedStorage.has(group.storage)
      ? `${group.storage} ${volume.slice(volume.lastIndexOf("/") + 1)}`
      : group.storage;
    const labelFor = (path: string): MusicFolderLabel => {
      const known = folders.get(path);
      const { name, relativePath } = known ?? describeFolder(path, strings);
      const slash = relativePath.lastIndexOf("/");
      const parent = slash > 0 ? strings.settings.folderPath(relativePath.slice(0, slash)) : null;
      // A subfolder listed only now: its whole path, and its card's name when there is another.
      if (known === undefined)
        return {
          name,
          location: parent,
          actionName: groups.size > 1 ? `${storage} · ${relativePath}` : relativePath,
        };
      if (!sharedNames.has(name)) return { name, location: parent, actionName: name };
      if (parent && !sharedPaths.has(relativePath))
        return { name, location: parent, actionName: relativePath };
      return {
        name,
        location: parent ? `${storage} · ${parent}` : storage,
        actionName: relativePath ? `${storage} · ${relativePath}` : storage,
      };
    };
    return { ...group, storage, labelFor };
  });
};
