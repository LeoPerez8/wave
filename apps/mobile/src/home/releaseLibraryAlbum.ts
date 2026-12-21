import type { AlbumRow } from "@wave/client";
import type { FollowRelease } from "@wave/core";

import { LibraryStore } from "@/library/LibraryStore";
import { withPageDestination } from "@/library/pageOpening";
import { appRuntime } from "@/library/runtime";

/**
 * The Library album [release] by [artist] is: the one its card was matched with, else the one a
 * tap on it opens (the Library may have it by now). Null when the Library lacks it.
 */
export const releaseLibraryAlbum = async (
  release: FollowRelease,
  artist: string,
): Promise<AlbumRow | null> => {
  const { libraryAlbumId } = release;
  if (libraryAlbumId) {
    const { album } = await appRuntime.runPromise(
      // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
      LibraryStore.use((store) => store.linkRows({ albumId: libraryAlbumId })),
    );
    if (album !== null) return album;
  }
  return withPageDestination(
    { kind: "album", title: release.title, artists: [artist], browseId: null },
    (destination) => (destination?.kind === "album" ? destination.album : null),
  );
};
