/**
 * Edit Library on the canvas: the Library title's card with its last row, the entries' editor
 * with some of them hidden, and the Library arranged that way. The arrangement is set in the
 * page's memory only.
 */
import type { LibraryEntryId } from "@wave/core";

import { currentLocalisation } from "@/localisation/localisation";
import { pressedRect, runPressedAt } from "@/motion/pressedRect";

import type { UntargetedScenario } from "./scenarios";
import { releaseNoticeSaid } from "./screenScenarios";
import { waitForControl } from "./waitFor";

const ARRANGED: readonly LibraryEntryId[] = [
  "albums",
  "playlists",
  "songs",
  "artists",
  "favorites",
];

const arrange = async (): Promise<void> => {
  const { libraryEntries } = await import("@/library/libraryEntriesSetting");
  libraryEntries.set(ARRANGED);
};

/** Runs [open] as a press on the Library's title would. */
const atTitle = async (open: () => void): Promise<void> => {
  const title = await waitForControl(
    () =>
      [...document.querySelectorAll<HTMLElement>('[role="heading"]')].find(
        (element) =>
          element.textContent?.trim() === currentLocalisation().strings.tabs.library &&
          element.getBoundingClientRect().width > 0,
      ),
    "Edit Library",
  );
  const { left, top, right, bottom } = title.getBoundingClientRect();
  runPressedAt({ left, top, right, bottom }, open);
};

export const LIBRARY_EDITOR_SCENARIOS: readonly UntargetedScenario[] = [
  {
    name: "library-card-open",
    shows: "The Library title's card: its shelves, then Edit Library.",
    route: "/library",
    target: null,
    open: async () => {
      const { libraryShelfTitleLongPress } = await import("@/library/libraryShelf");
      await atTitle(libraryShelfTitleLongPress.open);
    },
  },
  {
    name: "library-editor-open",
    shows: "Edit Library: five entries in the owner's order, three hidden.",
    route: "/library",
    target: null,
    open: async () => {
      await arrange();
      const { openLibraryEditor } = await import("@/library/LibraryEditor");
      await atTitle(() => openLibraryEditor(pressedRect()));
    },
  },
  {
    name: "library-arranged",
    shows: "The Library with those five entries, in that order.",
    route: "/library",
    target: null,
    open: async () => {
      await releaseNoticeSaid();
      await arrange();
    },
  },
];
