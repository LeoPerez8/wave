import { useMemo } from "react";

import { useYtMusicEnabled } from "@/settings/ytMusic";
import { discoverMixRowsToBuild, type DiscoverMixesSection } from "@wave/core";

import { useDiscoverMixes, useDiscoverMixesFocus } from "./discoverMixes.ts";
import { homeOpeningState, type HomeContent } from "./homeOpening.ts";
import { useHomeArrangement } from "./homeArrangementSetting.ts";
import { useMagicQueueSection, type MagicQueueSection } from "./magicQueueSection.ts";

export type HomeDiscoverRows = {
  readonly artistMixes: DiscoverMixesSection;
  readonly magicQueue: MagicQueueSection;
};

/** Runs the mix hooks once for Home; its two row sections consume their own slice. */
export const useHomeDiscoverRows = (home: HomeContent): HomeDiscoverRows => {
  const ytMusic = useYtMusicEnabled();
  const { played, empty } = homeOpeningState(home);
  const { sections, discoverRows } = useHomeArrangement();
  const builds = discoverMixRowsToBuild(discoverRows, { empty });
  const hasMixSection = sections.includes("magic-queue") || sections.includes("artist-mixes");
  useDiscoverMixesFocus(ytMusic && hasMixSection, played, empty);
  const artistMixes = useDiscoverMixes(
    "artist-mixes",
    empty,
    builds.includes("artist-mixes"),
    discoverRows.includes("artist-mixes"),
  );
  // Magic Queue's empty-library fallback can use Artist mixes while its own section is hidden.
  const magicQueue = useMagicQueueSection(
    ytMusic && hasMixSection && discoverRows.includes("magic-queue"),
    artistMixes,
  );
  return useMemo(() => ({ artistMixes, magicQueue }), [artistMixes, magicQueue]);
};
