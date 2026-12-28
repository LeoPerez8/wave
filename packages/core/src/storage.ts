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
    free,
    capacity: size(phone?.capacity),
  };
}
