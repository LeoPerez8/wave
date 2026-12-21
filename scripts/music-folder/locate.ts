/** Locate old list entries locally for recovery after a folder reorganization. */
import { normalizeSearchText, splitCredit } from "../../packages/core/src/index.ts";
import type { FolderFile } from "./plan.ts";

/** One line of `Musicas-to-replace.txt`: `<old genre folder>\t<Artist - Title>`. */
export interface ListEntry {
  readonly folder: string;
  readonly name: string;
  /** The line itself, the entry's key in the replace log. */
  readonly line: string;
}

export const parseReplaceList = (text: string): ListEntry[] =>
  text
    .replace(/^﻿/, "")
    .split(/\r?\n/)
    .flatMap((raw) => {
      const line = raw.normalize("NFC");
      const tab = line.indexOf("\t");
      if (tab < 0) return [];
      return [{ folder: line.slice(0, tab), name: line.slice(tab + 1), line }];
    });

/** One action of the organize job's log (`Musicas-organize-log.jsonl`). */
export interface OrganizeAction {
  readonly phase: string;
  readonly from?: string;
  readonly to?: string;
  readonly path?: string;
  readonly keptAs?: string;
  readonly error?: string;
}

export const parseOrganizeLog = (text: string): OrganizeAction[] =>
  text.split(/\r?\n/).flatMap((line) => {
    if (line.trim() === "") return [];
    try {
      return [JSON.parse(line) as OrganizeAction];
    } catch {
      return [];
    }
  });

/** Where a list entry is in the music folder now, or why it isn't found. */
export type Whereabouts =
  | {
      readonly entry: ListEntry;
      readonly found: true;
      readonly path: string;
      readonly via: "organize log" | "old path" | "tags";
    }
  | { readonly entry: ListEntry; readonly found: false; readonly reason: string };

const pathKey = (path: string): string => path.normalize("NFC").toLowerCase();

/** Old path → new path, from the organize log's successful moves and deleted duplicates. */
const organizedPaths = (log: readonly OrganizeAction[]): Map<string, string> => {
  const moved = new Map<string, string>();
  for (const action of log) {
    if (action.error !== undefined) continue;
    if (action.phase === "move" && action.from && action.to)
      moved.set(pathKey(action.from), action.to);
    if (action.phase === "delete-duplicate" && action.path && action.keptAs)
      moved.set(pathKey(action.path), action.keptAs);
  }
  return moved;
};

export const findOnDisk = (
  entries: readonly ListEntry[],
  files: readonly FolderFile[],
  log: readonly OrganizeAction[],
): Whereabouts[] => {
  const byPath = new Map(files.map((file) => [pathKey(file.path), file.path]));
  const organized = organizedPaths(log);
  const byTags = indexByTags(files);
  return entries.map((entry): Whereabouts => {
    const oldPath = pathKey(`${entry.folder}/${entry.name}.mp3`);
    const newPath = organized.get(oldPath);
    if (newPath !== undefined) {
      const path = byPath.get(pathKey(newPath));
      if (path !== undefined) return { entry, found: true, path, via: "organize log" };
      return {
        entry,
        found: false,
        reason: `the organize log moved it to ${newPath}, which is gone`,
      };
    }
    const old = byPath.get(oldPath);
    if (old !== undefined) return { entry, found: true, path: old, via: "old path" };
    const exact = byTags.get(normalizeSearchText(entry.name)) ?? [];
    const tagged =
      exact.length > 0
        ? exact
        : files.filter((file) => looselyNamed(file, entry)).map((file) => file.path);
    const outside = tagged.filter((path) => !path.startsWith(".thumbnails/"));
    const candidates = outside.length > 0 ? outside : tagged;
    if (candidates.length === 1)
      return { entry, found: true, path: candidates[0] as string, via: "tags" };
    if (candidates.length > 1)
      return {
        entry,
        found: false,
        reason: `${candidates.length} files have its artist and title: ${candidates.join(" | ")}`,
      };
    return { entry, found: false, reason: "no file has its old path or its artist and title" };
  });
};

/** A file's "Artist - Title" keys, folded: with its whole credit and with its first artist only. */
const tagKeys = (file: FolderFile): string[] => {
  const title = file.tags.title?.trim();
  if (!title) return [];
  const artists = (file.tags.artists ?? []).filter((artist) => artist.trim() !== "");
  const credits = artists.length > 0 ? [artists.join(", "), artists[0] as string] : [];
  if (file.tags.artist?.trim()) credits.push(file.tags.artist);
  return [...new Set(credits.map((credit) => normalizeSearchText(`${credit} - ${title}`)))];
};

const words = (text: string): string[] =>
  normalizeSearchText(text)
    .split(" ")
    .filter((word) => word !== "");
const startsWith = (haystack: readonly string[], needle: readonly string[]): boolean =>
  needle.length > 0 && needle.every((word, i) => haystack[i] === word);
const contains = (haystack: readonly string[], needle: readonly string[]): boolean =>
  haystack.some((_, i) => startsWith(haystack.slice(i), needle));

/**
 * Whether [entry]'s old name, as YouTube downloads named files, names [file]:
 * its title (with or without its bracketed notes) starts one of the name's
 * " - " parts, and one of its artists is in the name. "Paramore - Decode (HQ
 * Audio)", "2026 - LAGUM" and "Cazuza - O Tempo Não Pára" for "… (Ao Vivo)".
 */
const looselyNamed = (file: FolderFile, entry: ListEntry): boolean => {
  const title = file.tags.title?.trim();
  if (!title) return false;
  const titles = [words(title), words(title.replace(/\s*[([][^)\]]*[)\]]/g, ""))];
  const parts = entry.name.split(" - ").map(words);
  if (!titles.some((wanted) => parts.some((part) => startsWith(part, wanted)))) return false;
  const credits = [...(file.tags.artists ?? []), file.tags.artist ?? ""].filter(hasText);
  const name = words(entry.name);
  return [...credits, ...credits.flatMap((credit) => splitCredit(credit))].some((artist) =>
    contains(name, words(artist)),
  );
};

const indexByTags = (files: readonly FolderFile[]): Map<string, string[]> => {
  const index = new Map<string, string[]>();
  for (const file of files)
    for (const key of tagKeys(file)) index.set(key, [...(index.get(key) ?? []), file.path]);
  return index;
};

const hasText = (value: string | null | undefined): value is string =>
  value !== null && value !== undefined && value.trim() !== "";
