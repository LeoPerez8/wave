import {
  homeSectionTitle,
  LIBRARY_SHELF_CHOICES,
  parseLibraryShelf,
  storedLibraryShelf,
  type LibraryShelf,
} from "@wave/core";

import type { TitleLongPress } from "@/components/TitleLongPress";
import { persistedSetting } from "@/lib/persistedSetting";
import { currentLocalisation } from "@/localisation/localisation";
import { openTitleChoices } from "@/overlay/titleChoices";
import type { ChoiceSetting } from "@/settings/ChoiceRow";

import { openLibraryEditor } from "./LibraryEditor";

const libraryShelf = persistedSetting<LibraryShelf>({
  key: "settings.libraryShelf",
  read: parseLibraryShelf,
  write: storedLibraryShelf,
});

/** The shelf under the Library's rows (Recently added until changed); re-renders when it changes. */
export const useLibraryShelf = libraryShelf.useValue;

/**
 * The shelves, offered by the title's long press and by Settings › Layout ›
 * Library alike.
 */
export const libraryShelfChoice: ChoiceSetting<LibraryShelf> = {
  // Read when shown, so they're in the language Wave reads in.
  get label() {
    return currentLocalisation().strings.library.shelfUnderLibrary;
  },
  get choices() {
    const { strings } = currentLocalisation();
    return LIBRARY_SHELF_CHOICES.map(({ shelf }) => ({
      value: shelf,
      label: shelf === "none" ? strings.library.noShelf : homeSectionTitle(shelf, strings),
    }));
  },
  setting: libraryShelf,
};

/**
 * The Library title's long press: a card of the shelves Home's catalogue
 * offers, then None, the current one checked. Picking one swaps the shelf at
 * once and keeps it across restarts. Its last row, Edit Library, opens the
 * entries' editor in its place.
 */
export const libraryShelfTitleLongPress: TitleLongPress = {
  requestId: "layout-library",
  get label() {
    return currentLocalisation().strings.library.chooseShelf;
  },
  open: () =>
    openTitleChoices({
      label: libraryShelfChoice.label,
      choices: libraryShelfChoice.choices,
      current: libraryShelf.get(),
      choose: libraryShelf.set,
      link: { label: currentLocalisation().strings.library.edit, open: openLibraryEditor },
    }),
};
