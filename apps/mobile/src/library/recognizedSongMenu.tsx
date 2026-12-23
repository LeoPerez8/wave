import { currentLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import { MenuChoices } from "@/overlay/MenuChoices";
import { openOverlay } from "@/overlay/overlay";
import type { MenuOptions } from "@/playback/ActionsMenu";

import { removeRecognizedSong, type RecognizedSongEntry } from "./recognizedSongs";

/**
 * A recognized song's long-press menu: Select, which starts the selection with it, then Remove,
 * which takes that match off the list.
 */
export const openRecognizedSongMenu = (
  song: RecognizedSongEntry,
  { onSelect }: MenuOptions,
): void => {
  const { recognizedSongs: text, itemActions } = currentLocalisation().strings;
  openOverlay({
    label: song.match.song.title,
    anchor: pressedRect(),
    render: (close) => (
      <MenuChoices
        cards={[]}
        entries={[
          {
            action: "select",
            label: itemActions.labels.select,
            onPress: () => {
              close();
              onSelect?.();
            },
          },
          {
            action: "removeRecognized",
            label: text.remove,
            destructive: true,
            onPress: () => {
              close();
              void removeRecognizedSong(song.id);
            },
          },
        ]}
      />
    ),
  });
};
