import type { ArtistPhotoFiles } from "@/native/waveNative";

/**
 * A downloaded artist photo and when it was saved: one fetched again keeps its paths (they're
 * named by the artist), so a view keys its cached image on [revision] too.
 */
export type ArtistPhoto = ArtistPhotoFiles & { readonly revision: number };

export type ArtistPhotoBatch = readonly (ArtistPhoto & { readonly key: string })[];

/** Publish all photos found by one lookup pass with one store update. */
export const publishArtistPhotoBatch = (
  updates: ArtistPhotoBatch,
  publish: (
    update: (current: ReadonlyMap<string, ArtistPhoto>) => ReadonlyMap<string, ArtistPhoto>,
  ) => void,
): void => {
  if (updates.length === 0) return;
  publish((current) => {
    const next = new Map(current);
    for (const { key, path, thumbPath, revision } of updates)
      next.set(key, { path, thumbPath, revision });
    return next;
  });
};
