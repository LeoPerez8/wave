/**
 * What a tap on an opened result among the recent searches does (docs/spec.md, story 50): an
 * artist or album opens its page, a song plays as its search result does. A song or album still in
 * the Library is found by its id, and one that left and came back by its names (Core's
 * `openedPageTap`, `isOpenedSong`). What left the Library goes to YouTube Music when known there;
 * otherwise its row leaves the list.
 */
import {
  isOpenedSong,
  openedPageTap,
  openedStream,
  type OpenedLibrarySong,
  type OpenedResult,
} from "@wave/core";
import type { RecentSearch } from "@wave/client/db/recentSearches";

import { LibraryStore } from "@/library/LibraryStore";
import { openPageOf } from "@/library/pageOpening";
import { appRuntime } from "@/library/runtime";
import { currentLocalisation } from "@/localisation/localisation";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { showToast } from "@/overlay/toast";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { currentLibraryFinder } from "@/ytmusic/libraryFinder";

import { playSearchSong } from "./playSearchSong";
import { rememberOpened, removeRecentSearch } from "./recentSearches";
import { openedSong } from "./resultTap";
import type { ResultSong } from "./rows";

/** An opened result's row. */
export type OpenedEntry = Extract<RecentSearch, { readonly kind: "opened" }>;

/** The song as it plays now: the Library's, found by its id or else its names, or its stream. */
const librarySongNow = async (song: OpenedLibrarySong): Promise<ResultSong | null> => {
  const [row] = await appRuntime.runPromise(
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    LibraryStore.use((store) => store.songsWithIds([song.libraryId])),
  );
  if (row !== undefined && isOpenedSong(song, row)) return { source: "library", track: row };
  const track =
    (await currentLibraryFinder())(song) ??
    (
      await appRuntime.runPromise(
        // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
        LibraryStore.use((store) => store.songsWritten(song)),
      )
    ).find((written) => isOpenedSong(song, written)) ??
    null;
  if (track !== null) return { source: "library", track };
  const stream = openedStream(song);
  return stream === null ? null : { source: "stream", song: { ...stream, albumId: null } };
};

/**
 * The song [result] is now: the Library's while it has it, else its stream; "off" for one only YT
 * Music has while that is off, null for one gone. Fails when the Library can't be read.
 */
export const recentSongNow = async (
  result: Extract<OpenedResult, { readonly kind: "song" }>,
): Promise<ResultSong | "off" | null> => {
  const song: ResultSong | null =
    result.source === "library"
      ? await librarySongNow(result)
      : // Stored whole, as the search row had it.
        { source: "stream", song: result.song as NativeYtSong };
  if (song?.source !== "stream" || ytMusicEnabled()) return song;
  const track = (await currentLibraryFinder())(song.song);
  return track === null ? "off" : { source: "library", track };
};

/** The last song tapped: one still being found gives way to it. */
let lastSong: OpenedEntry | null = null;

const playRecentSong = async (
  entry: OpenedEntry,
  result: Extract<OpenedResult, { readonly kind: "song" }>,
): Promise<void> => {
  lastSong = entry;
  let song: ResultSong | "off" | null;
  try {
    song = await recentSongNow(result);
  } catch {
    // The Library couldn't be read: the row stays for another tap.
    return;
  }
  if (lastSong !== entry) return;
  if (song === "off")
    return void showToast(
      currentLocalisation().strings.playbackText.yTMusicIsOffSoOnlyYourLibraryPlays,
    );
  if (song === null) return removeRecentSearch(entry);
  // The Library's song as it is now; a stream has no cover of its own, so its row stays as it was.
  rememberOpened(song.source === "library" ? openedSong(song) : result);
  await playSearchSong(song);
};

/** Runs the tap of [entry] and moves it to the top of the list. */
export const openRecentResult = async (entry: OpenedEntry): Promise<void> => {
  const { result } = entry;
  if (result.kind === "song") return playRecentSong(entry, result);
  lastSong = null;
  const ended = await openPageOf(
    openedPageTap(result),
    result.kind === "artist"
      ? { cover: result.imageUrl }
      : { album: { title: result.title, line: result.artist, artworkUrl: result.imageUrl } },
  );
  if (ended === "none") removeRecentSearch(entry);
  else if (ended === "opened") rememberOpened(result);
};
