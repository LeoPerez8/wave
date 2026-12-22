import {
  parseLibraryEntries,
  sameOrder,
  storedLibraryEntries,
  type LibraryEntryId,
} from "@wave/core";

import { persistedSetting } from "@/lib/persistedSetting";

/** The Library's entry rows, in the owner's order, those hidden left out; kept on this phone. */
export const libraryEntries = persistedSetting<readonly LibraryEntryId[]>({
  key: "settings.libraryEntries",
  read: parseLibraryEntries,
  write: storedLibraryEntries,
  equals: sameOrder,
});
