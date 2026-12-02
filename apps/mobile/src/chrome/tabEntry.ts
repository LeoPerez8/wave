import { createSynchronizable, scheduleOnRN, scheduleOnUI } from "react-native-worklets";
import { activeTiming, timingMotionStarted, timingTransitionEnd } from "@/lib/timing";
import type { TabBarTab } from "@wave/core";
import { createContext, use, useCallback, useMemo, useRef } from "react";
import {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { usePhoneEffects } from "@/glass/phoneEffects";
import { ENTRY } from "@/motion/entry";
import { useTabBar } from "@/settings/tabBar";

/** The entry motion's state on the UI thread, which each tab's screen reads (`useTabEntryStyle`). */
export interface TabEntryMotion {
  /** The tab arriving, or "" for none: every other tab rests in place. */
  readonly entering: SharedValue<string>;
  /** The side it slides from: -1 the left, 1 the right, 0 none (reduce motion). */
  readonly side: SharedValue<number>;
  /** 0 at the slide's start, 1 at rest. */
  readonly progress: SharedValue<number>;
}

export interface TabEntry {
  readonly motion: TabEntryMotion;
  /** A switch to the tapped tab [to] goes out now, from [from]: [to] takes the slide's start. */
  readonly pose: (from: TabBarTab | null, to: TabBarTab) => void;
  /**
   * The tapped tab [to] shows: its slide starts once its first frame is drawn. A tab that wasn't
   * at the slide's start in time shows at once instead.
   */
  readonly enter: (to: TabBarTab) => void;
  /**
   * React is about to hand React Native a commit that changes the tab showing: call it from an
   * insertion effect of that commit. A start the UI thread holds by now is part of that commit.
   */
  readonly committing: () => void;
  /** A tab shows with no entry: nothing stays at a slide's start. */
  readonly rest: () => void;
}

/** The tabs layout's entry motion, for the tab screens under it. */
export const TabEntryMotionContext = createContext<TabEntryMotion | null>(null);

/**
 * How many commits changing the tab showing React has handed React Native (`committing`). Both
 * threads read it at once, with no message between them: the UI thread learns that a commit went
 * out while it was still putting a tab at the slide's start.
 */
const commits = createSynchronizable(0, { fixedType: true });

/**
 * A tapped tab's arrival: the new screen slides in from the tapped tab's side
 * while it fades up from `ENTRY.tabOpacity`. It is never transparent, so the
 * content (ready at once for a kept tab) shows from the first frame. With
 * reduce motion it only fades. `useTabSwitches` decides when a tab enters:
 * only after a tap, so launching, links and Back switch without motion.
 *
 * The motion starts once the tab's first frame is drawn (#1536): the frame that attaches, lays
 * out and draws the tab shows it still, where the slide starts, and the slide runs from the UI
 * frame after it. Started in the same commit, the slide shared its first frames with that work
 * and lost some of them. Its UI frames are counted apart from then (`timingMotionStarted`), and
 * the tab switch's timing still ends as it ends.
 *
 * Each tab's own screen takes the motion (`useTabEntryStyle`), and the tapped tab takes the
 * slide's start when its switch goes out (`pose`), while it is still hidden (#1653). Reanimated
 * holds its updates back from the moment React Native commits until that commit is mounted, so
 * a start set in the commit showing the tab landed after the tab was drawn at rest: the tab
 * showed in place, jumped back to the slide's start and slid in again. That frame is long where
 * a tab's return is heavy, so Home showed it on a weak phone with Full glass on. Set while the
 * tab is hidden, the start is part of the commit that shows it.
 *
 * The start counts once a UI frame has handed it to Reanimated with no commit out yet
 * (`commits`). A commit that went out before that drew the tab at rest, so the start is taken
 * back in that same frame, before it reaches the screen, and the tab shows at once: no slide,
 * never a jump back.
 *
 * A phone drawing the simple effects shows a tapped tab at once (#1551): no slide and no fade,
 * so its first drawn frame is the final one. Nothing is marked as its motion, and its timing
 * ends in the commit showing it, settling once the tab is drawn, as a switch with no entry
 * does. Full effects, measured or the owner's Full glass, slide as above; reduce motion only
 * changes what a sliding phone plays. A tab [slides] says no for shows at once too: one kept
 * in the window under the tab showing, which the start would bring into sight.
 */
export function useTabEntry(slides: (tab: TabBarTab) => boolean = () => true): TabEntry {
  const reduceMotion = useReducedMotion();
  const still = usePhoneEffects() === "simple";
  const bar = useTabBar();
  const entering = useSharedValue("");
  const progress = useSharedValue(1);
  const side = useSharedValue(0);
  // Whether the arriving tab's start reached Reanimated ahead of the commit showing the tab.
  const held = useSharedValue(false);
  // The latest tap's entry: a newer one takes over an entry still waiting for a frame.
  const entries = useSharedValue(0);
  // Whether a tab may be at a slide's start with no slide started for it.
  const posed = useRef(false);

  const pose = useCallback(
    (from: TabBarTab | null, to: TabBarTab) => {
      if (still || from === null || !slides(to)) return;
      const direction = reduceMotion ? 0 : Math.sign(bar.indexOf(to) - bar.indexOf(from));
      // The commits out as the switch goes: one more is the commit showing the tab.
      const before = commits.getDirty();
      posed.current = true;
      scheduleOnUI(() => {
        "worklet";
        // Takes over an entry still waiting for a frame, or one sliding.
        const entry = entries.get() + 1;
        entries.set(entry);
        held.set(false);
        if (commits.getBlocking() !== before) {
          // The tab's commit is out already: it is drawn at rest.
          entering.set("");
          progress.set(1);
          return;
        }
        // Asked for before the start is set: Reanimated then hands the start over in this
        // frame, after this check, and not at once.
        requestAnimationFrame(() => {
          if (entries.get() !== entry) return;
          if (commits.getBlocking() === before) {
            held.set(true);
            return;
          }
          // The commit went out without the start: taken back before it reaches the screen.
          entering.set("");
          progress.set(1);
        });
        entering.set(to);
        side.set(direction);
        progress.set(0);
      });
    },
    [bar, reduceMotion, still, slides, entering, progress, side, held, entries],
  );

  const rest = useCallback(() => {
    if (!posed.current) return;
    posed.current = false;
    scheduleOnUI(() => {
      "worklet";
      entries.set(entries.get() + 1);
      held.set(false);
      entering.set("");
      progress.set(1);
    });
  }, [entering, progress, held, entries]);

  const enter = useCallback(
    (to: TabBarTab) => {
      const timingId = activeTiming()?.id;
      posed.current = false;
      if (still || !slides(to)) {
        scheduleOnUI(() => {
          "worklet";
          // Takes over an entry still waiting for a frame, or one sliding.
          entries.set(entries.get() + 1);
          held.set(false);
          entering.set("");
          progress.set(1);
        });
        if (timingId !== undefined) timingTransitionEnd(timingId);
        return;
      }
      const duration = reduceMotion ? ENTRY.fadeMs : ENTRY.slideMs;
      // From the layout effect of the commit showing the tab: the UI thread mounts that commit
      // no later than the first frame below: that frame attaches and draws the tab, and the one
      // after it comes once it's drawn.
      scheduleOnUI(() => {
        "worklet";
        const entry = entries.get() + 1;
        entries.set(entry);
        if (entering.get() !== to || !held.get()) {
          // Not at the slide's start in the commit showing it: it is drawn at rest, and stays.
          held.set(false);
          entering.set("");
          progress.set(1);
          if (timingId !== undefined) scheduleOnRN(timingTransitionEnd, timingId);
          return;
        }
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
    [reduceMotion, still, slides, entering, progress, held, entries],
  );

  const committing = useCallback(() => {
    commits.setBlocking(commits.getDirty() + 1);
  }, []);

  const motion = useMemo(() => ({ entering, side, progress }), [entering, side, progress]);
  return useMemo(
    () => ({ motion, pose, enter, rest, committing }),
    [motion, pose, enter, rest, committing],
  );
}

/**
 * The style of the tab [name]'s screen: at rest unless it is the tab arriving, which follows
 * the entry motion. Outside the tabs layout (no motion) it rests.
 */
export function useTabEntryStyle(name: string) {
  const motion = use(TabEntryMotionContext);
  return useAnimatedStyle(() => {
    const arriving = motion !== null && motion.entering.get() === name;
    const away = arriving ? 1 - motion.progress.get() : 0;
    const side = arriving ? motion.side.get() : 0;
    return {
      opacity: 1 - (1 - ENTRY.tabOpacity) * away,
      transform: [{ translateX: side * ENTRY.slide * away }],
    };
  });
}
