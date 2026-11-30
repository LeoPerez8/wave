/**
 * Now Playing stays mounted under the app and only moves: a tap on the mini
 * player starts its spring on that same frame. This decides, for each thing
 * that happens to the sheet, where it heads next and whether it has just gone
 * out of sight (so the app can hide it from touch and screen readers, put it
 * back on the player view and run whatever waited for the close).
 */

import type { SheetState } from "./sheet.ts";

/**
 * - `hidden`: out of sight below the screen.
 * - `opening`: springing open.
 * - `open`: resting open.
 * - `drag`: following a swipe up from the mini player.
 * - `closing`: springing away.
 */
export type SheetPhase = "hidden" | "opening" | "open" | "drag" | "closing";

/** A spring that moves the sheet (see `SheetStep.spring`). */
export type SheetSpring = "rise" | "open" | "closed";

export type SheetEvent =
  /** The mini player was tapped. */
  | { readonly type: "tap"; readonly running?: SheetSpring }
  /** A swipe up on the mini player started moving the sheet. */
  | { readonly type: "dragBegin" }
  /** A finger let go of the sheet (from the mini player or a drag down); it settles here. */
  | { readonly type: "release"; readonly to: SheetState; readonly running?: SheetSpring }
  /** A link opens its destination immediately, while the sheet closes. */
  | { readonly type: "linkClose" }
  /** The chevron, Back, or a card asked the sheet to go away. */
  | { readonly type: "close"; readonly running?: SheetSpring }
  /** The opening spring reached the top. */
  | { readonly type: "opened" }
  /** The closing spring reached the bottom. */
  | { readonly type: "closed" }
  /**
   * A long-press menu owned the touch the UI thread started moving the sheet for (a swipe up on
   * the mini player it heard before JS knew of the menu): the sheet falls back out of sight.
   */
  | { readonly type: "refused" };

export interface SheetStep {
  readonly phase: SheetPhase;
  /**
   * Where to spring the sheet: `rise` jumps it just below the screen first,
   * `open` and `closed` carry on from wherever it is. `null` leaves it be.
   */
  readonly spring: SheetSpring | null;
  /**
   * The UI thread already started `spring` (a tap or a drag's release it heard before JS did,
   * #1604): the app follows it and starts nothing. The sheet is moving, so its phase is where
   * that spring heads, whatever the phase JS had.
   */
  readonly running?: true;
  /** The sheet has just gone out of sight. */
  readonly hidden: boolean;
  /** Only this event owns navigation; spring completion never replays it. */
  readonly navigateNow?: true;
}

/**
 * Where [event] takes a sheet in [phase]. The UI thread runs it too (a tap or a release it starts
 * the spring for), on its own copy of the phase, so it is a worklet and calls nothing else.
 */
export const stepNowPlayingSheet = (phase: SheetPhase, event: SheetEvent): SheetStep => {
  "worklet";
  const stay = { phase, spring: null, hidden: false } as const;
  if ("running" in event && event.running !== undefined)
    return {
      phase: event.running === "closed" ? "closing" : "opening",
      spring: event.running,
      hidden: false,
      running: true,
    };
  switch (event.type) {
    case "tap":
      if (phase === "hidden") return { phase: "opening", spring: "rise", hidden: false };
      if (phase === "closing") return { phase: "opening", spring: "open", hidden: false };
      return stay;
    case "dragBegin":
      // The sheet covers the mini player while it is open.
      return phase === "open" || phase === "opening"
        ? stay
        : { phase: "drag", spring: null, hidden: false };
    case "release":
      if (phase === "hidden") return stay;
      return event.to === "open"
        ? { phase: "opening", spring: "open", hidden: false }
        : { phase: "closing", spring: "closed", hidden: false };
    case "linkClose":
      return {
        phase: phase === "hidden" ? "hidden" : "closing",
        spring: phase === "hidden" ? null : "closed",
        hidden: false,
        navigateNow: true,
      };
    case "close":
      if (phase === "hidden") return stay;
      return { phase: "closing", spring: "closed", hidden: false };
    case "opened":
      return phase === "opening" ? { phase: "open", spring: null, hidden: false } : stay;
    case "closed":
      if (phase !== "closing") return stay;
      return { phase: "hidden", spring: null, hidden: true };
    case "refused":
      // An open sheet covers the mini player: the refused swipe never moved it.
      return phase === "open" || phase === "opening"
        ? stay
        : { phase: "closing", spring: "closed", hidden: false };
  }
};
