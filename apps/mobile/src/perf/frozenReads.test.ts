import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { frozenReads } from "./frozenReads.ts";
import { mobileSources } from "./sourceAudit.mjs";

/**
 * The reads allowed to keep their first answer, or the one from their memo's last change, and why
 * each may.
 */
const ALLOWED: Record<string, string> = {
  "chrome/tabEntry.ts#useTabEntry: measuredVerdict()": "the verdict is fixed for the session",
  "home/CommunityPlaylistActions.tsx#CommunityPlaylistActions: currentPath()":
    "the card is about the screen it opened over, which stays under it",
  "home/discoverMixes.ts#useBuiltArtistMixes: buildableRows()":
    "DJ draws its grid once per opening, from the rows Home builds then",
  "home/DjCard.tsx#useSnapshotLibrary: homeRecommendationSnapshot.peek()":
    "the card keeps the artists it opened with; with none yet, its own read brings them",
  'home/homeContent.ts#useHomeScreenContent: snapshotSection("content")':
    "the last visit's lists, each replaced once its own read answers",
  "home/ytAlbumSongCounts.ts#useYtAlbumSongCounts: store()":
    "the store itself, made once; the hook subscribes to it",
  "library/FollowButton.tsx#FollowCard: showsNotificationsEnabled()":
    "a state's first value; coming back to Wave reads it again",
  "library/hooks.ts#usePlaylists: knownPlaylists()":
    "what shows until the playlists' own subscribed read answers",
  "library/ReleaseDateSheet.tsx#ReleaseDateCard: today()":
    "the day, read again with each edit of the date it checks",
  "nowPlaying/LyricsView.tsx#SyncedLyrics: positionState.get()":
    "where new lines start; the playhead moves the line from there",
  "ytmusic/libraryFinder.ts#useLoadedLibraryFinder: finders.known()":
    "a stand-in until the subscribed songs are read, or while the hook is told not to follow them",
};

/** Calls that work out their answer from their arguments alone, so they read no store. */
const PURE = /: disabledTone\(/;

test("no component or hook keeps the first answer of a store read", () => {
  // The canvas and the dev screens aren't what the phone shows.
  const sources = Object.entries(mobileSources(join(import.meta.dirname, ".."))).filter(
    ([file]) => !/^(?:canvas|dev|app\/dev)\//.test(file),
  );
  const found = frozenReads(Object.fromEntries(sources));
  assert.deepEqual(
    found.filter((read) => ALLOWED[read] === undefined && !PURE.test(read)),
    [],
    "subscribe to the store (useSyncExternalStore), read it with useReadEachRender, or explain the read in ALLOWED",
  );
  for (const read of Object.keys(ALLOWED))
    assert.ok(found.includes(read), `${read} isn't frozen now; remove it from ALLOWED`);
});

const frozen = (source: string) => frozenReads({ "library/planted.tsx": source });

test("a read with no arguments is caught, in a hook or a component, on its own or beside other values", () => {
  assert.deepEqual(
    frozen(`
      import { online, store } from "@/native/waveNative";
      export const useConnected = () => { const connected = online(); useNote(connected); return connected; };
      export const Row = memo(function Row({ id }) { return <Cell id={id} rows={store.get().rows} />; });
      export function useNeeded(wanted) { const needed = wanted && online(); useNote(needed); return needed; }`),
    [
      "library/planted.tsx#useConnected: online()",
      "library/planted.tsx#Row: store.get()",
      "library/planted.tsx#useNeeded: online()",
    ],
  );
});

test("a read with only constant arguments is caught; one keyed by a value isn't", () => {
  assert.deepEqual(
    frozen(`
      import { hasContent } from "./sharedQueries";
      export function AlbumsList() { useScreenContent(hasContent("albums")); return null; }
      export function AnyList({ name }) { useScreenContent(hasContent(name)); return null; }`),
    ['library/planted.tsx#AlbumsList: hasContent("albums")'],
  );
});

test("a subscription, an opted-out hook, a callback and a useMemo aren't caught", () => {
  assert.deepEqual(
    frozen(`
      import { useCallback, useMemo, useSyncExternalStore } from "react";
      import { online, subscribeConnectivity } from "@/native/waveNative";
      export const useConnected = () => {
        const connected = useSyncExternalStore(subscribeConnectivity, online);
        return { connected };
      };
      export const useReadEachRender = () => { "use no memo"; const connected = online(); useNote(connected); return connected; };
      export const useAsk = () => useCallback(() => online(), []);
      export const useOpening = (key) => useMemo(() => ({ key, connected: online() }), [key]);`),
    [],
  );
});
