import { songFileLines, type SongEditAction, type SongFile } from "@wave/core";
import { useEffect, useState } from "react";
import { View } from "react-native";

import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL } from "@/catalog/grid";
import { Text } from "@/components/Text";
import { currentLocalisation, useLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import { MenuChoices } from "@/overlay/MenuChoices";
import { openOverlay } from "@/overlay/overlay";

import { LibraryStore } from "./LibraryStore";
import { openReleaseDate, releaseDateMenuLabel } from "./ReleaseDateSheet";
import type { ReleaseDateSong } from "./releaseSong";
import { appRuntime } from "./runtime";

const readSongFile = (trackId: number): Promise<SongFile | null> =>
  // oxlint-disable-next-line react-hooks/rules-of-hooks -- Effect Service.use resolves a service.
  appRuntime.runPromise(LibraryStore.use((store) => store.songFile(trackId)));

/**
 * The song's file: its format, bitrate and size, then its folder (Core's `songFileLines`). The
 * format and folder come from its [path] on the card's first frame, so the card never grows as
 * the rest is read.
 */
function FileDetails({ trackId, path }: { trackId: number; path: string }) {
  const { language, strings } = useLocalisation();
  const [file, setFile] = useState<SongFile | null>({ path });
  useEffect(() => {
    let shown = true;
    readSongFile(trackId).then(
      (read) => {
        if (shown) setFile(read);
      },
      // The path's own facts stay.
      () => undefined,
    );
    return () => {
      shown = false;
    };
  }, [trackId]);
  if (file === null) return null;
  const { facts, folder } = songFileLines(file, language);
  return (
    <View accessible style={{ paddingTop: CELL * 2, gap: CELL / 2 }}>
      <Text variant="footnote" tone="secondary">
        {strings.itemActions.file}
      </Text>
      <Text variant="subheadline">{facts}</Text>
      <Text variant="footnote" tone="secondary">
        {folder}
      </Text>
    </View>
  );
}

/**
 * A song's Edit Song card: the edits that apply to it (Core's `itemActions`, `ytSongActions`),
 * Fix Song and Release Date, in one card under its catalog line, as the Sort card is, then its
 * file's details when it has a file here ([path]; null for a streamed or missing song). Each
 * edit closes the card before it runs.
 */
export const openSongEdits = (
  song: ReleaseDateSong,
  edits: readonly SongEditAction[],
  path: string | null,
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
        {song.trackId !== null && path !== null && (
          <FileDetails trackId={song.trackId} path={path} />
        )}
      </>
    ),
  });
};
