import {
  catalogueOf,
  startTabSwitch,
  stepTabSwitch,
  type TabBarTab,
  type TabSwitch,
} from "@wave/core";
import { useCallback, useMemo, useRef } from "react";

import { TAB_PATH } from "@wave/core";
import { activeTiming, beginTiming, timingResponse, timingTransitionEnd } from "@/lib/timing";
import { perfMark } from "@/perf/perf";

import type { TabEntry } from "./tabEntry";
import { committedTab, seenTab, uiTapsAhead } from "./uiTabSwitch";

/** expo-router's switch to a tab by name (`useTabTrigger().switchTab`). */
export type SwitchTab = (name: string, options: { resetOnFocus?: boolean }) => void;

/** The tapped tab's trigger (`useTabTrigger`). */
export interface TappedTrigger {
  readonly switchTab: SwitchTab;
  /**
   * The trigger's own press (`triggerProps.onPress`): emits `tabPress`, which
   * scrolls the tab's list to the top (`useScrollToTop`) and pops its stack
   * to its root.
   */
  readonly press: () => void;
}

/**
 * The tab bar's tap handler: the tapped tab, its trigger, and whether the UI thread already shows
 * it (the bar's worklet switched before JS heard the tap, #1601).
 */
export type TabTap = (to: TabBarTab, trigger: TappedTrigger, seen?: boolean) => void;

export interface TabSwitches {
  /** The stable tap handler for the tab bar. */
  readonly tap: TabTap;
  /**
   * Says which tab the current commit shows (null: a screen over the tabs). Call it from a
   * layout effect, as the route changes: the first call says the tab Wave opened on.
   */
  readonly shown: (tab: TabBarTab | null) => void;
}

/**
 * Tab bar taps, through Core's `stepTabSwitch`: a tap switches at once, taps
 * while that switch is on its way only say where to end up, and the tabs
 * settle on the last tab tapped. [entry] plays a tapped tab's arrival
 * (`useTabEntry`): the tab takes the slide's start as its switch goes out, and
 * slides once it shows. A re-tap of the tab on screen runs the trigger's own press
 * instead (back to its top and root). Returns two stable calls: the tab bar's
 * tap, and `shown`, which the component following the route calls with the
 * tab showing, so the layout holding the tabs needn't render on a switch
 * (#1486).
 *
 * Perf builds mark `tab.settled` (detail: the tab's label) when a tab shows
 * with no switch left on its way.
 *
 * With [ui] (`ui-switch`, #1601) the UI thread shows a tapped kept tab before JS hears the tap:
 * each step tells it what to show when Core says so (`seen`), each commit tells it which tab JS
 * shows, and a tab arrives without the entry motion, which the UI thread's switch already made.
 */
export function useTabSwitches(
  entry: Pick<TabEntry, "pose" | "enter" | "rest">,
  ui = false,
): TabSwitches {
  // Null until the first tab shows: Wave opening on it is no switch.
  const switches = useRef<TabSwitch<TabBarTab> | null>(null);
  // The navigator's switch, from the last tap: it reads the navigation state when it runs.
  const switchTab = useRef<SwitchTab | null>(null);

  const shown = useCallback(
    (tab: TabBarTab | null) => {
      const current = switches.current;
      if (ui && tab !== null) committedTab.set(tab);
      if (current === null) {
        switches.current = startTabSwitch<TabBarTab>(tab);
        if (ui && tab !== null) seenTab.set(tab);
        return;
      }
      if (tab === current.shown) return;
      const step = stepTabSwitch<TabBarTab>(current, {
        type: "shown",
        tab,
        at: performance.now(),
        seenAhead: ui && uiTapsAhead(),
      });
      switches.current = step.state;
      if (ui && step.seen !== null) seenTab.set(step.seen);
      if (!ui) {
        if (step.enter !== null) entry.enter(step.enter.to);
        else entry.rest();
        // After the entry of the tab showing: the next tab's start takes over.
        if (step.send !== null) entry.pose(tab, step.send);
      }
      if (step.send !== null) switchTab.current?.(step.send, {});
      if (tab !== null && step.state.sent === null) {
        // The log stays in English.
        perfMark("tab.settled", catalogueOf("en").tabs[tab]);
        const active = activeTiming();
        if (active?.kind === "tab") {
          timingResponse(active.id);
          if (step.enter === null || ui) timingTransitionEnd(active.id);
        }
      }
    },
    [entry, ui],
  );

  const tap = useCallback(
    (to: TabBarTab, trigger: TappedTrigger, seen = false) => {
      const current = (switches.current ??= startTabSwitch<TabBarTab>(null));
      if (to !== current.shown) beginTiming("tab", TAB_PATH[to]);
      switchTab.current = trigger.switchTab;
      const step = stepTabSwitch<TabBarTab>(current, {
        type: "tap",
        tab: to,
        at: performance.now(),
        seen,
      });
      switches.current = step.state;
      if (ui && step.seen !== null) seenTab.set(step.seen);
      // Before the switch goes out, so the UI thread hears it ahead of the switch's commit.
      if (step.send !== null && !ui) entry.pose(current.shown, step.send);
      if (step.send !== null) trigger.switchTab(step.send, {});
      // A switch that was lost left its tab at the slide's start.
      if (step.retapped && !ui) entry.rest();
      if (step.retapped) trigger.press();
    },
    [entry, ui],
  );

  return useMemo(() => ({ tap, shown }), [tap, shown]);
}
