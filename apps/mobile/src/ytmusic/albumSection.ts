import {
  ytAlbumSongs,
  type LibraryAlbumKey,
  type YtArtistAlbum,
  type YtLibraryAlbumView,
  type YtReleaseLoad,
} from "@wave/core";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import type { SongRow } from "@wave/client";
import { useScreenSettled } from "@/lib/screenTiming";
import { online, subscribeConnectivity } from "@/native/waveNative";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { useYtOnlineAllowed, ytOnlineAllowedNow } from "@/settings/ytMobileData";

import { useYtArtistAnswer } from "./artistSection";
import { albumAskAgainWhenBack, albumOpening, type AlbumAskAgain } from "./albumOpening";
import { artistOpeningRequest } from "@wave/client/ytArtistFetch";
import { askYtMusic } from "./askYtMusic";
import { useLoadedLibraryFinder } from "./libraryFinder";

type Load = YtReleaseLoad<NativeYtSong>;

/** The songs of the release [browseId], read once a session (`readYtAlbum`). */
const readRelease = (browseId: string, signal: AbortSignal) =>
  askYtMusic(
    (ytMusic) =>
      artistOpeningRequest(online, ytMusic.album(browseId)).pipe(
        Effect.map((album) => ytAlbumSongs(browseId, album)),
      ),
    signal,
  );

const pageKey = (browseId: string, attempt: number): string => `${browseId}#${attempt}`;

/** The album only needs the artist's releases: their page, not every song of theirs. */
const RELEASES_ONLY = { allSongs: false } as const;

export interface YtAlbumSection {
  /** What the album's page shows from YouTube Music, or null: nothing (Core's `ytLibraryAlbumView`). */
  readonly view: YtLibraryAlbumView<NativeYtSong, SongRow> | null;
  /** Asks again for what got no answer (the view's `retry`): the artist or the release; null: nothing to ask. */
  readonly retry: (() => void) | null;
}

/**
 * What a Library [album]'s page shows from YouTube Music, through its album
 * artist [name] ([artistId]). While the page may go online
 * (`useYtOnlineAllowed`: Wi-Fi, or mobile data with Use mobile data for YT
 * Music on), opened from an integrated view ([openedIntegrated]) or not, the
 * album is integrated on its own: it asks for the artist's page if nothing
 * stands for them (the page only, not every song of theirs: saved, it
 * doesn't stand on their artist page, and it never replaces an answer that
 * does), finds its release among their releases and reads it, its songs
 * joining the album's [tracks]; an ask that gets no answer leaves the quiet
 * line until the phone is back online and may go online, which asks again
 * (`albumAskAgainWhenBack`). Otherwise nothing is asked and the album shows as it is. With
 * [keepTracklist] (the page showed the joined tracklist this visit), it stays
 * once every song is downloaded.
 */
export const useYtAlbumSection = (
  name: string,
  artistId: number,
  album: LibraryAlbumKey,
  tracks: readonly SongRow[],
  openedIntegrated: boolean,
  keepTracklist: boolean,
  contentReady: boolean,
): YtAlbumSection => {
  const { state, enabled, openedAt, show: askArtist } = useYtArtistAnswer(name, RELEASES_ONLY);
  const settled = useScreenSettled();
  // Followed, so a reconnect draws the page online again.
  const connected = useSyncExternalStore(subscribeConnectivity, online);
  const always = useYtOnlineAllowed();
  // Bumped to read the release's page again after it got no answer.
  const [attempt, setAttempt] = useState(0);
  // The last answer, for the release and attempt it was read for; another is still loading.
  const [page, setPage] = useState<{ readonly key: string; readonly load: Load } | null>(null);

  const releasePage = useCallback(
    (release: YtArtistAlbum): Load | undefined =>
      page?.key === pageKey(release.browseId, attempt) ? page.load : undefined,
    [page, attempt],
  );
  const context = {
    name,
    artistId,
    album,
    tracks,
    elsewhere: () => null,
    enabled,
    now: openedAt,
    // Opened from an integrated view or not, it goes online only where it may.
    integrated: openedIntegrated && always,
    always,
    pick: null,
    releasePage,
    keepTracklist,
    contentReady,
    settled,
    online: connected,
    retryArtist: false,
  };
  const work = albumOpening(state, context);
  const find = useLoadedLibraryFinder(work.finder);
  const view = albumOpening(state, context, find).view;

  // The artist is asked for on its own once a visit.
  const askedOnItsOwn = useRef(false);
  const askNow = work.askArtist;
  useEffect(() => {
    if (!askNow || askedOnItsOwn.current) return;
    askedOnItsOwn.current = true;
    askArtist();
  }, [askNow, askArtist]);

  // A connection that comes back asks again for what got no answer.
  const pending = useRef<{
    readonly retry: AlbumAskAgain | null;
    readonly artistFailed: boolean;
    readonly askArtist: () => void;
  }>({ retry: null, artistFailed: false, askArtist });
  const retry = view?.retry ?? null;
  const artistFailed = state.status === "ready" && state.failure !== null;
  useEffect(() => {
    pending.current = { retry, artistFailed, askArtist };
  }, [retry, artistFailed, askArtist]);
  useEffect(
    () =>
      albumAskAgainWhenBack(
        { subscribe: subscribeConnectivity, online, allowed: ytOnlineAllowedNow },
        () => pending.current,
        (what) => {
          if (what === "release") setAttempt((count) => count + 1);
          else pending.current.askArtist();
        },
      ),
    [],
  );

  const browseId = work.readRelease;
  useEffect(() => {
    if (browseId === null) return;
    let current = true;
    const cancel = new AbortController();
    void readRelease(browseId, cancel.signal).then(
      (result) => {
        if (!current) return;
        setPage({
          key: pageKey(browseId, attempt),
          load: Result.isSuccess(result)
            ? { status: "loaded", songs: result.success }
            : {
                status: "quiet",
                reason: result.failure.reason === "offline" ? "offline" : "failed",
              },
        });
      },
      () => {
        if (current)
          setPage({ key: pageKey(browseId, attempt), load: { status: "quiet", reason: "failed" } });
      },
    );
    return () => {
      current = false;
      cancel.abort();
    };
  }, [browseId, attempt]);

  const askAgain = useCallback(() => {
    if (pending.current.retry === "release") setAttempt((count) => count + 1);
    else if (pending.current.retry === "artist") pending.current.askArtist();
  }, []);
  return { view, retry: retry === null ? null : askAgain };
};
