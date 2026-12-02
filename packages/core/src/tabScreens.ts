/**
 * Which tab screens stay mounted while hidden, and how a hidden one is kept.
 * A kept tab comes back with its nested route and scroll position as it left
 * them and without being built again; keeping costs memory, so only so many
 * of the latest tabs are kept.
 */
import type { EffectsVerdict, PhoneEffects } from "./phoneEffects.ts";
import { MAX_TABS, type TabBarTab } from "./tabBar.ts";

/**
 * How hidden tab screens are kept. Which is best is measured (docs/performance/304-warmed-tabs.md,
 * 1535-tabs-mode.md, 1557-weak-hidden-tabs.md), so a bundle can pick any of them
 * (`EXPO_PUBLIC_WAVE_TABS`, read by `parseTabScreens`). Without one, the phone's measured verdict
 * picks (`tabScreensEffects`, `defaultTabScreens`).
 */
export interface TabScreens {
  /** Take a hidden tab's views out of the window (react-native-screens detaches it). */
  readonly detach: boolean;
  /**
   * A hidden tab keeps its layout instead of `display: none`, so showing it
   * again lays nothing out. Detached, it leaves the window as before; attached
   * (`overlay`, #1566), it stays in the window under the shown tab at opacity 0,
   * so showing it again neither attaches nor redraws its views.
   */
  readonly keepLayout: boolean;
  /**
   * Home alone stays attached and laid out while another tab shows (#1572), unseen at opacity 0,
   * out of touches and screen readers, so a return to it neither re-attaches nor redraws its
   * tree (on the Xiaomi, 155 to 179 ms and 215 to 265 ms of one UI frame). The other tabs keep
   * [detach], [keepLayout] and [freeze]. Under `overlay` every tab is kept that way already.
   */
  readonly overlayHome: boolean;
  /**
   * The tab bar switches kept tabs on the UI thread (`ui-switch`, #1601), built on `overlay`: the
   * tabs [attachedTabs] names stay laid out in the window, and a tap shows one in the next frame
   * from the bar's worklet, before JS navigates. The other kept tabs are out of sight
   * (`display: none`) and take JS's switch. Only attached and laid out.
   */
  readonly uiSwitch: boolean;
  /**
   * Freeze a hidden tab's React tree: no renders until it shows again, when
   * the updates it missed render once (#1358). Off by default since #1535: showing a frozen
   * tab again cost each switch about 38 ms of its first frame on the emulator, and a hidden
   * tab renders little anyway (its stores pause, and #1534 keeps the navigator's renders out of
   * it). Only with `detach`: react-native-screens freezes only the screens it manages.
   */
  readonly freeze: boolean;
  /** Freeze a screen under a push until it shows again (#1423), whatever `freeze` says. */
  readonly freezeStacks: boolean;
  /**
   * A hidden screen keeps following external stores (playing ids, stars, scan
   * status) and re-renders with them, as before #722. By default it pauses
   * and catches up once when it shows again.
   */
  readonly followHidden: boolean;
  /** The most tabs kept mounted, the shown one included. */
  readonly retain: number;
}

/**
 * expo-router's defaults, every tab on the bar kept (#304); hidden screens pause (#722), hidden
 * tabs aren't frozen (#1535, after #1358 froze them) and screens under a push are (#1423).
 */
const DEFAULT_TAB_SCREENS: TabScreens = {
  detach: true,
  keepLayout: false,
  overlayHome: false,
  uiSwitch: false,
  freeze: false,
  freezeStacks: true,
  followHidden: false,
  retain: MAX_TABS,
};

/**
 * A phone drawing the simple effects (judged weak by its own frame times, #1357) freezes its
 * hidden tabs again, as before #1535 (#1557). On the Xiaomi, the owner's logs put a return to
 * Home's longest UI gap at 150 to 180 ms frozen and 416 to 516 ms with `thaw`, and #1550's traces
 * found that gap to be Home re-attached and its whole tree redrawn in the one frame that shows
 * it. `keep-layout` is still detached, so it keeps that attach and redraw, and `attach` lays out
 * and redraws the hidden tab on every show; neither has a Xiaomi number that beats the freeze
 * (docs/performance/1557-weak-hidden-tabs.md).
 */
const WEAK_PHONE_TAB_SCREENS: TabScreens = { ...DEFAULT_TAB_SCREENS, freeze: true };

/**
 * The effects whose default keeps a phone's hidden tabs: its measured frame-time [verdict]
 * (#1357), never the owner's Full glass (#1538), which brings the glass back but not the cost
 * of an unfrozen tab's return. The tab slide follows it too (#1653): a phone measured weak shows
 * a tapped tab at once, Full glass on or not. A phone not measured yet keeps the full effects'
 * default, as it draws them.
 */
export const tabScreensEffects = (verdict: EffectsVerdict | null): PhoneEffects =>
  verdict?.effects ?? "full";

/** How a phone drawing [effects] keeps its hidden tabs when no bundle picks another way. */
export const defaultTabScreens = (effects: PhoneEffects): TabScreens =>
  effects === "simple" ? WEAK_PHONE_TAB_SCREENS : DEFAULT_TAB_SCREENS;

/**
 * The choices [value] names, separated by commas or spaces: `detach` or
 * `attach`, `keep-layout` or `display-none`, `freeze` or `thaw`, `freeze-stacks` or
 * `thaw-stacks`, `follow` or `pause`, `home-overlay` or `home-detach`, `ui-switch` or `js-switch`,
 * `retain=<n>`, and `overlay` for `attach,keep-layout`; `ui-switch` also sets `overlay`.
 * Anything not named, unknown or out of range stays at the default of a phone drawing [effects].
 */
export const parseTabScreens = (
  value: string | undefined,
  effects: PhoneEffects = "full",
): TabScreens => {
  let screens = defaultTabScreens(effects);
  for (const token of (value ?? "").split(/[\s,]+/)) {
    const retain = /^retain=(\d+)$/.exec(token)?.[1];
    if (token === "detach" || token === "attach")
      screens = { ...screens, detach: token === "detach" };
    else if (token === "keep-layout" || token === "display-none") {
      screens = { ...screens, keepLayout: token === "keep-layout" };
    } else if (token === "overlay") screens = { ...screens, detach: false, keepLayout: true };
    else if (token === "ui-switch")
      screens = { ...screens, detach: false, keepLayout: true, uiSwitch: true };
    else if (token === "js-switch") screens = { ...screens, uiSwitch: false };
    else if (token === "freeze" || token === "thaw")
      screens = { ...screens, freeze: token === "freeze" };
    else if (token === "freeze-stacks" || token === "thaw-stacks")
      screens = { ...screens, freezeStacks: token === "freeze-stacks" };
    else if (token === "home-overlay" || token === "home-detach")
      screens = { ...screens, overlayHome: token === "home-overlay" };
    else if (token === "follow" || token === "pause")
      screens = { ...screens, followHidden: token === "follow" };
    else if (retain !== undefined && Number(retain) >= 1)
      screens = { ...screens, retain: Number(retain) };
  }
  // The UI thread switches only tabs attached and laid out.
  if (screens.detach || !screens.keepLayout) screens = { ...screens, uiSwitch: false };
  // Attached, every tab stays in the window: Home needs no way of its own.
  return screens.detach ? screens : { ...screens, freeze: false, overlayHome: false };
};

/**
 * The most tabs the UI thread keeps attached and laid out under `ui-switch` (#1601): Home and the
 * two latest others. Each keeps its display lists while hidden, and the Xiaomi already sits at
 * 1.1 GB PSS (#1557), so `perf/memoryGuards.test.ts` holds this.
 */
export const ATTACHED_TABS_LIMIT = 3;

/**
 * Which of the [kept] tabs (latest first, `keepTabs`) stay attached and laid out for the UI thread
 * to switch (#1601): Home, when kept, and the two latest others, in [kept]'s order. The shown tab
 * is the latest, so it is always among them.
 */
export const attachedTabs = <T extends string>(kept: readonly T[]): readonly T[] => {
  let others = 0;
  return kept.filter((tab) => tab === "index" || ++others <= ATTACHED_TABS_LIMIT - 1);
};

/** The kept tabs the UI thread switches under [screens]: none unless `ui-switch`. */
export const switchedTabs = <T extends string>(
  screens: TabScreens,
  kept: readonly T[],
): readonly T[] => (screens.uiSwitch ? attachedTabs(kept) : []);

/**
 * Whether [tab] stays in the window, laid out and unseen, while another tab shows: every tab
 * under `overlay`, Home alone under `home-overlay` (#1572), none otherwise.
 */
export const overlaidTab = (screens: TabScreens, tab: TabBarTab): boolean =>
  (screens.keepLayout && !screens.detach) || (screens.overlayHome && tab === "index");

/**
 * How Settings › Developer can keep hidden tabs from the next start, over the phone's default
 * (#1566), so the ways `docs/performance/1535-tabs-mode.md` compares can be measured on an
 * installed release, which can't be swapped for another build without losing its data.
 */
export const TAB_SCREENS_CHOICES = [
  "default",
  "freeze",
  "thaw",
  "keep-layout",
  "attach",
  "overlay",
  "home-overlay",
  "ui-switch",
] as const;
export type TabScreensChoice = (typeof TAB_SCREENS_CHOICES)[number];

/** The choices each developer setting names, read by `parseTabScreens`. */
const CHOICE_TOKENS: Record<TabScreensChoice, string> = {
  default: "",
  freeze: "detach,display-none,freeze",
  thaw: "detach,display-none,thaw",
  "keep-layout": "detach,keep-layout,thaw",
  attach: "attach,display-none",
  overlay: "attach,keep-layout",
  // Home alone; the other tabs as the phone keeps them (#1572).
  "home-overlay": "home-overlay",
  // Every tab overlaid, Home and the two latest attached, switched from the bar's worklet (#1601).
  "ui-switch": "ui-switch",
};

const isChoice = (value: string | null): value is TabScreensChoice =>
  TAB_SCREENS_CHOICES.some((choice) => choice === value);

/** The developer setting kept as [stored]; anything else is the default. */
export const readTabScreensChoice = (stored: string | null): TabScreensChoice =>
  isChoice(stored) ? stored : "default";

/** What to keep for [choice]: its name, or null (nothing kept) for the default. */
export const writeTabScreensChoice = (choice: TabScreensChoice): string | null =>
  choice === "default" ? null : choice;

const names = (value: string | undefined): boolean => (value ?? "").trim() !== "";

/**
 * How this session keeps hidden tabs: a bundle's [bundle] (`EXPO_PUBLIC_WAVE_TABS`) when it names
 * something, else the developer [choice], else the default of a phone drawing [effects].
 */
export const tabScreensOf = (
  bundle: string | undefined,
  choice: TabScreensChoice,
  effects: PhoneEffects,
): TabScreens => parseTabScreens(names(bundle) ? bundle : CHOICE_TOKENS[choice], effects);

/** [screens] as `parseTabScreens` reads it, every choice named: for the perf build's metadata. */
export const describeTabScreens = (screens: TabScreens): string =>
  [
    screens.detach ? "detach" : "attach",
    screens.keepLayout ? "keep-layout" : "display-none",
    ...(screens.detach ? [screens.freeze ? "freeze" : "thaw"] : []),
    ...(screens.overlayHome ? ["home-overlay"] : []),
    ...(screens.uiSwitch ? ["ui-switch"] : []),
    ...(screens.freezeStacks ? [] : ["thaw-stacks"]),
    ...(screens.followHidden ? ["follow"] : []),
    `retain=${screens.retain}`,
  ].join(",");

/**
 * The app log's startup line for [screens], kept on a phone with the measured [verdict] (null
 * before one) from a bundle built with [picked] (`EXPO_PUBLIC_WAVE_TABS`; empty or undefined when
 * it names nothing) and the developer [choice].
 */
export const tabScreensLine = (
  screens: TabScreens,
  verdict: EffectsVerdict | null,
  picked: string | undefined,
  choice: TabScreensChoice = "default",
): string => {
  // not UI text: the app log's line
  const why =
    verdict === null
      ? "the full effects' default: no verdict measured yet"
      : `the default for the measured verdict: ${verdict.effects}`;
  // not UI text: the app log's line
  const source = names(picked)
    ? `this bundle's EXPO_PUBLIC_WAVE_TABS over ${why}`
    : choice === "default"
      ? why
      : `Settings › Developer's "${choice}" over ${why}`;
  // not UI text: the app log's line
  return `Hidden tabs: ${describeTabScreens(screens)} (${source})`;
};

/**
 * The tabs to keep mounted after [shown] showed: the latest first, at most
 * [limit] of them, none that left the [bar] (the shown one aside). Returns
 * [kept] itself when that changes nothing.
 */
export const keepTabs = <T extends string>(
  kept: readonly T[],
  shown: T | null,
  bar: readonly T[],
  limit: number,
): readonly T[] => {
  const hidden = kept.filter((tab) => tab !== shown && bar.includes(tab));
  const next = [...(shown === null ? [] : [shown]), ...hidden].slice(0, Math.max(1, limit));
  return next.length === kept.length && next.every((tab, i) => tab === kept[i]) ? kept : next;
};

/**
 * The tabs to keep mounted once [tab] is built ahead of its first visit (#1438): after the
 * [kept] ones, so it is the next to go, while it is on the [bar] and fits under [limit].
 * Returns [kept] itself when that changes nothing.
 */
export const warmTab = <T extends string>(
  kept: readonly T[],
  tab: T,
  bar: readonly T[],
  limit: number,
): readonly T[] =>
  kept.includes(tab) || !bar.includes(tab) || kept.length >= limit ? kept : [...kept, tab];

/**
 * [next] for the tab navigator, or [shown] itself when it holds the same tabs: which tabs are
 * kept matters to it, not their order, so a switch between kept tabs draws nothing new (#1438).
 */
export const sameKeptTabs = <T extends string>(
  shown: readonly T[],
  next: readonly T[],
): readonly T[] =>
  next.length === shown.length && next.every((tab) => shown.includes(tab)) ? shown : next;
