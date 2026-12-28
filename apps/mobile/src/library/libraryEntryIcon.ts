import type { LibraryEntryId } from "@wave/core";

/** The fixed, thin native glyph drawn at the leading edge of a Library category row. */
export const libraryEntryIcon = (
  id: LibraryEntryId,
): "songs" | "playlists" | "albums" | "artists" | "genres" | "favorites" =>
  id === "recognized" ? "songs" : id === "followed" ? "artists" : id;
