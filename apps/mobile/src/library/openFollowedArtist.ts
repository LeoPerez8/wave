import type { FollowedArtist } from "@wave/core";

import { openPageFor } from "./pageOpening";

/**
 * A followed (or followable) artist's page: the Library's when it has them,
 * else their YouTube Music page.
 */
export const openFollowedArtist = async (
  artist: Pick<FollowedArtist, "name"> & { readonly ytBrowseId?: string | null },
): Promise<void> => {
  await openPageFor({ kind: "artist", name: artist.name, browseId: artist.ytBrowseId ?? null });
};
