import type { AlbumRow } from "@wave/client";
import type { FollowRelease } from "@wave/core";

import { LibraryStore } from "@/library/LibraryStore";
import { libraryRows } from "@/library/libraryRows";
import { withPageDestination } from "@/library/pageOpening";
import { appRuntime } from "@/library/runtime";
import { pressedMenuAllowed } from "@/motion/pressedRect";
import { followUp } from "@/overlay/overlay";

/** The Library album [id], read from the database; null once it's gone. */
const readAlbum = async (id: number): Promise<AlbumRow | null> =>
  (
    await appRuntime.runPromise(
      // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
      LibraryStore.use((store) => store.linkRows({ albumId: id })),
    )
  ).album;

/**
 * Opens a long-press menu of [release] by [artist] on the Library album it is: the one its card
 * was matched with, else the one a tap on it opens (the Library may have it by now), or null when
 * the Library lacks it. Call it from the press: [open] runs before this returns while the Library
 * is in memory, so the press keeps its menu; else once the album is read, unless the finger moved.
 */
export const withReleaseLibraryAlbum = (
  release: FollowRelease,
  artist: string,
  open: (owned: AlbumRow | null) => void,
): Promise<void> => {
  const allowed = pressedMenuAllowed();
  const show = (owned: AlbumRow | null): void => {
    if (allowed()) open(owned);
  };
  return followUp(async () => {
    const { libraryAlbumId } = release;
    if (libraryAlbumId) {
      const rows = libraryRows();
      const matched =
        rows === null
          ? await readAlbum(libraryAlbumId)
          : (rows.albums.find((album) => album.id === libraryAlbumId) ?? null);
      if (matched !== null) return show(matched);
    }
    await withPageDestination(
      { kind: "album", title: release.title, artists: [artist], browseId: null },
      (destination) => show(destination?.kind === "album" ? destination.album : null),
    );
  });
};
