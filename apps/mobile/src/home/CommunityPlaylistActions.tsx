import { RADIUS, toPlaylistSongs } from "@wave/core";

import { Artwork } from "@/catalog/Artwork";
import { CELL } from "@/catalog/grid";
import { offerImportUndo, saveImportedPlaylist } from "@/library/importPlaylists";
import { currentPath } from "@/library/routes";
import { useLocalisation } from "@/localisation/localisation";
import { pressedRect } from "@/motion/pressedRect";
import { showError } from "@/overlay/alert";
import { CardHeading, CardHeadingLines } from "@/overlay/CardHeading";
import { MenuChoices, type MenuChoice } from "@/overlay/MenuChoices";
import { followUp, openOverlay } from "@/overlay/overlay";
import { showToast } from "@/overlay/toast";
import { targetEntries } from "@/playback/actionTargets";
import { itemActionPress } from "@/playback/itemActions";
import { mixedTarget, type MixedItem } from "@/playback/mixedItems";
import { runYtDownloadAction } from "@/ytmusic/YtDownloads";

type CommunityItem = Extract<MixedItem, { kind: "ytPlaylist" }>;

/** The card already knows the heading. Only a song action reads the playlist. */
export const openCommunityPlaylistActions = (item: CommunityItem, onSelect?: () => void): void => {
  openOverlay({
    label: item.item.title,
    anchor: pressedRect(),
    sheet: true,
    keepsContent: true,
    render: (close) => <CommunityPlaylistActions item={item} close={close} onSelect={onSelect} />,
  });
};

function CommunityPlaylistActions({
  item,
  close,
  onSelect,
}: {
  item: CommunityItem;
  close: () => void;
  onSelect: (() => void) | undefined;
}) {
  const { strings } = useLocalisation();
  const { title, author, artworkUrl, playlistId } = item.item;
  const target = mixedTarget([item]);
  const press = itemActionPress({
    target,
    surface: "menu",
    finish: close,
    here: currentPath(),
    // Mixed targets already match files against the current Library after reading every page.
    find: () => null,
    onSelect,
  });
  const choice = (action: "playNext" | "addToQueue" | "addToPlaylist" | "select"): MenuChoice => ({
    action,
    label: strings.itemActions.labels[action],
    onPress: press({ action }),
  });
  const run = (action: "saveAsPlaylist" | "download") => () => {
    close();
    void followUp(async () => {
      try {
        const entries = await targetEntries(target);
        if (entries.length === 0) {
          void showToast(strings.library.noSongs);
          return;
        }
        if (action === "saveAsPlaylist") {
          const saved = await saveImportedPlaylist(title, toPlaylistSongs(entries));
          if (!offerImportUndo(saved)) void showToast(strings.discover.saved(saved.name));
          return;
        }
        const songs = entries.flatMap((entry) => (entry.source === "stream" ? [entry.song] : []));
        if (songs.length === 0) {
          void showToast(strings.downloads.downloaded);
          return;
        }
        // Entries with a local file were resolved to Library tracks above.
        runYtDownloadAction("downloadPlaylist", songs, () => false, {
          kind: "playlist",
          id: playlistId,
          name: title,
        });
      } catch (error) {
        await showError(
          action === "saveAsPlaylist"
            ? strings.home.savePlaylistFailed
            : strings.playbackText.couldntLoadTheSongs,
          error,
        );
      }
    });
  };
  return (
    <>
      <CardHeading>
        <Artwork uri={artworkUrl ?? undefined} size={CELL * 5} radius={RADIUS.row} />
        <CardHeadingLines verbatim title={title} subtitle={author} />
      </CardHeading>
      <MenuChoices
        cards={[]}
        entries={[choice("playNext"), choice("addToQueue"), choice("addToPlaylist")]}
        more={[
          {
            action: "saveAsPlaylist",
            label: strings.home.saveToLibrary,
            onPress: run("saveAsPlaylist"),
          },
          {
            action: "download",
            label: strings.itemActions.labels.download,
            onPress: run("download"),
          },
          ...(onSelect === undefined ? [] : [choice("select")]),
        ]}
      />
    </>
  );
}
