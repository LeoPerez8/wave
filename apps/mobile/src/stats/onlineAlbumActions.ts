import type { OnlineAlbum } from "@wave/client/db/playedEntities";
import { currentLocalisation } from "@/localisation/localisation";
import { withPageDestination } from "@/library/pageOpening";
import { pressedMenuAllowed } from "@/motion/pressedRect";
import { followUp } from "@/overlay/overlay";
import { openSelectOnlyMenu } from "@/overlay/selectOnlyMenu";
import { openAlbumActions, type MenuOptions } from "@/playback/ActionsMenu";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { openFoundYtAlbumActions, type YtAlbumNotFound } from "@/ytmusic/YtAlbumActions";

import { openPlayedRelease } from "./playedEntityOpening";
import { searchYtAlbums } from "./searchYtAlbums";

/** [album]'s page on YT Music, found as its tap finds it (`openPlayedRelease`). */
const findOnlineAlbum = async (album: OnlineAlbum): Promise<string | YtAlbumNotFound> => {
  const { strings } = currentLocalisation();
  let found: string | null = null;
  try {
    const result = await openPlayedRelease(album, ytMusicEnabled, searchYtAlbums, (id) => {
      found = id;
    });
    if (result === "missing")
      return { title: strings.stats.albumNotFound, message: strings.stats.albumNotFoundMessage };
  } catch {
    if (ytMusicEnabled())
      return { title: strings.stats.albumFailed, message: strings.stats.albumFailedMessage };
  }
  return found;
};

/** The menu of a played album the Library lacks (`openOnlineAlbumActions`). */
const openStreamedAlbumActions = (album: OnlineAlbum, options: MenuOptions): void => {
  const { onSelect } = options;
  if (!ytMusicEnabled()) {
    if (onSelect !== undefined)
      openSelectOnlyMenu(
        album.title,
        currentLocalisation().strings.itemActions.labels.select,
        onSelect,
      );
    return;
  }
  openFoundYtAlbumActions(
    { title: album.title, line: album.albumArtist, artworkUrl: album.artworkUrl },
    () => findOnlineAlbum(album),
    options,
  );
};

/**
 * Opens the long-press menu of an album played online: the Library album's when the Library has
 * it by now, as its tap opens it (`withPageDestination`), else a YT Music album's
 * (`openYtAlbumActions`) once its page is found. With YT Music off nothing plays that one, so the
 * menu offers only Select, when `onSelect` is given.
 */
export const openOnlineAlbumActions = (album: OnlineAlbum, options: MenuOptions = {}): void => {
  const allowed = pressedMenuAllowed();
  void followUp(() =>
    withPageDestination(
      { kind: "album", title: album.title, artists: album.artists, browseId: null },
      (destination) => {
        if (!allowed()) return;
        if (destination?.kind === "album") openAlbumActions(destination.album, options);
        else openStreamedAlbumActions(album, options);
      },
    ),
  );
};
