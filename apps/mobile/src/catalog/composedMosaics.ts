import {
  keepComposedMosaic,
  readComposedMosaics,
  storedComposedMosaics,
  type ComposedMosaics,
} from "@wave/core";
import { Image } from "expo-image";

import { persistedSetting } from "@/lib/persistedSetting";

/**
 * The mosaics of online covers the artwork provider has drawn (#2699). One read when the first
 * is asked for, so a playlist's first frame knows its image, also after Wave restarts.
 */
const mosaics = persistedSetting<ComposedMosaics>({
  key: "covers.mosaics",
  read: readComposedMosaics,
  write: storedComposedMosaics,
  // A first visit draws a screenful: written once, off the turn that found them.
  asyncWrite: true,
  persistDelayMs: 2000,
  persistMaxDelayMs: 10_000,
});

/** The image drawn for mosaic [key], if one was. */
export const composedMosaic = (key: string | undefined): string | undefined =>
  key === undefined ? undefined : mosaics.get().get(key);

/** Keeps [image] as mosaic [key]'s; null forgets it. */
export const keepMosaic = (key: string, image: string | null): void => {
  if (mosaics.get().get(key) !== (image ?? undefined))
    mosaics.set(keepComposedMosaic(mosaics.get(), key, image));
};

const composing = new Set<string>();

/**
 * Has the artwork provider draw [image] while the four covers show, and keeps it for the next
 * visit once drawn. Only its file is wanted, so what's decoded here is a single pixel.
 */
export const composeMosaic = async (key: string, image: string): Promise<void> => {
  if (composing.has(image)) return;
  composing.add(image);
  try {
    const drawn = await Image.loadAsync({ uri: image }, { maxWidth: 1, maxHeight: 1 });
    drawn.release();
    keepMosaic(key, image);
  } catch {
    // Not drawn: the next visit shows the four covers again and asks again.
  } finally {
    composing.delete(image);
  }
};
