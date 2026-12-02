import { menuLongPress } from "../motion/menuLongPress.ts";
import type { RestIntent } from "@/motion/restIntent";
import type { MenuOptions } from "@/playback/ActionsMenu";

import type { ListSelection } from "./useListSelection";

/** What a row or tile in a selectable list takes from `selectableRow`. */
export interface SelectableRowProps {
  /** Set while selecting: the row shows its check. */
  readonly checked: boolean | undefined;
  readonly onPress: () => void;
  readonly onLongPress: () => void;
  /** What the finger resting on it starts (`Press`'s `onIntent`): none while selecting. */
  readonly onIntent?: RestIntent | undefined;
}

/** While selecting, a long-press does nothing (rather than toggling the row on release). */
const ignoreLongPress = (): void => undefined;

/**
 * How a row in a selectable list behaves: a tap runs [open] and a long-press
 * opens its menu ([openMenu], offered Select when the list can select), which must only open
 * a card: it runs while the finger rests, its card hidden until the delay (#1645);
 * while the list is selecting, the row shows a check and taps toggle it.
 * [intent] runs when the finger rests on it (a tile that opens a screen builds it, #1603).
 * [preparesMenu] false keeps the menu to the delay: [openMenu] reads the network first (a YT
 * Music album's page), which a tap resting a moment mustn't start.
 * Spread the result onto the row: `<NameRow {...selectableRow(…)} />`.
 */
export const selectableRow = <T>(
  item: T,
  selection: ListSelection<T> | undefined,
  open: () => void,
  openMenu: (options: MenuOptions) => void,
  intent?: RestIntent,
  preparesMenu = true,
): SelectableRowProps => {
  if (selection?.selecting === true)
    return {
      checked: selection.isChecked(item),
      onPress: () => selection.toggle(item),
      onLongPress: ignoreLongPress,
    };
  const longPress = (): void =>
    openMenu(selection === undefined ? {} : { onSelect: () => selection.start(item) });
  return {
    checked: undefined,
    onPress: open,
    onIntent: intent,
    onLongPress: preparesMenu ? menuLongPress(longPress) : longPress,
  };
};
