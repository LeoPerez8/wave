/**
 * Home's title hint (#1998): the waves before Home's title flow once on the
 * first three times the app opens on Home, to show the title opens Home's
 * menu, until that menu is opened. Existing and new users alike start at
 * zero, since the tap is new to everyone. Kept on the phone; it doesn't sync.
 */

import { HOME_TITLE_FLOW } from "./launchLogo.ts";
import type { TabBarTab } from "./tabBar.ts";

/** How many opens on Home play the flow at most. */
const PLAYS = 3;

/** What the phone keeps about the hint. */
export interface HomeTitleHintState {
  /** How many opens on Home played the flow. */
  readonly shown: number;
  /** Whether Home's menu was ever opened, by a tap or a long press on the title: the hint ends. */
  readonly menuOpened: boolean;
}

/**
 * How Home came to show: the app's cold start (`launch`) or its return from
 * the background (`resume`) on Home count as an open; switching tabs (or
 * leaving a pushed screen) back to Home (`tab`) doesn't.
 */
export type HomeShownVia = "launch" | "resume" | "tab";

export type HomeTitleHintEvent =
  | {
      readonly type: "homeShown";
      /** How Home came to show (`homeSight` tells). */
      readonly via: HomeShownVia;
      /** The system's "Remove animations" (reduced motion) is on. */
      readonly animationsRemoved: boolean;
    }
  | { readonly type: "menuOpened" };

export interface HomeTitleHintAnswer {
  /** Whether the waves flow now. */
  readonly play: boolean;
  readonly state: HomeTitleHintState;
}

const FRESH: HomeTitleHintState = { shown: 0, menuOpened: false };

/**
 * Whether [event] plays the flow, and the state after it. An open on Home
 * plays it while fewer than three opens did and the menu was never opened;
 * an open with animations removed plays nothing and uses none of the three.
 */
export const homeTitleHint = (
  state: HomeTitleHintState,
  event: HomeTitleHintEvent,
): HomeTitleHintAnswer => {
  if (event.type === "menuOpened")
    return { play: false, state: state.menuOpened ? state : { ...state, menuOpened: true } };
  const play =
    event.via !== "tab" && !event.animationsRemoved && !state.menuOpened && state.shown < PLAYS;
  return { play, state: play ? { ...state, shown: state.shown + 1 } : state };
};

/** What the phone stores once Home's menu was opened. */
const MENU_OPENED = "menu";

/** The hint's state from what the phone stores (null when nothing is: a fresh start). */
export const readHomeTitleHint = (stored: string | null): HomeTitleHintState => {
  if (stored === MENU_OPENED) return { shown: 0, menuOpened: true };
  if (stored === null || !/^\d+$/.test(stored)) return FRESH;
  return { shown: Number(stored), menuOpened: false };
};

/** What to store for [state]: nothing (null) until the flow played or the menu opened. */
export const storedHomeTitleHint = (state: HomeTitleHintState): string | null => {
  if (state.menuOpened) return MENU_OPENED;
  return state.shown === 0 ? null : String(state.shown);
};

/** What the app follows to tell how Home came to show: the tab shown and Wave's time away. */
export interface HomeSightState {
  /** The tab shown (null: a screen pushed over the tabs); undefined until the first one shows. */
  readonly tab: TabBarTab | null | undefined;
  /** When Wave went to the background, while it's there (ms since the epoch); null: in front. */
  readonly awaySince: number | null;
}

/** Wave's start: no tab shown yet, in the foreground. */
export const HOME_SIGHT_START: HomeSightState = { tab: undefined, awaySince: null };

export type HomeSightEvent =
  /** The tabs layout shows [tab] (null: a screen pushed over the tabs). */
  | { readonly type: "tab"; readonly tab: TabBarTab | null }
  /** Wave went to the background [at] (Android's activity pause: any dialog over it too). */
  | { readonly type: "background"; readonly at: number }
  /** Wave came back to the foreground [at]. */
  | { readonly type: "active"; readonly at: number };

export interface HomeSightAnswer {
  readonly state: HomeSightState;
  /** How Home came to show with [event]; null when it didn't. */
  readonly shown: HomeShownVia | null;
}

/**
 * How Home came to show with [event], if it did: the first tab shown is
 * Wave's launch, so Home first is an open and Home again a tab switch; coming
 * back to Home from the background is an open only after
 * `HOME_TITLE_FLOW.resumeAfterMs` away, so a dialog, a picker or the share
 * sheet over Wave doesn't make one.
 */
export const homeSight = (state: HomeSightState, event: HomeSightEvent): HomeSightAnswer => {
  switch (event.type) {
    case "tab": {
      if (event.tab === state.tab) return { state, shown: null };
      const shown = event.tab !== "index" ? null : state.tab === undefined ? "launch" : "tab";
      return { state: { ...state, tab: event.tab }, shown };
    }
    case "background":
      return state.awaySince === null
        ? { state: { ...state, awaySince: event.at }, shown: null }
        : { state, shown: null };
    case "active": {
      if (state.awaySince === null) return { state, shown: null };
      const long = event.at - state.awaySince >= HOME_TITLE_FLOW.resumeAfterMs;
      return {
        state: { ...state, awaySince: null },
        shown: long && state.tab === "index" ? "resume" : null,
      };
    }
  }
};

/** Whether Home is in sight: the tab shown, with Wave in the foreground. */
export const homeInSight = (state: HomeSightState): boolean =>
  state.tab === "index" && state.awaySince === null;
