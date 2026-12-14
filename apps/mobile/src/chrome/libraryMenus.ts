import type { ArtistRow } from "@wave/client";
import { itemActions, type NativeMenuEntry } from "@wave/core";

import type { LibrarySection } from "@/catalog/sections";
import type { ActionItems } from "@/playback/actionTargets";
import { itemActionPress } from "@/playback/itemActions";
import { playTarget } from "@/playback/playTarget";
import { ytMusicEnabled } from "@/settings/ytMusic";

/**
 * A Library entry's native menu (#2251): its sheet's Play and Shuffle, then Core's entries for
 * a Library entry, planned from what is in memory so the Activity's native host can show it
 * before JavaScript hears of the hold. [run] runs a chosen entry as the React menu would.
 */
export const librarySectionMenu = (
  section: LibrarySection,
  here: string,
): {
  readonly entries: readonly NativeMenuEntry[];
  readonly run: (action: string) => void;
} => {
  const target: ActionItems = { kind: "section", items: [section] };
  const planned = itemActions<ArtistRow>({
    kind: "section",
    items: [{}],
    surface: "menu",
    here,
    ytMusic: ytMusicEnabled(),
  });
  return {
    entries: [
      { action: "play" },
      { action: "shuffle" },
      ...planned.map(({ action }) => ({ action })),
    ],
    run: (action) => {
      if (action === "play" || action === "shuffle")
        return playTarget(target, action === "shuffle");
      const entry = planned.find((each) => each.action === action);
      if (entry === undefined) return;
      itemActionPress({ target, surface: "menu", finish: () => {}, here, find: () => null })(
        entry,
      )();
    },
  };
};
