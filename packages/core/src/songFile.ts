/** A song's file as its Song Details card says it: what it is, and where. */
import { formatNumber } from "./formatting.ts";
import { copyFormat } from "./libraryHealth.ts";
import { catalogueOf, type AppLanguage } from "./localisation.ts";
import { describeFolder } from "./scanRoots.ts";

/** A Library file: where it is, and what the index knows of it once read. */
export interface SongFile {
  readonly path: string;
  /** Null when the file doesn't say. */
  readonly bitrateKbps?: number | null;
  readonly sizeBytes?: number;
}

export interface SongFileLines {
  /** "FLAC · 912 kbps · 32.4 MB": what isn't known is left out. */
  readonly facts: string;
  /** The folder from its storage's root ("Music/Wave"), or the storage's name at the root. */
  readonly folder: string;
}

/** One file's size, to a tenth: a song's file is a few MB, where a whole one says too little. */
export const songFileSize = (bytes: number, language: AppLanguage): string => {
  const { megabytes, gigabytes } = catalogueOf(language).downloads;
  const tenths = (value: number) => Math.max(0.1, Math.round(value * 10) / 10);
  const mb = tenths(bytes / 1e6);
  return mb < 1000
    ? megabytes(formatNumber(language, mb))
    : gigabytes(formatNumber(language, tenths(bytes / 1e9)));
};

export const songFileLines = (
  { path, bitrateKbps, sizeBytes }: SongFile,
  language: AppLanguage,
): SongFileLines => {
  const catalogue = catalogueOf(language);
  const { storage, relativePath } = describeFolder(path.slice(0, path.lastIndexOf("/")), catalogue);
  return {
    facts: catalogue.libraryHealth.copyLine(
      copyFormat({ path }),
      bitrateKbps ? bitrateKbps : null,
      sizeBytes === undefined ? "" : songFileSize(sizeBytes, language),
    ),
    folder: relativePath || storage || path,
  };
};
