/** The Library tab's entries, in the order it lists them. */
export const LIBRARY_SECTION_SLUGS = [
  "playlists",
  "artists",
  "albums",
  "songs",
  "genres",
  "favorites",
] as const;

export type LibrarySectionSlug = (typeof LIBRARY_SECTION_SLUGS)[number];
