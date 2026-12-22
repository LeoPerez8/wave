import type { SongEditAction } from "@wave/core";

import { View } from "react-native";

import { Text } from "@/components/Text";
import { CELL } from "@/catalog/grid";
import { CatalogLine } from "@/catalog/CatalogLine";
import { currentLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import { MenuChoices } from "@/overlay/MenuChoices";
import { openOverlay } from "@/overlay/overlay";

import { openReleaseDate, releaseDateMenuLabel } from "./ReleaseDateSheet";
import type { ReleaseDateSong } from "./releaseSong";

/**
 * The playing song's Edit Song card: the edits that apply to it (Core's `itemActions`,
 * `ytSongActions`), Fix Song and Release Date, in one card under its catalog line, as the
 * Sort card is. Each closes the card before it runs.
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
        <CatalogLine header className="mb-2">
          {labels.editSong}
        </CatalogLine>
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
        <View style={{ paddingTop: CELL * 2, gap: CELL / 2 }}>
          <Text variant="footnote" tone="secondary">
            Arquivo
          </Text>
          <Text variant="subheadline">FLAC · 912 kbps · 32,4 MB</Text>
          <Text variant="footnote" tone="secondary">
            Music/Wave
          </Text>
        </View>
      </>
    ),
  });
};
