import type { ArtistPhotoFiles } from "@/native/waveNative";

export type ArtistPhotoBatch = readonly (ArtistPhotoFiles & { readonly key: string })[];

/** Publish all photos found by one lookup pass with one store update. */
export const publishArtistPhotoBatch = (
  updates: ArtistPhotoBatch,
  publish: (
    update: (
      current: ReadonlyMap<string, ArtistPhotoFiles>,
    ) => ReadonlyMap<string, ArtistPhotoFiles>,
  ) => void,
): void => {
  if (updates.length === 0) return;
  publish((current) => {
    const next = new Map(current);
    for (const { key, path, thumbPath } of updates) next.set(key, { path, thumbPath });
    return next;
  });
};
