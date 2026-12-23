/**
 * The playlist mosaics with online covers that the phone has already drawn as one image
 * (#2699): the image's address, by the addresses of its covers and its size.
 */
import { readStoredTuples, storedTuples, withLatest } from "./storedJson.ts";

export type ComposedMosaics = ReadonlyMap<string, string>;

/** At most this many are kept; past it, the oldest drawn goes and is found again when next seen. */
const COMPOSED_MOSAICS_KEPT = 500;

/** [kept] with mosaic [key] drawn as [image], or without it (null). */
export const keepComposedMosaic = (
  kept: ComposedMosaics,
  key: string,
  image: string | null,
): ComposedMosaics => withLatest(kept, key, image, COMPOSED_MOSAICS_KEPT);

/** [mosaics] as kept on the phone (`readComposedMosaics`). */
export const storedComposedMosaics = (mosaics: ComposedMosaics): string | null =>
  storedTuples(mosaics, "mosaics", (key, image) => [key, image]);

/** The mosaics [stored] keeps (`storedComposedMosaics`): an unreadable entry is left out. */
export const readComposedMosaics = (stored: string | null): ComposedMosaics =>
  new Map(
    readStoredTuples(stored, "mosaics", ([key, image]) =>
      typeof key === "string" && typeof image === "string" ? ([key, image] as const) : null,
    ),
  );
