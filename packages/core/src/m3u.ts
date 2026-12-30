/**
 * M3U import: reading a `.m3u` / `.m3u8` playlist file and matching its
 * entries to Library tracks by path.
 */

import type { AlertSpec } from "./alert.ts";
import { foldAccentsAndCase } from "./library.ts";
import { scanPath } from "./desktopScan.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";
import { PLAYLIST_NAME_MAX } from "./playlists.ts";

/** One entry of an M3U file. */
export interface M3uEntry {
  /** As written: a path (absolute, or relative to the playlist file) or a URL. */
  readonly location: string;
  /** The `#EXTINF` title before it ("Artist - Title"), when there is one. */
  readonly title: string | null;
}

/** The entries of an M3U (or M3U8) file's text, in file order. */
export const parseM3u = (text: string): M3uEntry[] => {
  const entries: M3uEntry[] = [];
  let title: string | null = null;
  for (const raw of text.split(/\r\n|\n|\r/)) {
    // Trimming also drops a byte-order mark (U+FEFF) before the first line.
    const line = raw.trim();
    if (line === "") continue;
    if (line.startsWith("#")) {
      // `#EXTM3U`, other directives and comments carry nothing Wave uses.
      if (line.toUpperCase().startsWith("#EXTINF:")) title = extinfTitle(line);
      continue;
    }
    entries.push({ location: line, title });
    title = null;
  }
  return entries;
};

const URL_SCHEME = /^[a-z][a-z0-9+.-]*:\/\//i;
const FILE_URL = /^file:(\/\/)?(?=\/)/i;
const WINDOWS_DRIVE = /^[a-z]:\//i;

/**
 * The absolute path an entry's location points to, or null when it isn't a
 * file on this phone (a web address, a Windows drive) or is relative to a
 * playlist file whose folder isn't known. [playlistPath] is the playlist
 * file's own absolute path, when known.
 */
export const resolveM3uPath = (location: string, playlistPath: string | null): string | null => {
  let path = location;
  if (FILE_URL.test(path)) {
    path = path.replace(FILE_URL, "");
    try {
      path = decodeURIComponent(path);
    } catch {
      // A stray "%" that isn't an escape: keep it as written.
    }
  } else if (URL_SCHEME.test(path)) {
    return null;
  }
  path = path.replaceAll("\\", "/");
  if (WINDOWS_DRIVE.test(path)) return null;
  if (!path.startsWith("/")) {
    if (playlistPath === null) return null;
    path = `${playlistPath.slice(0, playlistPath.lastIndexOf("/"))}/${path}`;
  }
  return normalizePath(path);
};

const FILE_URL_ANY = /^file:/i;
const DRIVE_ROOT = /^[a-z]:\//i;
const DRIVE_OR_SHARE = /^([a-z]:|\/\/[^/]+\/[^/]+)/i;

/**
 * The desktop's [resolveM3uPath]: on Windows a playlist from another player
 * writes drive paths (`C:\Music\a.mp3`), network paths, paths from the
 * drive's root and file URLs, and each resolves to the scanner's spelling
 * (`scanPath`), so a Library track's path finds it. Elsewhere the phone's
 * rules hold.
 */
export const resolveDesktopM3uPath = (
  location: string,
  playlistPath: string | null,
  platform: string,
): string | null => {
  if (platform !== "win32") return resolveM3uPath(location, playlistPath);
  let path = location;
  if (FILE_URL_ANY.test(path)) {
    path = path.replace(FILE_URL_ANY, "");
    try {
      path = decodeURIComponent(path);
    } catch {
      // A stray "%" that isn't an escape: keep it as written.
    }
    path = path.replaceAll("\\", "/");
    // file:///C:/a → C:/a; file://host/share/a → //host/share/a.
    if (/^\/{1,3}[a-z]:\//i.test(path)) path = path.replace(/^\/+/, "");
    else if (!path.startsWith("//")) return null;
  } else if (URL_SCHEME.test(path)) {
    return null;
  }
  path = path.replaceAll("\\", "/");
  if (DRIVE_ROOT.test(path) || path.startsWith("//")) return scanPath(path, platform);
  if (/^[a-z]:/i.test(path) || playlistPath === null) return null;
  const playlist = scanPath(playlistPath, platform);
  if (path.startsWith("/")) {
    const root = DRIVE_OR_SHARE.exec(playlist)?.[1];
    return root === undefined ? null : scanPath(root + path, platform);
  }
  return scanPath(`${playlist.slice(0, playlist.lastIndexOf("/"))}/${path}`, platform);
};

/** An absolute path with `.`, `..` and repeated slashes worked out. */
const normalizePath = (path: string): string => {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return `/${parts.join("/")}`;
};

/** Finds Library tracks by their file's path. */
export interface LibraryPathIndex<Id> {
  readonly find: (path: string) => Id | undefined;
}

/** Android's shared storage ignores case, so a path may be written in any. */
export const pathKey = (path: string): string => path.normalize("NFC").toLowerCase();

/** An index of the Library's tracks by path, built once for any number of imports. */
export const libraryPathIndex = <Id>(
  tracks: readonly { readonly id: Id; readonly path: string }[],
): LibraryPathIndex<Id> => {
  const exact = new Map<string, Id>();
  const loose = new Map<string, Id>();
  for (const { id, path } of tracks) {
    exact.set(path, id);
    const key = pathKey(path);
    if (!loose.has(key)) loose.set(key, id);
  }
  return { find: (path) => exact.get(path) ?? loose.get(pathKey(path)) };
};

/** A playlist file as picked: its file name, its absolute path when known, and its text. */
export interface M3uFile {
  readonly name: string;
  readonly path: string | null;
  readonly text: string;
}

/** What importing one M3U file makes. */
export interface M3uImport<Id> {
  /** The playlist's name, from the file's. */
  readonly name: string;
  /** Its songs in file order, each once. */
  readonly trackIds: readonly Id[];
  /** The entries not in the Library, in file order: by `#EXTINF` title, else file name. */
  readonly missing: readonly string[];
}

/**
 * Matches an M3U file's entries to Library tracks by path. [resolve] reads an
 * entry's location: the phone's rules unless a desktop passes its own
 * (`resolveDesktopM3uPath`).
 */
export const planM3uImport = <Id>(
  file: M3uFile,
  library: LibraryPathIndex<Id>,
  resolve: (location: string, playlistPath: string | null) => string | null = resolveM3uPath,
): M3uImport<Id> => {
  const trackIds: Id[] = [];
  const seen = new Set<Id>();
  const missing: string[] = [];
  for (const entry of parseM3u(file.text)) {
    const path = resolve(entry.location, file.path);
    const id = path === null ? undefined : library.find(path);
    if (id === undefined) missing.push(entry.title ?? lastSegment(entry.location));
    else if (!seen.has(id)) {
      seen.add(id);
      trackIds.push(id);
    }
  }
  return { name: playlistNameOf(file.name), trackIds, missing };
};

const lastSegment = (location: string): string => {
  const trimmed = location.replace(/[\\/]+$/, "");
  return trimmed.slice(Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\")) + 1);
};

const PLAYLIST_EXTENSION = /\.m3u8?$/i;

/** Whether a file is an M3U playlist, by its name. */
export const isM3uFileName = (fileName: string): boolean => PLAYLIST_EXTENSION.test(fileName);

const UNNAMED = "Imported Playlist";

/**
 * An imported playlist's name, from its source's (a file's, a linked
 * playlist's title): one `checkPlaylistName` accepts unless another playlist has it.
 */
export const importedPlaylistName = (source: string): string => {
  const name = source.trim().replace(/\s+/g, " ");
  return [...name].slice(0, PLAYLIST_NAME_MAX).join("").trim() || UNNAMED;
};

/** An imported file's playlist name: the file's, without its extension. */
const playlistNameOf = (fileName: string): string =>
  importedPlaylistName(fileName.replace(PLAYLIST_EXTENSION, ""));

/** The playlist that already has [name] (as `checkPlaylistName` compares names), if any. */
export const importNameClash = <P extends { readonly name: string }>(
  name: string,
  playlists: readonly P[],
): P | undefined => {
  const folded = foldAccentsAndCase(name);
  return playlists.find((playlist) => foldAccentsAndCase(playlist.name) === folded);
};

/** Keep Both's name for an imported playlist: [name] with the first number no playlist has. */
export const keepBothName = (name: string, names: readonly string[]): string =>
  suffixPlaylistName(name, new Set(names.map(foldAccentsAndCase)));

const suffixPlaylistName = (name: string, taken: ReadonlySet<string>): string => {
  for (let n = 2; ; n++) {
    const suffix = ` ${n}`;
    const base = [...name]
      .slice(0, PLAYLIST_NAME_MAX - suffix.length)
      .join("")
      .trimEnd();
    const candidate = `${base}${suffix}`;
    if (!taken.has(foldAccentsAndCase(candidate))) return candidate;
  }
};

/** Reserve each name as it is chosen, folding the existing names only once per import. */
export const importNames = (playlists: readonly { readonly name: string }[]) => {
  const taken = new Set(playlists.map((playlist) => foldAccentsAndCase(playlist.name)));
  return (wanted: string): string => {
    const key = foldAccentsAndCase(wanted);
    const name = taken.has(key) ? suffixPlaylistName(wanted, taken) : wanted;
    taken.add(name === wanted ? key : foldAccentsAndCase(name));
    return name;
  };
};

/** Asks what to do when an imported playlist's name is taken: Replace, or Keep Both (also Back). */
export const confirmImportReplace = (
  name: string,
  language: AppLanguage = "en",
): AlertSpec & { readonly action: NonNullable<AlertSpec["action"]> } => {
  const text = catalogueOf(language).imports;
  return {
    title: text.replaceTitle(name),
    message: text.replaceMessage(name),
    action: { label: text.replace, destructive: true },
    dismissLabel: text.keepBoth,
  };
};

/** What became of one picked file. */
export type M3uImportOutcome =
  | {
      readonly kind: "imported";
      readonly name: string;
      readonly songs: number;
      readonly missing: readonly string[];
      /** It replaced the songs of a playlist that had its name. */
      readonly replaced: boolean;
    }
  /** None of its entries are in the Library, so no playlist was made. */
  | { readonly kind: "nothingFound"; readonly file: string; readonly missing: readonly string[] }
  | { readonly kind: "notPlaylist"; readonly file: string }
  | { readonly kind: "unreadable"; readonly file: string };

/** The summary shown once an import is done: a title, then one section per file. */
export interface M3uImportSummary {
  readonly title: string;
  readonly sections: readonly {
    readonly heading: string;
    readonly detail: string;
    /** The entries left out, to list under it. */
    readonly missing: readonly string[];
  }[];
}

const sectionOf = (
  outcome: M3uImportOutcome,
  text: ReturnType<typeof catalogueOf>["imports"],
): M3uImportSummary["sections"][number] => {
  switch (outcome.kind) {
    case "imported":
      return {
        heading: outcome.name,
        detail: [
          ...(outcome.replaced ? [text.replaced] : []),
          text.songs(outcome.songs),
          ...(outcome.missing.length === 0 ? [] : [text.notInLibrary(outcome.missing.length)]),
        ].join(" · "),
        missing: outcome.missing,
      };
    case "nothingFound":
      return {
        heading: outcome.file,
        detail:
          outcome.missing.length === 0
            ? text.listsNoSongs
            : text.noneInLibrary(outcome.missing.length),
        missing: outcome.missing,
      };
    case "notPlaylist":
      return { heading: outcome.file, detail: text.notM3u, missing: [] };
    case "unreadable":
      return { heading: outcome.file, detail: text.couldntBeRead, missing: [] };
  }
};

export const summarizeM3uImport = (
  outcomes: readonly M3uImportOutcome[],
  language: AppLanguage = "en",
): M3uImportSummary => {
  const text = catalogueOf(language).imports;
  const imported = outcomes.flatMap((outcome) => (outcome.kind === "imported" ? [outcome] : []));
  const only = imported.length === 1 ? imported[0] : undefined;
  return {
    title:
      only !== undefined
        ? text.importedName(only.name)
        : imported.length === 0
          ? text.nothingImported
          : text.importedPlaylists(imported.length),
    sections: outcomes.map((outcome) => sectionOf(outcome, text)),
  };
};

/** The title of `#EXTINF:<seconds> <attributes>,<title>`: after the first comma outside quotes. */
const extinfTitle = (line: string): string | null => {
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) return line.slice(i + 1).trim() || null;
  }
  return null;
};
