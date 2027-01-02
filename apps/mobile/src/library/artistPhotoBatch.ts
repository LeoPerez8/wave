import type { ArtistPhotoFiles } from "@/native/waveNative";

/**
 * A downloaded artist photo and when it was saved: one fetched again keeps its paths (they're
 * named by the artist), so a view keys its cached image on [revision] too.
 */
export type ArtistPhoto = ArtistPhotoFiles & { readonly revision: number };

export type ArtistPhotoBatch = readonly (ArtistPhoto & { readonly key: string })[];

/**
 * The photos [saved] as a map, each that didn't change as the object it is in [current], or
 * [current] itself when none did: what draws a photo draws again only for a new one.
 */
export const keepArtistPhotos = (
  current: ReadonlyMap<string, ArtistPhoto>,
  saved: ArtistPhotoBatch,
): ReadonlyMap<string, ArtistPhoto> => {
  let changed = saved.length !== current.size;
  const next = new Map<string, ArtistPhoto>();
  for (const { key, path, thumbPath, revision } of saved) {
    const kept = current.get(key);
    const same = kept?.path === path && kept.thumbPath === thumbPath && kept.revision === revision;
    if (!same) changed = true;
    next.set(key, same ? kept : { path, thumbPath, revision });
  }
  return changed ? next : current;
};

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
