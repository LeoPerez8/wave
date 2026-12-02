/** How long a finger stays still before its row prepares the menu its long press opens (#1611). */
export const LONG_PRESS_PREPARE_MS = 40;

/**
 * How long a row that JS heard [heardLateMs] after the finger went down still waits before it
 * prepares its menu: the rest of [LONG_PRESS_PREPARE_MS], but never less than half of it. A tap
 * heard late has its lift queued right behind its touch; preparing at once would build the menu
 * (its reads, its hidden card) on every such tap before the lift drops it (#1645).
 */
export const longPressPrepareWaitMs = (heardLateMs: number): number =>
  Number.isFinite(heardLateMs)
    ? Math.max(LONG_PRESS_PREPARE_MS - heardLateMs, LONG_PRESS_PREPARE_MS / 2)
    : LONG_PRESS_PREPARE_MS;

/**
 * How far a finger may move, in dp, and still long-press: React Native's Pressability lets its
 * long press go past 10 dp, so a prepared menu is dropped there too.
 */
export const LONG_PRESS_SLOP_DP = 10;

/**
 * A long-press menu waits for a native anchor measurement. This gate owns
 * that request until it opens, the press leaves, or its touch ends/cancels.
 * It never claims a responder or decides when scrolling may start.
 *
 * A row may also prepare its menu during the hold (#1611): once the finger has
 * rested [LONG_PRESS_PREPARE_MS], `prepare` admits running the menu's handler
 * early, its card kept hidden (`hidden`) until the delay (`request`) shows it.
 * Anything that would have stopped the long press drops the prepared card.
 */
export const createLongPressIntent = () => {
  let sequence = 0;
  let phase: "idle" | "touching" | "preparing" | "pending" | "open" = "idle";
  // This touch's handler ran ahead, during the hold.
  let preparedTouch = false;
  // This touch reached its delay: a later lift is no tap, unless it was made before the delay.
  let longPressed = false;
  // When this touch's delay elapses, on the touch's clock.
  let delayAt = Infinity;

  const cancel = (request?: number): boolean => {
    if (request !== undefined && request !== sequence) return false;
    const active = phase !== "idle";
    phase = "idle";
    return active;
  };

  return {
    /**
     * A new physical touch invalidates every older measurement and prepared card. [at] is the
     * finger down and [delayMs] the hold, on the clock `tap` is given.
     */
    begin: (at: number, delayMs: number): void => {
      sequence += 1;
      phase = "touching";
      preparedTouch = false;
      longPressed = false;
      delayAt = at + delayMs;
    },
    /** The finger rested: the menu's handler may run now, its card hidden. At most once a touch. */
    prepare: (): number | null => {
      if (phase !== "touching" || preparedTouch) return null;
      phase = "preparing";
      preparedTouch = true;
      return sequence;
    },
    /** A card this request opens now stays hidden: the delay hasn't elapsed. */
    hidden: (request: number): boolean => phase === "preparing" && request === sequence,
    /** The finger is [distance] dp from where it went down: past the slop, no long press comes. */
    moved: (distance: number): boolean =>
      (phase === "touching" || phase === "preparing") && distance > LONG_PRESS_SLOP_DP
        ? cancel()
        : false,
    /**
     * Called when the long-press delay elapses. A prepared touch opens at once (its handler
     * already ran, measured); any other waits for its measurement (`open`).
     */
    request: (): number | null => {
      if (phase !== "touching" && phase !== "preparing") return null;
      longPressed = true;
      phase = phase === "preparing" ? "open" : "pending";
      return sequence;
    },
    /** Whether [request]'s handler already ran during the hold. */
    prepared: (request: number): boolean => preparedTouch && request === sequence,
    /** Atomically admits this measurement's handler, at most once. */
    open: (request: number): boolean => {
      if (phase !== "pending" || request !== sequence) return false;
      phase = "open";
      return true;
    },
    /** A menu's own async read may finish after anchor measurement, or during the hold. */
    allows: (request: number): boolean =>
      (phase === "open" || phase === "preparing") && request === sequence,
    /**
     * A lifted finger keeps an admitted menu; an unmeasured request or a prepared card expires.
     * Whether it called something off.
     */
    release: (): boolean => (phase === "open" ? false : cancel()),
    /**
     * The finger rose at [liftAt] and the press would run its tap. "tap" when no long press came;
     * "menu" when its menu takes the lift instead; "late" when the menu opened but the finger rose
     * before the delay and was heard late: the menu is called off (the caller closes it) and the
     * tap runs.
     */
    tap: (liftAt: number): "tap" | "menu" | "late" => {
      if (!longPressed) return "tap";
      if (liftAt >= delayAt) return "menu";
      cancel();
      longPressed = false;
      return "late";
    },
    /** Leaving a pending press cancels it; leaving an open menu permits slide-to-choose. */
    leave: (): boolean => (phase === "open" ? false : cancel()),
    /** Touch cancellation/release/unmount; a stale completion can cancel only its own request. */
    cancel,
  };
};
