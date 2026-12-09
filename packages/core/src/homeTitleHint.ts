/**
 * Home's title hint (#1998): the waves before Home's title flow once on the
 * first three times the app opens on Home, to show the title opens Home's
 * menu, until that menu is opened. Existing and new users alike start at
 * zero, since the tap is new to everyone. Kept on the phone; it doesn't sync.
 */

/** How many opens on Home play the flow at most. */
const PLAYS = 3;

/** What the phone keeps about the hint. */
export interface HomeTitleHintState {
  /** How many opens on Home played the flow. */
  readonly shown: number;
  /** Whether Home's menu was ever opened, by a tap or a long press on the title: the hint ends. */
  readonly menuOpened: boolean;
}

export type HomeTitleHintEvent =
  | {
      readonly type: "homeShown";
      /**
       * How Home came to show: the app's cold start (`launch`) or its return
       * from the background (`resume`) on Home count as an open; switching
       * tabs (or leaving a pushed screen) back to Home (`tab`) doesn't.
       */
      readonly via: "launch" | "resume" | "tab";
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
