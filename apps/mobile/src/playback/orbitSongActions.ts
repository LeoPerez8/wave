/**
 * The long-press menu of a song in Other orbits (spec #1965), for the song
 * a tap would play (`orbitQueueSeeds`): the Library's song of the same
 * recording, else the YouTube Music song by its video, else the song as an
 * unsearched entry, which YouTube Music is searched for only on a choice
 * that needs its video.
 */
import { orbitQueueSeeds, type MagicTasteOwner } from "@wave/core";

import { appRuntime } from "@/library/runtime";
import { pressedElement, runPressedAt } from "@/motion/pressedRect";
import { followUp } from "@/overlay/overlay";
import { openYtSongActions } from "@/ytmusic/YtSongActions";

import { openTrackActionsById, openUnsearchedActions } from "./ActionsMenu";
import { orbitLibraryId, orbitLibraryRead, readOrbitLibrary } from "./orbitLibrary";

/** Opens the menu of [owner]'s orbit song at [index], its Library read already. */
const openRead = (owner: MagicTasteOwner, index: number): void => {
  const [seed] = orbitQueueSeeds(owner.summary, index, {
    playableId: orbitLibraryId(owner),
    ytMusic: true,
  }).seeds;
  if (seed === undefined) return;
  switch (seed.from) {
    case "library":
      openTrackActionsById(Number(seed.trackId));
      return;
    case "stream":
      openYtSongActions({ ...seed.song, albumId: null });
      return;
    case "search":
      openUnsearchedActions(seed.song);
  }
};

/**
 * Opens the long-press menu of [owner]'s orbit song at [index]. While this
 * phone's songs of the summary are unread, they're read first, and the menu
 * opens next to the pressed song as it would have.
 */
export const openOrbitSongActions = (owner: MagicTasteOwner, index: number): void => {
  if (orbitLibraryRead(owner)) {
    openRead(owner, index);
    return;
  }
  const pressed = pressedElement();
  void followUp(() =>
    appRuntime.runPromise(readOrbitLibrary(owner)).then(() => {
      if (pressed?.menuAllowed?.() === false) return;
      runPressedAt(pressed?.rect, () => openRead(owner, index), {
        key: pressed?.key ?? 0,
        onChrome: pressed?.onChrome ?? false,
        radius: pressed?.radius,
        ...(pressed?.menuAllowed ? { menuAllowed: pressed.menuAllowed } : {}),
      });
    }),
  );
};
