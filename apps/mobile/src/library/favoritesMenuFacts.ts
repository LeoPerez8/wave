import { LibraryStore } from "@/library/LibraryStore";
import { useLibraryFacts } from "@/library/libraryFacts";
import { appRuntime } from "@/library/runtime";

/** What the Favorites Library entry's menu opens from. */
export interface FavoritesMenuFacts {
  /** Something starred lacks its file (Core's `favoritesDownloadable`). */
  readonly downloadable: boolean;
}

const readFacts = (): Promise<FavoritesMenuFacts> =>
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  appRuntime.runPromise(LibraryStore.use((store) => store.favoritesMenuFacts));
const KINDS = ["favorites", "tracks"] as const;

/**
 * The Favorites Library entry's menu facts, read once and again when favorites or songs change
 * (one read, never one per hold): its native menu plans its download entries from them (#2251).
 * Undefined until read, or while not [active].
 */
export const useFavoritesMenuFacts = (active = true): FavoritesMenuFacts | undefined =>
  useLibraryFacts(readFacts, KINDS, active);
