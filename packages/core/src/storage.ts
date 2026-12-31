import { catalogueOf, type AppLanguage } from "./localisation.ts";
import { formatStorageSize } from "./qualityReplacement.ts";

export interface PhoneStorage {
  readonly app: number | null;
  readonly dataIncludingCache: number | null;
  readonly cache: number | null;
  readonly free: number | null;
  readonly capacity: number | null;
}

export function storageUsage(
  phone: PhoneStorage | null,
  files: { count: number; bytes: number } | null,
  language: AppLanguage,
  songsInside: boolean | null = true,
) {
  const strings = catalogueOf(language);
  const s = strings.library.storage;
  const size = (bytes: number | null | undefined) =>
    bytes == null || bytes < 0
      ? "—"
      : bytes === 0
        ? strings.downloads.megabytes("0")
        : formatStorageSize(bytes, language);
  const app = phone?.app;
  const data = phone?.dataIncludingCache;
  const cache = phone?.cache;
  const wave = size(app == null || data == null ? null : app + data);
  const songs = size(files?.bytes === 0 && files.count > 0 ? null : files?.bytes);
  const free = size(phone?.free);
  const slices = storageSlices(phone, files, songsInside);
  const rest = slices?.find(({ part }) => part === "other")?.bytes ?? 0;
  const summary = [s.wave + " " + wave, strings.tabs.songs + " " + songs, s.free + " " + free]
    .map((part) => part.replaceAll(" ", "\u00a0"))
    .join(" · ");
  return {
    summary,
    wave,
    app: size(app),
    data: size(data == null || cache == null ? null : data - cache),
    cache: size(cache),
    local: s.local(files?.count ?? null),
    songs,
    other: size(slices === null ? null : rest),
    free,
    capacity: size(phone?.capacity),
    slices,
  };
}

/** What the storage bar divides the phone into, in its order. */
export type StoragePart = "wave" | "songs" | "other" | "free";

export interface StorageSlice {
  readonly part: StoragePart;
  readonly bytes: number;
  /** Its share of the phone, 0 to 100. */
  readonly percent: number;
  /** Its share of the bar, 0 to 1: at least what can be seen and touched. */
  readonly width: number;
}

/** The narrowest slice, as a share of the bar: 9 dp on a phone 384 dp wide. */
const MIN_WIDTH = 0.027;

/** Widths that keep to [shares], none under the minimum: what those gain, the wider ones give. */
const visibleWidths = (shares: readonly number[]): number[] => {
  const narrow = new Set<number>();
  for (;;) {
    const wide = shares.reduce((sum, share, at) => (narrow.has(at) ? sum : sum + share), 0);
    const room = 1 - narrow.size * MIN_WIDTH;
    const widths = shares.map((share, at) => (narrow.has(at) ? MIN_WIDTH : (share / wide) * room));
    const under = widths.flatMap((width, at) => (width < MIN_WIDTH ? [at] : []));
    if (under.length === 0) return widths;
    for (const at of under) narrow.add(at);
  }
};

/**
 * The storage bar, or null while a number is missing: it never draws a guess. [songsInside] is
 * whether every music folder is on the phone's own storage, null until known. Songs on a card, or
 * that add up to more than the phone has used, have no slice: they aren't part of its capacity.
 */
export function storageSlices(
  phone: PhoneStorage | null,
  files: { count: number; bytes: number } | null,
  songsInside: boolean | null,
): readonly StorageSlice[] | null {
  if (phone === null || files === null || songsInside === null) return null;
  const { app, dataIncludingCache, free, capacity } = phone;
  if (app === null || dataIncludingCache === null || free === null || !capacity) return null;
  if (files.count > 0 && files.bytes === 0) return null;
  const wave = app + dataIncludingCache;
  const rest = capacity - free - wave;
  if (rest < 0) return null;
  const songs = songsInside && files.bytes <= rest ? files.bytes : 0;
  const parts = (
    [
      ["wave", wave],
      ["songs", songs],
      ["other", rest - songs],
      ["free", free],
    ] as const
  ).filter(([, bytes]) => bytes > 0);
  const widths = visibleWidths(parts.map(([, bytes]) => bytes / capacity));
  return parts.map(([part, bytes], at) => ({
    part,
    bytes,
    percent: (bytes / capacity) * 100,
    width: widths[at]!,
  }));
}

/** A slice's name and share, as the bar says it under a finger. */
export const storageSliceLabel = (
  { part, percent }: StorageSlice,
  language: AppLanguage,
): string => {
  const strings = catalogueOf(language);
  const s = strings.library.storage;
  return s.share(part === "songs" ? strings.tabs.songs : s[part], Math.round(percent));
};

/** Which slice is [at] of the way along the bar; a finger past an end stays on the last one. */
export const storageSliceAt = (slices: readonly StorageSlice[], at: number): number => {
  "worklet";
  let end = 0;
  for (let index = 0; index < slices.length - 1; index++) {
    end += slices[index]!.width;
    if (at < end) return index;
  }
  return slices.length - 1;
};
