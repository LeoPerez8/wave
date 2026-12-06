/**
 * Capture requests reuse an open card; a notification's match or tile session replaces it
 * in the foreground.
 */
export const recognizeEntryAction = (state: {
  readonly pending: boolean;
  readonly opening: "capture" | "match" | "session";
  readonly foreground: boolean;
  readonly cardOpen: boolean;
}): "wait" | "open" | "keep" => {
  if (!state.pending || !state.foreground) return "wait";
  return state.cardOpen && state.opening === "capture" ? "keep" : "open";
};
