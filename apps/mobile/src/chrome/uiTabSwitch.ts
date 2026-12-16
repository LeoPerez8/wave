import { TAB_PATH, type TabBarTab } from "@wave/core";
import { AccessibilityInfo } from "react-native";
import { makeMutable } from "react-native-reanimated";

import { activeTiming, timingUiStarted } from "@/lib/timing";

/**
 * The tab bar's switch on the UI thread (`ui-switch`, #1601). Kept tabs stay attached and laid out
 * in the window, and the bar's worklet shows a tapped one in the next frame, before JS hears the
 * tap: each attached tab's view takes its opacity, z-order and touches from [seenTab], and the
 * bar's two faces of each tab follow it too. JS then navigates as before (`useTabSwitches`), and
 * its commit agrees with what the UI thread already shows; Core's switch step says when JS must
 * set [seenTab] itself (`stepTabSwitch`'s `seen`), so rapid taps settle on the last tab.
 *
 * A tab not attached (never visited, past `retain`, or past the attached limit) shows as JS's
 * commit shows it: the bar's highlight still moves at once. With a screen reader on, the control's UI
 * thread switches nothing and taps take JS's path, so TalkBack hears the tab it lands on.
 */

/** The tab the UI thread shows: where the taps are heading. Empty before the first tab shows. */
export const seenTab = makeMutable<string>("");
/** The tab JS's last commit shows. */
export const committedTab = makeMutable<string>("");
/** The kept tabs attached and laid out for the UI thread to switch (`switchedTabs`). */
export const attachedOnUi = makeMutable<readonly string[]>([]);
/** Only the comparison control disables switching for a screen reader. */
export const uiSwitching = makeMutable(false);
/** Taps the bar's worklet showed, counted on the UI thread. */
const uiTaps = makeMutable(0);

// Capture this plain object in each mapper. Reanimated subscribes to its shared values,
// but cannot discover inputs inside a nested worklet like shownOnUi.
export const tabSelection = { seenTab, committedTab, attachedOnUi, uiSwitching };

/** The tab [name]'s view shows: the seen one when it's attached, else the committed one. */
export const shownOnUi = (name: string, selection: typeof tabSelection): boolean => {
  "worklet";
  const seen = selection.seenTab.get();
  const tab =
    selection.uiSwitching.get() && selection.attachedOnUi.get().includes(seen)
      ? seen
      : selection.committedTab.get();
  return tab === name;
};

/**
 * Whether the tab [name] (kept, not attached) steps aside: the UI thread shows an attached tab
 * the commit hasn't caught up with.
 */
export const coveredOnUi = (name: string): boolean => {
  "worklet";
  const seen = seenTab.get();
  return uiSwitching.get() && seen !== name && attachedOnUi.get().includes(seen);
};

/** The bar's worklet heard a tap on [tab]: the UI thread shows it now. */
export const seeTabOnUi = (tab: string): boolean => {
  "worklet";
  seenTab.set(tab);
  uiTaps.set(uiTaps.get() + 1);
  return attachedOnUi.get().includes(tab);
};

/** Both touch and Android accessibility activation enter here on the UI thread. */
export const activateTab = (tab: TabBarTab) => {
  "worklet";
  const repeat = seenTab.get() === tab;
  const attached = seeTabOnUi(tab);
  return { tab, repeat, attached, id: uiTaps.get() };
};

export type TabActivation = ReturnType<typeof activateTab>;

/** Consume a burst once. A reversal is still needed if the router already started switching. */
export const acceptActivation = (event: TabActivation, switching = false): boolean => {
  if (event.id <= heardUiTaps) return false;
  heardUiTaps = event.id;
  return !uiTapsAhead() && (switching || event.repeat || committedTab.get() !== event.tab);
};

// Taps of the bar's worklet JS has heard.
let heardUiTaps = 0;

/** A route restored or opened outside the bar takes precedence over queued reports. */
export const resetActivations = (tab: TabBarTab | null): void => {
  heardUiTaps = uiTaps.get();
  if (tab !== null) seenTab.set(tab);
};

/** The UI thread shows a tap JS hasn't heard yet. Reads the UI thread's count synchronously. */
export const uiTapsAhead = (): boolean => uiTaps.get() > heardUiTaps;

/** JS heard a tap the bar's worklet showed. */
export const heardUiTap = (): void => {
  heardUiTaps++;
};

/** How long a tap's two reports (the worklet's and Pressable's) are taken as one. */
const PAIRED_MS = 1_000;
// A JS stall can deliver a whole burst from one source before the other catches up.
const unpaired: { tab: TabBarTab; from: "ui" | "press"; at: number }[] = [];

/**
 * Whether this report of a tap on [tab] is the first of its two: the bar's worklet hands each tap
 * to JS, and the tab's Pressable presses too (or alone, for a press no touch made). The first
 * switches; the second, from the other source, is the same tap.
 */
export const firstReportOfTap = (tab: TabBarTab, from: "ui" | "press"): boolean => {
  const now = performance.now();
  while (unpaired.length && now - unpaired[0]!.at >= PAIRED_MS) unpaired.shift();
  const match = unpaired.findIndex((item) => item.tab === tab && item.from !== from);
  if (match !== -1) {
    unpaired.splice(match, 1);
    return false;
  }
  if (unpaired.length === 16) unpaired.shift();
  unpaired.push({ tab, from, at: now });
  return true;
};

/**
 * The UI thread drew the switch to [tab] in the frame begun at [atMs] (a worklet's frame time):
 * the tab switch's timing counts its first frame from there (#1600), not from a commit.
 */
export const uiTabDrawn = (tab: TabBarTab, atMs: number): void => {
  const active = activeTiming();
  if (active?.kind === "tab" && active.to === TAB_PATH[tab]) timingUiStarted(active.id, atMs);
};

let screenReaderOn = false;
let following = false;

const apply = (reader: boolean) => {
  screenReaderOn = reader;
  uiSwitching.set(!screenReaderOn);
};

/** Turns the UI thread's switch on for `ui-switch`, the control waits for JS while a screen reader runs. */
export const followUiTabSwitch = (on: boolean, native = false): void => {
  if (!on || following) return;
  following = true;
  apply(false);
  if (native) return;
  AccessibilityInfo.addEventListener("screenReaderChanged", apply);
  AccessibilityInfo.isScreenReaderEnabled().then(apply, () => {});
};

/** Whether the UI thread switches tabs now, as JS last heard. */
export const uiSwitchingNow = (): boolean => following && !screenReaderOn;
