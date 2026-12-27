import type { ArtworkPalette } from "@wave/core";
import * as Effect from "effect/Effect";
import { useEffect, useSyncExternalStore } from "react";

import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";

// Cover colours by artwork path, as read for pages and menu headings.
const coverPalettes = new Map<string, ArtworkPalette | null>();
const coversLoading = new Set<string>();
const coverListeners = new Set<() => void>();
const subscribeCovers = (listener: () => void) => {
  coverListeners.add(listener);
  return () => void coverListeners.delete(listener);
};
/** Covers whose colours are kept, for going back and forth between a few pages. */
const KEPT_COVERS = 32;

const loadCoverPalette = (path: string): void => {
  if (coverPalettes.has(path) || coversLoading.has(path)) return;
  coversLoading.add(path);
  const keep = (palette: ArtworkPalette | null) => {
    coversLoading.delete(path);
    coverPalettes.set(path, palette);
    for (const old of coverPalettes.keys()) {
      if (coverPalettes.size <= KEPT_COVERS) break;
      if (old !== path) coverPalettes.delete(old);
    }
    for (const listener of coverListeners) listener();
  };
  appRuntime
    .runPromise(
      Effect.gen(function* () {
        const store = yield* LibraryStore;
        return yield* store.artworkPalette(path);
      }),
    )
    .then(keep, () => keep(null));
};

/** A cover's colours by its artwork path: undefined while they load, null for no path or none kept. */
export const useCoverPalette = (path: string | null): ArtworkPalette | null | undefined => {
  useEffect(() => {
    if (path !== null) loadCoverPalette(path);
  }, [path]);
  const known = useSyncExternalStore(subscribeCovers, () =>
    path === null ? null : coverPalettes.get(path),
  );
  return known;
};
