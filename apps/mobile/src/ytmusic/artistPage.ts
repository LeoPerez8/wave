import {
  identityKey,
  libraryAlbumFinder,
  libraryArtistFinder,
  similarArtistLinks,
  ytArtistAnswerKept,
  ytArtistSavedStands,
  ytArtistPageView,
  ytArtistPageWaiting,
  type SimilarArtistLink,
  type YtArtistAlbum,
  type YtArtistCandidate,
  type YtArtistPageView,
  type YtArtistSaved,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useAlbums, useArtists, useLoadedArtists } from "@/library/hooks";
import { type AlbumRow, type ArtistRow, type SongRow } from "@wave/client";
import { useSettledOnce } from "@/lib/screenTiming";
import { online } from "@/native/waveNative";
import type { NativeYtSong } from "@/native/waveYtMusic";

import { useArtistPageOpening } from "./artistPageOpening";
import { artistOpeningRequest } from "@wave/client/ytArtistFetch";
import {
  fetchArtist,
  readArtist,
  readSaved,
  saveYtArtistAnswer,
  useSavedYtArtist,
} from "./artistSection";
import { useBeenOnline } from "./beenOnline";
import { YtMusicError } from "./YtMusic";
import { useLoadedLibraryFinder, type FindInLibrary } from "./libraryFinder";

type Saved = YtArtistSaved<NativeYtSong>;

/**
 * Where a YouTube Music artist page's answer is saved (`yt_artists`): by
 * browse id, apart from the Library artists' names.
 */
const savedKey = (browseId: string): string => `yt:${browseId}`;

/**
 * Reads the artist page [browseId] with every song of the artist
 * (`readArtist`) and saves it before it's shown, with the awards saved with
 * the page before (Core's `ytArtistAnswerKept`: they're read again on their
 * own schedule). Only the browse id and their songs playlist's id are sent.
 */
const fetchPage = (browseId: string) =>
  Effect.gen(function* () {
    const page = yield* readArtist(browseId);
    const now = Date.now();
    const read: Saved = { outcome: "found", checkedAt: now, browseId, page };
    const answer = ytArtistAnswerKept(yield* readSaved(savedKey(browseId)), read, now);
    // Not saved, it's still shown; the next opening asks again.
    yield* saveYtArtistAnswer(savedKey(browseId), answer).pipe(Effect.ignore);
    return answer;
  });

const nowhere = (): null => null;

/** A YouTube Music artist, by their page or, while it isn't known, by the name a search finds it with. */
interface YtArtistAsked {
  readonly browseId: string | null;
  readonly name: string;
}

/**
 * The page [artist] has and the songs it plays, as its Play does
 * (Core's `ytArtistPageView`, [find] telling the Library's songs among them):
 * from what was saved for it while that stands, otherwise read now and saved
 * (`fetchPage`, or `fetchArtist` by name), as opening the page would. Their long-press menu plays
 * them. The page is null when YouTube Music has no artist of that name.
 */
export const ytArtistPageSongs = ({ browseId, name }: YtArtistAsked, find: FindInLibrary) =>
  Effect.gen(function* () {
    const now = Date.now();
    const key = browseId === null ? identityKey(name) : savedKey(browseId);
    const saved = yield* readSaved(key);
    const context = { enabled: true, now };
    const answer = ytArtistSavedStands(saved, now)
      ? saved
      : yield* browseId === null
          ? fetchArtist(name, key, saved, { allSongs: true })
          : fetchPage(browseId);
    const { songs } = ytArtistPageView(
      { status: "ready", saved: answer, failure: null },
      { ...context, librarySong: find, libraryAlbum: nowhere },
    );
    return { browseId: answer.outcome === "found" ? answer.browseId : browseId, songs };
  });

/**
 * Which of the artist [name]'s releases the Library has: the albums of the
 * Library artist that name is (Core's `libraryArtistFinder`,
 * `libraryAlbumFinder`). Without one, none.
 */
const useLibraryReleases = (
  name: string | null,
  active: boolean,
): ((album: YtArtistAlbum) => AlbumRow | null) => {
  const artists = useArtists(active);
  const albums = useAlbums(active);
  const artistNamed = useMemo(() => libraryArtistFinder(artists), [artists]);
  const artist = name === null ? null : artistNamed(name);
  const artistId = artist?.id ?? null;
  return useMemo(
    () => (artistId === null ? nowhere : libraryAlbumFinder(artistId, albums)),
    [artistId, albums],
  );
};

const NO_SIMILAR: readonly YtArtistCandidate[] = [];

/**
 * Fans might also like: [listed] (the page's similar artists), each with the
 * Library artist of that name, whose page a tap opens (Core's
 * `similarArtistLinks`), on the YT Music artist page and the Library's alike.
 * The Library's artists are read only once the screen has settled ([settled])
 * and only for a page that lists some; until they answer the shelf waits with
 * no tile, so none is drawn as a YT Music artist and then swapped.
 */
export const useSimilarArtists = (
  listed: readonly YtArtistCandidate[],
  settled: boolean,
): readonly SimilarArtistLink<ArtistRow>[] => {
  const shown = settled ? listed : NO_SIMILAR;
  const artists = useLoadedArtists(shown.length > 0);
  return useMemo(
    () => similarArtistLinks(shown, artists === null ? null : libraryArtistFinder(artists)),
    [shown, artists],
  );
};

export interface YtArtistPageShown {
  readonly browseId: string | null;
  /** The page's name, or the one the opener knew until it says; null with neither. */
  readonly name: string | null;
  /** The playing context's id: the browse id it opened by, or the name. */
  readonly contextId: string;
  /**
   * Offline/failure/loading renders independently of the Library. A found
   * online page waits for settled matching so local songs never show streamed first.
   */
  readonly view: YtArtistPageView<NativeYtSong, SongRow, AlbumRow> | null;
  /** Fans might also like: the view's similar artists, each with the page a tap opens. */
  readonly similar: readonly SimilarArtistLink<ArtistRow>[];
  /** Where the page's answer is saved (`yt_artists`): `yt:<browseId>`, or the name's key. */
  readonly savedKey: string;
  /** What's saved for the page once it's read and not being asked for; undefined until then. */
  readonly read: Saved | null | undefined;
  /** Try Again: asks YouTube Music once more. */
  readonly retry: () => void;
}

/**
 * The YouTube Music artist page [browseId]: what was saved for it shows for a
 * week; otherwise it's read as the page opens, the user having asked for it
 * by opening it (Core's `ytArtistPageAsks`). [knownName] is the name the
 * opener knew, until the page says. Opened by name (no [browseId]), the
 * artist is found as a Library artist's section finds them, an Artists search
 * for [knownName], and the answer, "no match" included, is saved under that
 * name, as a Library artist's is (`fetchArtist`).
 */
export const useYtArtistPage = (
  browseId: string | null,
  knownName: string | null,
  initiallyOffline = false,
): YtArtistPageShown => {
  const byName = browseId === null ? (knownName ?? "") : null;
  const key = byName === null ? savedKey(browseId ?? "") : identityKey(byName);
  const ask = useCallback(
    (saved: Saved | null) =>
      artistOpeningRequest(
        online,
        byName === null
          ? fetchPage(browseId ?? "")
          : fetchArtist(byName, key, saved, { allSongs: true }),
      ).pipe(Effect.mapError((error) => new YtMusicError({ reason: error.reason }))),
    [browseId, byName, key],
  );
  const { state, enabled, openedAt, show } = useSavedYtArtist(key, ask);

  // Settled once is enough for this artist: a later menu or selection must not take the page back to loading.
  const settled = useSettledOnce(key);
  const [offlineHint, setOfflineHint] = useState(initiallyOffline);
  const beenOnline = useBeenOnline();
  const connected = !offlineHint && beenOnline;
  const [retry, setRetry] = useState(0);
  const context = {
    enabled,
    now: openedAt,
    settled,
    online: connected,
    retry: retry > 0,
    librarySong: nowhere,
    libraryAlbum: nowhere,
  };
  const work = useArtistPageOpening<NativeYtSong, SongRow, AlbumRow>(state, context);
  const askedFor = useRef<unknown>(null);
  useEffect(() => {
    if (!work.ask || (!retry && askedFor.current === state)) return;
    askedFor.current = state;
    setRetry(0);
    show();
  }, [work.ask, retry, state, show]);

  const saved = state.status === "reading" ? null : state.saved;
  const name = (saved?.outcome === "found" ? saved.page.name : null) ?? knownName;
  const find = useLoadedLibraryFinder(work.finder);
  const libraryAlbum = useLibraryReleases(name, work.finder);
  const view = useMemo(() => {
    // Offline/failure/loading needs neither songs nor release identities. A found
    // page waits for matching so a downloaded song never first appears streamed.
    if (!work.finder) return work.view;
    if (find === null) return ytArtistPageWaiting(work.view);
    return ytArtistPageView(state, { enabled, now: openedAt, librarySong: find, libraryAlbum });
  }, [work.finder, work.view, find, state, enabled, openedAt, libraryAlbum]);
  const similar = useSimilarArtists(view?.similar ?? NO_SIMILAR, settled);
  return {
    browseId: saved?.outcome === "found" ? saved.browseId : browseId,
    name: view?.name ?? knownName,
    contextId: browseId ?? `name:${knownName ?? ""}`,
    view,
    similar,
    savedKey: key,
    read: state.status === "ready" ? state.saved : undefined,
    retry: useCallback(() => {
      setOfflineHint(false);
      setRetry((count) => count + 1);
    }, [setOfflineHint, setRetry]),
  };
};
