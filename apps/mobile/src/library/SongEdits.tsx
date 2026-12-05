import type { SongEditAction } from "@wave/core";
import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { Hairline } from "@/catalog/Hairline";
import { currentLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import { MenuChoices } from "@/overlay/MenuChoices";
import { openOverlay } from "@/overlay/overlay";

import { openReleaseDate, releaseDateMenuLabel } from "./ReleaseDateSheet";
import type { ReleaseDateSong } from "./releaseSong";

/**
 * The playing song's Edit Song card: the edits that apply to it (Core's `itemActions`,
 * `ytSongActions`), Fix Song and Release Date, in one card under the Sleep Timer card's
 * heading style. Each closes the card before it runs.
 */
export const openSongEdits = (
  song: ReleaseDateSong,
  edits: readonly SongEditAction[],
  fix: () => void,
): void => {
  const { labels } = currentLocalisation().strings.itemActions;
  openOverlay({
    label: labels.editSong,
    anchor: pressedRect(),
    render: (close) => (
      <>
        <View style={{ paddingBottom: CELL * 2 }}>
          <CatalogLine>{labels.editSong}</CatalogLine>
        </View>
        <Hairline />
        <MenuChoices
          cards={[]}
          entries={edits.map((action) => ({
            action,
            label: action === "releaseDate" ? releaseDateMenuLabel(song) : labels.fixSong,
            onPress: () => {
              close();
              if (action === "releaseDate") openReleaseDate(song);
              else fix();
            },
          }))}
        />
      </>
    ),
  });
};
