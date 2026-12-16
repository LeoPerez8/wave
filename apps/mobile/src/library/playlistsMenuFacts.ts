import { LibraryStore } from "@/library/LibraryStore";
import { useLibraryFacts } from "@/library/libraryFacts";
import { appRuntime } from "@/library/runtime";

import type { PlaylistRowFacts } from "./playlistRowMenus";

const readFacts = (): Promise<ReadonlyMap<number, PlaylistRowFacts>> =>
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  appRuntime.runPromise(LibraryStore.use((store) => store.playlistsMenuFacts));
const KINDS = ["playlists", "tracks"] as const;

/**
 * Every playlist's menu facts (its Graveyard, anything to download), read once and again when
 * playlists or songs change: the native Playlists list plans each playlist's whole menu from
 * them (#2252). Undefined until read.
 */
export const usePlaylistsMenuFacts = (): ReadonlyMap<number, PlaylistRowFacts> | undefined =>
  useLibraryFacts(readFacts, KINDS);
