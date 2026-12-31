/**
 * Tab switches during rapid taps. A tap switches at once; while that switch
 * hasn't shown yet, further taps only change where the owner wants to end up,
 * and the next switch goes out when the first one shows. So at most one switch
 * is ever in flight, a burst of taps never queues a switch per tap (each one
 * mounting a tab only to hide it), and the tabs settle on the last one tapped.
 * There is no debounce: the first tap is never held back. A tap on the tab
 * on screen, with no switch on its way, is a re-tap: the tab goes back to its
 * top and root, as tab bars do.
 *
 * A tab bar whose worklet shows a kept tab on the UI thread (#1601) shows it before JS hears the
 * tap. Each step then says what the UI thread should show (`seen`): where the taps are heading,
 * or nothing when it already shows a tap JS heard after it, so a commit on its way never pulls it
 * back to a tab the owner tapped past.
 */

export interface TabSwitch<T extends string> {
  /** The tab on screen, as the last commit showed it; null under a screen pushed over the tabs. */
  readonly shown: T | null;
  /** The tab a switch was sent to that hasn't shown yet. */
  readonly sent: T | null;
  /** When that switch was sent. */
  readonly sentAt: number;
  /** Where the last tap asked to end up, when that's not where `sent` is going. */
  readonly wanted: T | null;
}

export type TabSwitchEvent<T extends string> =
  /**
   * The owner tapped [tab] on the bar, at [at] (ms, any monotonic clock). [seen]: the UI thread
   * showed it already, before JS heard the tap (#1601).
   */
  | { readonly type: "tap"; readonly tab: T; readonly at: number; readonly seen?: boolean }
  /**
   * A commit put [tab] on screen (null: a screen pushed over the tabs). [seenAhead]: the UI
   * thread shows a tap JS hasn't heard yet.
   */
  | {
      readonly type: "shown";
      readonly tab: T | null;
      readonly at: number;
      readonly seenAhead?: boolean;
    };

export interface TabSwitchStep<T extends string> {
  readonly state: TabSwitch<T>;
  /** The tab to switch to now, or null to send nothing. */
  readonly send: T | null;
  /**
   * A tapped tab arriving, and the one it replaced: for
   * Search's glyph, which flies as its tab opens or closes. Null for anything else (a launch, Back, a link, a tap).
   */
  readonly enter: { readonly from: T; readonly to: T } | null;
  /**
   * The tab on screen tapped again, with no switch on its way: the tab's own
   * re-tap runs (its list back to the top, its stack back to its root).
   */
  readonly retapped: boolean;
  /**
   * The tab the bar's highlight and a UI-thread switch should show now (#1601): the last tab
   * tapped, else the one on its way, else the one on screen. Null leaves the UI thread as it is:
   * it already shows a tap JS heard after it, or a screen is pushed over the tabs.
   */
  readonly seen: T | null;
}

/**
 * How long a switch may stay on its way before a tap stops waiting for it and
 * sends its own: a switch that never showed (dropped, or overtaken by Back)
 * mustn't leave the bar dead. Not a debounce: no tap waits for it.
 */
const TAB_SWITCH_LOST_MS = 1_000;

/** Tab switches with [shown] on screen and nothing in flight. */
export const startTabSwitch = <T extends string>(shown: T | null): TabSwitch<T> => ({
  shown,
  sent: null,
  sentAt: 0,
  wanted: null,
});

const sending = <T extends string>(state: TabSwitch<T>, tab: T, at: number): TabSwitchStep<T> => ({
  state: { ...state, sent: tab, sentAt: at, wanted: null },
  send: tab,
  enter: null,
  retapped: false,
  seen: null,
});

const quiet = <T extends string>(state: TabSwitch<T>): TabSwitchStep<T> => ({
  state,
  send: null,
  enter: null,
  retapped: false,
  seen: null,
});

const tapped = <T extends string>(state: TabSwitch<T>, tab: T, at: number): TabSwitchStep<T> => {
  if (state.sent !== null && at - state.sentAt < TAB_SWITCH_LOST_MS) {
    return quiet({ ...state, wanted: tab === state.sent ? null : tab });
  }
  if (tab === state.shown) return { ...quiet(startTabSwitch(tab)), retapped: true };
  return sending(state, tab, at);
};

const shownNow = <T extends string>(
  state: TabSwitch<T>,
  tab: T | null,
  at: number,
): TabSwitchStep<T> => {
  const next = { ...state, shown: tab };
  const { shown: from, sent, wanted } = state;
  const enter = from !== null && tab !== null && tab === sent ? { from, to: tab } : null;
  if (sent === null) return quiet(next);
  // Whatever showed, the switch on its way is done: it showed, or something else overtook it.
  if (wanted !== null && wanted !== tab) return { ...sending(next, wanted, at), enter };
  return {
    state: { ...next, sent: null, wanted: null },
    send: null,
    enter,
    retapped: false,
    seen: null,
  };
};

/** Where the taps are heading: the last tab tapped, the one on its way, or the one on screen. */
const headingOf = <T extends string>(state: TabSwitch<T>): T | null =>
  state.wanted ?? state.sent ?? state.shown;

/** What [event] does to [state], the switch to send for it, if any, and what the UI shows. */
export const stepTabSwitch = <T extends string>(
  state: TabSwitch<T>,
  event: TabSwitchEvent<T>,
): TabSwitchStep<T> => {
  const step =
    event.type === "tap"
      ? tapped(state, event.tab, event.at)
      : shownNow(state, event.tab, event.at);
  const ahead = event.type === "tap" ? event.seen === true : event.seenAhead === true;
  return ahead ? step : { ...step, seen: headingOf(step.state) };
};
