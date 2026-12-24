import { Keyboard, TextInput } from "react-native";

import type { PressedElement } from "@/motion/pressedRect";

import { hostCards, onHostCardsChange } from "./overlay";

type Field = NonNullable<ReturnType<typeof TextInput.State.currentlyFocusedInput>>;

/**
 * Follows the cards so that one closing takes the focus off its own field: back to the field that
 * was being typed in as it opened, or to none. Android would otherwise pass it to the screen's
 * first field as the card is removed, and the keyboard would come up there (#2740). A menu puts
 * the keyboard away as it opens, so a card that follows it up (Rename) goes back to the field the
 * menu found (#2750). Gives the function that stops it.
 */
export const followCardFocus = (): (() => void) => {
  let last = hostCards().entries;
  const typedIn = new Map<number, Field>();
  // By the press all of its cards are about, which a card's choice hands to the next.
  const typedInAtPress = new WeakMap<PressedElement, Field>();
  return onHostCardsChange(() => {
    const { entries } = hostCards();
    const before = last;
    last = entries;
    const focused = TextInput.State.currentlyFocusedInput();
    for (const entry of entries) {
      const was = before.find(({ id }) => id === entry.id);
      if (was === undefined) {
        const { origin } = entry;
        const typing = focused != null && Keyboard.isVisible() ? focused : undefined;
        const field = typing ?? (origin && typedInAtPress.get(origin));
        if (field === undefined) continue;
        typedIn.set(entry.id, field);
        if (origin !== undefined && !typedInAtPress.has(origin)) typedInAtPress.set(origin, field);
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
