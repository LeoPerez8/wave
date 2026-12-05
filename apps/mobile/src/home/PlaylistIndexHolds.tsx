import type { HomeSectionId } from "@wave/core";
import type { ReactNode } from "react";

import { useCommunityPlaylists } from "./communityPlaylists";
import { useFromYourLibrary } from "./fromYourLibrary";
import { useInYourOrbit } from "./inYourOrbit";

type Holds = Partial<Record<HomeSectionId, number>>;

const useOrbitHold = (): number | undefined => useInYourOrbit()?.length;
const useLibraryHold = (): number | undefined => useFromYourLibrary()?.length;
// Home draws Community playlists only as an index row (Core's `homeSectionForm`), so its row is
// what keeps the kept list's read tied to Home's focus.
const useCommunityHold = (): number => useCommunityPlaylists().length;

/**
 * How many things each playlist section's page holds, undefined while still
 * unread. In your orbit and From your library are kept ready (`homeReady.ts`).
 */
const PLAYLIST_HOLDS = {
  "in-your-orbit": useOrbitHold,
  "from-your-library": useLibraryHold,
  "community-playlists": useCommunityHold,
} as const satisfies Partial<Record<HomeSectionId, () => number | undefined>>;

type PlaylistSection = keyof typeof PLAYLIST_HOLDS;

const isPlaylistSection = (id: HomeSectionId): id is PlaylistSection => id in PLAYLIST_HOLDS;

interface Reading {
  readonly sections: readonly PlaylistSection[];
  readonly holds: Holds;
  readonly children: (holds: Holds) => ReactNode;
}

/** Reads the first of [sections] (keyed by it, so its hook never changes) and passes on the rest. */
function ReadHold({ sections, holds, children }: Reading) {
  const [section, ...rest] = sections as readonly [PlaylistSection, ...PlaylistSection[]];
  const useHold = PLAYLIST_HOLDS[section];
  const held = useHold();
  return (
    <ReadHolds sections={rest} holds={held === undefined ? holds : { ...holds, [section]: held }}>
      {children}
    </ReadHolds>
  );
}

function ReadHolds({ sections, holds, children }: Reading) {
  if (sections.length === 0) return children(holds);
  return (
    <ReadHold key={sections[0]} sections={sections} holds={holds}>
      {children}
    </ReadHold>
  );
}

/**
 * What the pages of In your orbit, From your library and Community playlists
 * hold, for the rows of a Home index of [ids] (Core's `homeIndexEntries`,
 * #1699), handed to [children]. Only the sections among [ids] are read, so an
 * index without them reads nothing and adds no focus listener.
 */
export function PlaylistIndexHolds({
  ids,
  children,
}: {
  ids: readonly HomeSectionId[];
  children: (holds: Holds) => ReactNode;
}) {
  return (
    <ReadHolds sections={ids.filter(isPlaylistSection)} holds={{}}>
      {children}
    </ReadHolds>
  );
}
