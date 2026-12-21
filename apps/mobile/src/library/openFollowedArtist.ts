import { pageDestination, type FollowedArtist } from "@wave/core";
import * as Effect from "effect/Effect";

import { ytMusicEnabled } from "@/settings/ytMusic";

import { findLinkArtists } from "./artistLookup";
import { LibraryStore } from "./LibraryStore";
import { openPage } from "./pageOpening";

import { openArtist } from "./routes";
import { appRuntime } from "./runtime";

/**
 * A followed (or followable) artist's page: the Library's when it has them,
 * else their YT Music page.
 */
export const openFollowedArtist = async (
  artist: Pick<FollowedArtist, "key" | "name"> & { readonly ytBrowseId?: string | null },
): Promise<void> => {
  const found = await findLinkArtists([artist.name], {
    signal: new AbortController().signal,
    readPage: (after) =>
      appRuntime.runPromise(
        Effect.flatMap(LibraryStore, (store) => store.artistNamesForLink(after)),
      ),
  });
  const library = found.get(artist.key) ?? null;
  const destination = pageDestination<never, NonNullable<typeof library>>(
    { kind: "artist", name: artist.name, browseId: artist.ytBrowseId ?? null },
    { library: { artist: () => library, album: () => null }, enabled: ytMusicEnabled() },
  );
  // A Library artist opens on Library, as a followed artist always has.
  if (destination?.kind === "artist") openArtist(destination.artist.id);
  else if (destination !== undefined) openPage(destination);
};
