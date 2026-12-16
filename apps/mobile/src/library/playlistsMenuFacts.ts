import { useEffect, useState } from "react";

import { onLibraryChange } from "@/library/libraryChanges";
import { LibraryStore } from "@/library/LibraryStore";
import { appRuntime } from "@/library/runtime";

import type { PlaylistRowFacts } from "./playlistRowMenus";

const readFacts = () =>
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  appRuntime.runPromise(LibraryStore.use((store) => store.playlistsMenuFacts));

/**
 * Every playlist's menu facts (its Graveyard, anything to download), read once and again when
 * playlists or songs change: the native Playlists list plans each playlist's whole menu from
 * them (#2252). Undefined until read.
 */
export const usePlaylistsMenuFacts = (): ReadonlyMap<number, PlaylistRowFacts> | undefined => {
  const [facts, setFacts] = useState<ReadonlyMap<number, PlaylistRowFacts>>();
  useEffect(() => {
    let live = true;
    const read = () =>
      void readFacts().then(
        (next) => live && setFacts(next),
        () => {},
      );
    read();
    const stop = onLibraryChange(({ kind }) => {
      if (kind === "playlists" || kind === "tracks") read();
    });
    return () => {
      live = false;
      stop();
    };
  }, []);
  return facts;
};
