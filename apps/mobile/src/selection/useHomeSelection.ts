import { shownTiles } from "@wave/core";
import { useCallback, useLayoutEffect, useMemo, useState } from "react";

import type { ActionItems } from "@/playback/actionTargets";
import { mixedItemKey, mixedTarget, type MixedItem } from "@/playback/mixedItems";
import { perfCount } from "@/perf/perf";

import { currentSelection } from "./selection";
import { useListSelection } from "./useListSelection";

/** While anything is checked, a tile that leaves Home may be one of them. */
const selecting = (): boolean => currentSelection().keys.size > 0;

/**
 * One selection shared by Home's independently mounted sections. Each part
 * of Home that draws tiles reports them with `useHomeTiles`; the actions take
 * the checked tiles in the order they were checked, each as last drawn. Tiles
 * all of one kind (songs, albums, artists, playlists) get that kind's bar;
 * kinds together get the mixed one (Core's `itemActions`). Home has no
 * Select All. The Library's shelf, a Home section, has a selection of its own. A checked
 * tile that leaves Home (a mix refreshed away) stays checked as last seen.
 * Reporting computes no key: a return to Home reports every part again, and
 * keys are needed only once a selection reads the tiles (#1590).
 */
export function useHomeSelection() {
  const [tiles] = useState(() => shownTiles<MixedItem, string>(mixedItemKey, selecting));
  const target = useCallback((selected: readonly MixedItem[]): ActionItems => {
    const available = new Map(selected.map((item) => [mixedItemKey(item), item]));
    const ordered = [...currentSelection().keys].flatMap((key) => {
      const item = available.get(key);
      return item === undefined ? [] : [item];
    });
    // One kind checked keeps its bar; kinds together plan from what Home shows and read on action.
    const shared = mixedTarget(ordered);
    return shared.kind === "mixed" ? { ...shared, readOnAction: true } : shared;
  }, []);
  const selection = useListSelection({
    items: tiles.items,
    keyOf: mixedItemKey,
    target,
    lookup: tiles.lookup,
    selectAll: false,

    // Select to Here would cross sections; off for now.
    range: false,
  });

  // One object per selection change, as `useListSelection` gives, so memoized sections keep it.
  return useMemo(
    () => ({ ...selection, show: tiles.show, hide: tiles.hide, enabled: true }),
    [selection, tiles],
  );
}

export type HomeSelection = ReturnType<typeof useHomeSelection>;

/**
 * Reports the tiles a part of Home draws ([items], in its order) to Home's
 * selection while it shows them (nothing without a selection): drawn again,
 * they replace the part's last ones; gone from Home, they leave the
 * selection's list. One layout effect, run again only when the part draws
 * other tiles (or Home shows it again), and it computes no key.
 */
export function useHomeTiles(
  selection: HomeSelection | undefined,
  items: readonly MixedItem[],
): void {
  const [part] = useState(() => ({}));
  const show = selection?.show;
  const hide = selection?.hide;
  useLayoutEffect(() => {
    perfCount("homeTiles.layoutEffect");
    if (show === undefined || hide === undefined) return;
    show(part, items);
    return () => hide(part);
  }, [part, show, hide, items]);
}
