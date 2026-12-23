import { Keyboard, TextInput } from "react-native";

import { hostCards, onHostCardsChange } from "./overlay";

type Field = NonNullable<ReturnType<typeof TextInput.State.currentlyFocusedInput>>;

/**
 * Follows the cards so that one closing takes the focus off its own field: back to the field that
 * was being typed in as it opened, or to none. Android would otherwise pass it to the screen's
 * first field as the card is removed, and the keyboard would come up there (#2740). Gives the
 * function that stops it.
 */
export const followCardFocus = (): (() => void) => {
  let last = hostCards().entries;
  const typedIn = new Map<number, Field>();
  return onHostCardsChange(() => {
    const { entries } = hostCards();
    const before = last;
    last = entries;
    const focused = TextInput.State.currentlyFocusedInput();
    for (const entry of entries) {
      const was = before.find(({ id }) => id === entry.id);
      if (was === undefined) {
        if (focused != null && Keyboard.isVisible()) typedIn.set(entry.id, focused);
        continue;
      }
      if (was.closing || !entry.closing) continue;
      const field = typedIn.get(entry.id);
      typedIn.delete(entry.id);
      // The focus is a front card's, or a search's that puts its own keyboard away.
      const front = entries.findLast(({ closing }) => !closing);
      if (entry.search !== undefined || (front !== undefined && front.id > entry.id)) continue;
      if (focused == null || focused === field) continue;
      if (field?.isConnected === true) field.focus();
      else focused.blur();
    }
  });
};
