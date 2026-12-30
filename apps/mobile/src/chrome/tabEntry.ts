import { scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { activeTiming, timingMotionStarted, timingTransitionEnd } from "@/lib/timing";
import { tabScreensEffects, type TabBarTab } from "@wave/core";
import { useCallback } from "react";
import {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { measuredVerdict } from "@/glass/phoneEffects";
import { ENTRY } from "@/motion/entry";
import { recallSearchGlyph, sendSearchGlyph } from "@/search/glyphFlight";
import { useTabBar } from "@/settings/tabBar";

/**
 * The style for the view holding the tab screens, and `enter`, which plays
 * a tapped tab's arrival: the new screen slides in from the tapped tab's side
 * while it fades up from `ENTRY.tabOpacity`. It is never transparent, so the
 * content (ready at once for a kept tab) shows from the first frame. With
 * reduce motion it only fades. Search doesn't slide: its button's glyph flies into its field and
 * back (`glyphFlight`), so the field stands still to receive it. `useTabSwitches` decides when a tab enters:
 * only after a tap, so launching, links and Back switch without motion.
 *
 * The motion starts once the tab's first frame is drawn (#1536): the frame that attaches, lays
 * out and draws the tab shows it still, where the slide starts, and the slide runs from the UI
 * frame after it. Started in the same commit, the slide shared its first frames with that work
 * and lost some of them. Its UI frames are counted apart from then (`timingMotionStarted`), and
 * the tab switch's timing still ends as it ends.
 *
 * A phone measured weak shows a tapped tab at once (#1551): no slide and no fade, so its first
 * drawn frame is the final one. Nothing is marked as its motion, and its timing ends in the
 * commit showing it, settling once the tab is drawn, as a switch with no entry does. The
 * measured verdict decides, fixed for the session as the way hidden tabs are kept is, and never
 * the owner's Full glass (#1653): Full glass changes the glass, not the tab's motion. With the
 * slide back on a weak phone, Home showed in place, then jumped back and slid in: the slide's
 * start reaches the screen a frame after the tab's first one, and a frozen Home's return makes
 * that frame long. A phone measured full, or not measured yet, slides as above; reduce motion
 * only changes what a sliding phone plays.
 */
export function useTabEntry() {
  const reduceMotion = useReducedMotion();
  const still = tabScreensEffects(measuredVerdict()) === "simple";
  const bar = useTabBar();
  const progress = useSharedValue(1);
  const side = useSharedValue(0);
  // The latest tap's entry: a newer one takes over an entry still waiting for its first frame.
  const entries = useSharedValue(0);

  const enter = useCallback(
    (from: TabBarTab, to: TabBarTab) => {
      const timingId = activeTiming()?.id;
      if (still) {
        scheduleOnUI(() => {
          "worklet";
          // Takes over an entry still waiting for its first frame, or one sliding.
          entries.set(entries.get() + 1);
          side.set(0);
          progress.set(1);
        });
        if (timingId !== undefined) timingTransitionEnd(timingId);
        return;
      }
      if (to === "search") sendSearchGlyph();
      else if (from === "search") recallSearchGlyph();
      const direction =
        reduceMotion || to === "search" ? 0 : Math.sign(bar.indexOf(to) - bar.indexOf(from));
      const duration = reduceMotion ? ENTRY.fadeMs : ENTRY.slideMs;
      // From the layout effect of the commit showing the tab, so the UI thread mounts that commit
      // no later than the first frame below: that frame attaches and draws the tab, and the one
      // after it comes once it's drawn.
      scheduleOnUI(() => {
        "worklet";
        const entry = entries.get() + 1;
        entries.set(entry);
        side.set(direction);
        progress.set(0);
        requestAnimationFrame(() => {
          requestAnimationFrame((at: number) => {
            if (entries.get() !== entry) return;
            progress.set(
              withTiming(1, { duration, easing: ENTRY.ease }, (finished) => {
                if (finished && timingId !== undefined) scheduleOnRN(timingTransitionEnd, timingId);
              }),
            );
            if (timingId !== undefined) scheduleOnRN(timingMotionStarted, timingId, at);
          });
        });
      });
    },
    [bar, reduceMotion, still, progress, side, entries],
  );

  const style = useAnimatedStyle(() => ({
    opacity: ENTRY.tabOpacity + (1 - ENTRY.tabOpacity) * progress.get(),
    transform: [{ translateX: side.get() * ENTRY.slide * (1 - progress.get()) }],
  }));
  return { style, enter };
}
