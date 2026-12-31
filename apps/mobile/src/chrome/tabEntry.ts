import { tabScreensEffects, type TabBarTab } from "@wave/core";
import { useCallback } from "react";

import { measuredVerdict } from "@/glass/phoneEffects";
import { activeTiming, timingTransitionEnd } from "@/lib/timing";
import { recallSearchGlyph, sendSearchGlyph } from "@/search/glyphFlight";

/**
 * A tapped tab's arrival, for `useTabSwitches`: the tab shows at once, whole and in its place, so
 * its first drawn frame is the final one, and the switch's timing ends in the commit showing it.
 *
 * It has no slide and no fade on any phone. Their start is a UI thread value, set from the commit
 * that shows the tab, and nothing holds that commit's frame for it: the tab showed whole, dropped
 * to half and came up again (#1653 on a weak phone, #3358 on a fast one). Set before the switch,
 * it would dim the tab being left for as long as the switch takes.
 *
 * Search's glyph still flies between its button and its field (`glyphFlight`), drawn over the tabs;
 * on a phone measured weak it stays put.
 */
export function useTabEntry(): (from: TabBarTab, to: TabBarTab) => void {
  const still = tabScreensEffects(measuredVerdict()) === "simple";
  return useCallback(
    (from: TabBarTab, to: TabBarTab) => {
      if (!still) {
        if (to === "search") sendSearchGlyph();
        else if (from === "search") recallSearchGlyph();
      }
      const timing = activeTiming();
      if (timing) timingTransitionEnd(timing.id);
    },
    [still],
  );
}
