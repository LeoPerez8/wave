import type { AlbumRow } from "@wave/client";
import { useEffect, useState } from "react";

import { withPageDestination } from "@/library/pageOpening";
import { replaceWithAlbum } from "@/library/routes";
import { ytMusicEnabled } from "@/settings/ytMusic";

/**
 * Puts the Library's album in place of the YouTube Music album page showing [release], for a
 * page opened before anything said whose album it is (a shared album link, a guest's song). It's
 * decided once, as the page is read (null until then): an album that joins the Library later
 * leaves the page alone. Replaced only while the page is [inFront], so nobody who went on to
 * another screen is moved, and coming Back to it leads to the Library's.
 */
export const useLibraryAlbumInstead = (
  release: {
    readonly title: string;
    readonly artists: readonly string[];
    readonly year: number | null;
    readonly songCount: number;
  } | null,
  inFront: boolean,
): void => {
  const title = release?.title;
  const artists = release?.artists;
  const year = release?.year;
  const songCount = release?.songCount;
  const [album, setAlbum] = useState<AlbumRow | null>(null);
  useEffect(() => {
    if (title === undefined || artists === undefined) return;
    let open = true;
    const tap = { kind: "album", title, artists, year, songCount, browseId: null } as const;
    void withPageDestination(tap, (destination) => {
      if (open && destination?.kind === "album") setAlbum(destination.album);
    });
    return () => {
      open = false;
    };
  }, [title, artists, year, songCount]);
  useEffect(() => {
    if (inFront && album !== null)
      replaceWithAlbum(album.id, album, { integrated: ytMusicEnabled() });
  }, [inFront, album]);
};
