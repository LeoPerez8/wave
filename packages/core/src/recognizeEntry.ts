/**
 * Capture requests reuse an open card; a notification's match or tile session replaces it
 * in the foreground.
 */
export const recognizeEntryAction = (state: {
  readonly pending: boolean;
  readonly opening: "capture" | "match" | "session";
  readonly foreground: boolean;
  readonly cardOpen: boolean;
  /** The open card already follows the tile session a "session" opening names. */
  readonly cardFollowsSession?: boolean;
}): "wait" | "open" | "keep" => {
  if (!state.pending || !state.foreground) return "wait";
  if (state.opening === "session" && state.cardOpen && state.cardFollowsSession === true)
    return "keep";
  return state.cardOpen && state.opening === "capture" ? "keep" : "open";
};
