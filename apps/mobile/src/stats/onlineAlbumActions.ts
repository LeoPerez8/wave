import type { OnlineAlbum } from "@wave/client/db/playedEntities";
import * as Effect from "effect/Effect";

import { appRuntime } from "@/library/runtime";
import { currentLocalisation } from "@/localisation/localisation";
import { openSelectOnlyMenu } from "@/overlay/selectOnlyMenu";
import type { MenuOptions } from "@/playback/ActionsMenu";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { openFoundYtAlbumActions, type YtAlbumNotFound } from "@/ytmusic/YtAlbumActions";
import { YtMusic } from "@/ytmusic/YtMusic";

import { openPlayedRelease } from "./playedEntityOpening";

/** [album]'s page on YT Music, found as its tap finds it (`openPlayedRelease`). */
const findOnlineAlbum = async (album: OnlineAlbum): Promise<string | YtAlbumNotFound> => {
  const { strings } = currentLocalisation();
  let found: string | null = null;
  try {
    const result = await openPlayedRelease(
      album,
      ytMusicEnabled,
      (query) => appRuntime.runPromise(Effect.flatMap(YtMusic, (yt) => yt.searchAlbums(query))),
      (id) => {
        found = id;
      },
    );
    if (result === "missing")
      return { title: strings.stats.albumNotFound, message: strings.stats.albumNotFoundMessage };
  } catch {
    if (ytMusicEnabled())
      return { title: strings.stats.albumFailed, message: strings.stats.albumFailedMessage };
  }
  return found;
};

/**
 * Opens the long-press menu of a played album the Library has no file of: a YT Music album's
 * (`openYtAlbumActions`) once its page is found. With YT Music off nothing plays it, so the menu
 * offers only Select, when [onSelect] is given.
 */
export const openOnlineAlbumActions = (album: OnlineAlbum, options: MenuOptions = {}): void => {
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
