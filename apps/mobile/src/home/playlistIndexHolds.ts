import type { HomeSectionId } from "@wave/core";
import { useMemo } from "react";

import { useCommunityPlaylists } from "./communityPlaylists";
import { useFromYourLibrary } from "./fromYourLibrary";
import { useInYourOrbit } from "./inYourOrbit";

/**
 * How many things the pages of In your orbit, From your library and Community
 * playlists hold, for their rows of Home's index (Core's `homeIndexEntries`,
 * #1699); a section still unread is left out. All three reads are kept ready
 * (`homeReady.ts`, Community playlists' kept list), and Community playlists'
 * read stays tied to Home's focus through it.
 */
export const usePlaylistIndexHolds = (): Partial<Record<HomeSectionId, number>> => {
  const orbit = useInYourOrbit()?.length;
  const library = useFromYourLibrary()?.length;
  const community = useCommunityPlaylists().length;
  return useMemo(
    () => ({
      ...(orbit === undefined ? {} : { "in-your-orbit": orbit }),
      ...(library === undefined ? {} : { "from-your-library": library }),
      "community-playlists": community,
    }),
    [orbit, library, community],
  );
};
