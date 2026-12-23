import type { Catalogue, LibraryEntryId } from "@wave/core";

/** An entry's name, on its Library row and in Edit Library. */
export const libraryEntryLabel = (id: LibraryEntryId, strings: Catalogue): string => {
  if (id === "recognized") return strings.recognizedSongs.title;
  if (id === "followed") return strings.settings.followedArtists;
  return strings.tabs[id];
};
