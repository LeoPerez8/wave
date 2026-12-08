import type { KeyboardPhase } from "@/chrome/searchKeyboard";

/**
 * Whether Search's field and filter pills ride the keyboard in [phase] (#1946),
 * given whether the field has [focused] and whether they were [riding]. They
 * ride only the keyboard the field raised: one raised by another field (a
 * card's, over a dimmed app) leaves them on the bar's row, and the mini
 * player where it was. Once riding, they follow the keyboard back down even if
 * the field lets go of focus on the way.
 */
export const ridesKeyboard = (phase: KeyboardPhase, focused: boolean, riding: boolean): boolean => {
  "worklet";
  if (phase === "closed") return false;
  if (phase === "closing") return riding;
  return focused;
};
