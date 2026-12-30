import type { Catalogue, YtArtistAlbum } from "@wave/core";

/** The caption beneath an artist Discography release, using only metadata the release provides. */
export const discographyCardDetail = (
  year: number | null,
  kind: "album" | "single" | "ep" | null,
  strings: Catalogue,
  creditedArtists: string | null = null,
): string =>
  [
    ...(year === null ? [] : [String(year)]),
    strings.library.releaseKinds[kind ?? "singleOrEp"],
    creditedArtists,
  ]
    .filter((part): part is string => part !== null && part.length > 0)
    .join(" · ");

/** The provider sometimes groups a release in Singles & EPs without specifying which kind. */
export const ytDiscographyKind = (
  release: YtArtistAlbum,
  shelf: "albums" | "singles",
): "album" | "single" | "ep" | null => {
  if (
    release.releaseType === "album" ||
    release.releaseType === "single" ||
    release.releaseType === "ep"
  )
    return release.releaseType;
  return shelf === "albums" ? "album" : null;
};
