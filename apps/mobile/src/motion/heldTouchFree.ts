import { makeMutable } from "react-native-reanimated";

import { observeMenuTouchOwnership } from "./heldTouchState";

/**
 * False while a long-pressed finger is held: pass it as a pan gesture's `enabled`, so sliding
 * onto a menu entry doesn't swipe a row, drag the sheet or turn a page. It's a shared value set
 * as the press fires, so the UI thread stops the pan before anything commits, and no component
 * re-renders for it (#1560: every row re-rendering held the menu's first frame).
 */
export const heldTouchFree = makeMutable(true);

observeMenuTouchOwnership((owner) => heldTouchFree.set(!owner.held));
