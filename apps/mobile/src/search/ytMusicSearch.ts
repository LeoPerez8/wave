import {
  YT_SECTION_HIDDEN,
  stepYtSection,
  ytSearchAsksVideos,
  type YtCommunityPlaylist,
  type YtOnlineBlock,
  type YtSection,
  type YtArtistAlbum,
} from "@wave/core";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { useEffect, useLayoutEffect, useReducer, useSyncExternalStore } from "react";

import { online, subscribeConnectivity } from "@/native/waveNative";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { useYtOnlineBlock, ytOnlineAllowedNow } from "@/settings/ytMobileData";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { askYtMusic } from "@/ytmusic/askYtMusic";
import { withSearchTurn } from "@/ytmusic/searchAllowance";
import { artistOpeningRequest } from "@wave/client/ytArtistFetch";
import type { YtMusicError } from "@/ytmusic/YtMusic";

import { keepYtSearch, keptYtSearch } from "./knownYtSearches";

/**
 * [search] for [query], asked as you type: it waits its turn in the shared
 * search allowance, then goes only if [canSend] still says so, so a search
 * that waited isn't sent once Wi-Fi dropped to mobile data with the switch off.
 */
const inTurn = <A, R>(
  query: string,
  search: Effect.Effect<A, YtMusicError, R>,
  canSend: () => boolean = sendAlways,
): Effect.Effect<A, YtMusicError | { readonly reason: "offline" }, R> =>
  withSearchTurn("search", query, artistOpeningRequest(canSend, search));

const sendAlways = () => true;

/** Whether Search may still send now: online, and Wi-Fi or Use mobile data for YT Music on. */
const searchMaySend = () => online() && ytOnlineAllowedNow();

/** What `useYtMusicSection` steps its section with (Core's `stepYtSection`). */
type YtSectionStep = Parameters<typeof stepYtSection<NativeYtSong>>[1];

/**
 * YT Music's songs (unless [songless]), artists and albums unless [artistsOnly], for [query], and
 * its matching official music videos when no song matches (Core's
 * `ytSearchAsksVideos`), handed to [step] as soon as they are in; then the
 * Community playlists shelf (none when [songless]), which the answer carries.
 * Kept out of the hook, so the React Compiler builds the hook.
 */
const searchAll = (
  query: string,
  songless: boolean,
  step: (event: YtSectionStep) => void,
  artistsOnly = false,
  canSend: () => boolean = sendAlways,
) =>
  // Only the query is sent. A failed requested section search fails the answer with one quiet line.
  askYtMusic((ytMusic) =>
    Effect.all(
      {
        found: Effect.gen(function* () {
          const found = yield* Effect.all(
            {
              songs: songless
                ? Effect.succeed({ songs: [] as NativeYtSong[] })
                : inTurn(query, ytMusic.searchSongs(query), canSend),
              artists: inTurn(query, ytMusic.searchArtists(query), canSend),
              albums: artistsOnly
                ? Effect.succeed([] as readonly YtArtistAlbum[])
                : inTurn(query, ytMusic.searchAlbums(query), canSend),
            },
            { concurrency: "unbounded" },
          );
          const videos =
            !songless && ytSearchAsksVideos(query, found.songs.songs)
              ? yield* inTurn(query, ytMusic.searchVideos(query), canSend).pipe(
                  Effect.map((page) => page.songs),
                  Effect.orElseSucceed(() => []),
                )
              : undefined;
          // Shown as soon as they are in, without waiting for the shelf.
          step({
            type: "found",
            query,
            songs: found.songs.songs,
            artists: found.artists,
            albums: found.albums,
            videos,
          });
        }),
        // The shelf is an extra, asked alongside: a failed read shows none and leaves the rest.
        playlists: songless
          ? Effect.succeed([] as readonly YtCommunityPlaylist[])
          : inTurn(query, ytMusic.searchCommunityPlaylists(query), canSend).pipe(
              Effect.orElseSucceed((): readonly YtCommunityPlaylist[] => []),
            ),
      },
      { concurrency: "unbounded" },
    ),
  );

/** Add Songs has no category picker: after the shared section settles, ask only Songs. */
const searchSongsOnly = (query: string, step: (event: YtSectionStep) => void) =>
  askYtMusic((ytMusic) =>
    inTurn(query, ytMusic.searchSongs(query)).pipe(
      Effect.map((found) => {
        step({
          type: "found",
          query,
          songs: found.songs,
          artists: [],
          albums: [],
          videos: undefined,
        });
        return { playlists: [] as readonly YtCommunityPlaylist[] };
      }),
    ),
  );

/**
 * What a search embedded in another flow asks YT Music for, in place of the
 * Search tab's. It asks only while the phone is online (offline, the
 * Library's results stand alone), and asks again for what's typed once the
 * phone is back online.
 */
export interface YtSearchScope {
  /** Artists alone, every query asked once typing pauses, whatever the network. */
  readonly artistsOnly: true;
}

/**
 * What Search has asked YT Music for [query] (its songs, artists, albums and
 * community playlists, asked together; the first three show as soon as they
 * are in, and the Community playlists shelf joins them when it arrives), and
 * why it asks nothing, if something stops it. While YT Music is on, the
 * phone is online and it may go online (Wi-Fi, or mobile data with Use
 * mobile data for YT Music on, read once a visit: `useYtOnlineBlock`), every
 * query is asked once typing pauses, the Library's results or not, each
 * search taking its turn in the shared search allowance (`withSearchTurn`);
 * a reconnect asks again for what's typed. Answers to older queries are
 * dropped (Core's `stepYtSection`). When no song result matches the query
 * (Core's `ytSearchAsksVideos`), one Videos search follows, and its matching
 * official music videos show among the songs; a failed one shows none, as a
 * failed Community playlists search does. Off in Settings, it stays hidden,
 * nothing is asked and nothing says why. A [scope] narrows it for a search
 * embedded in another flow (DJ's: `YtSearchScope`), which asks for no songs,
 * videos or community playlists, whatever the mobile data switch says.
 * [libraryHasResults] says whether the Library has results for the query.
 */
export const useYtMusicSection = (
  query: string,
  libraryHasResults: boolean,
  scope?: YtSearchScope,
): readonly [YtSection<NativeYtSong>, YtOnlineBlock | null] => {
  const on = useYtMusicEnabled();
  // Followed, so a reconnect asks again for what's typed.
  const isOnline = useSyncExternalStore(subscribeConnectivity, online);
  // A search visit lasts until the field is cleared.
  const block = useYtOnlineBlock(query === "", isOnline);
  const enabled = on && (scope === undefined ? block === null : isOnline);
  const songless = scope !== undefined;
  const artistsOnly = scope?.artistsOnly === true;
  const searchKind = songless ? "artistsAlbums" : "all";
  const [section, dispatch] = useReducer(stepYtSection<NativeYtSong>, YT_SECTION_HIDDEN);

  useEffect(
    () => dispatch({ type: "typed", query, enabled, libraryHasResults, always: true }),
    [query, enabled, libraryHasResults],
  );

  const loading = section.status === "loading" ? section.query : null;
  const delayMs = section.status === "loading" ? section.delayMs : 0;
  // A query answered this session shows its answer before the frame is drawn, with no request.
  useLayoutEffect(() => {
    if (loading === null) return;
    const kept = keptYtSearch(loading, searchKind);
    if (kept === undefined) return;
    dispatch({ type: "found", query: loading, ...kept });
  }, [loading, searchKind]);
  useEffect(() => {
    if (loading === null || keptYtSearch(loading, searchKind) !== undefined) return undefined;
    const timer = setTimeout(() => {
      let found: Extract<YtSectionStep, { type: "found" }> | null = null;
      const step = (event: YtSectionStep) => {
        if (event.type === "found") found = event;
        dispatch(event);
      };
      // Search proper rechecks the network as each search goes; DJ's asks whatever it is.
      const canSend = songless ? sendAlways : searchMaySend;
      const search = searchAll(loading, songless, step, artistsOnly, canSend);
      void search.then((result) => {
        // The shelf joins the answer shown, if it is still this query's (Core's `stepYtSection`).
        if (Result.isSuccess(result)) {
          if (found !== null) {
            const { songs, artists, albums, videos } = found;
            keepYtSearch(loading, searchKind, {
              songs,
              artists,
              albums,
              videos,
              playlists: result.success.playlists,
            });
          }
          dispatch({ type: "playlistsFound", query: loading, playlists: result.success.playlists });
        }
        // Turned off meanwhile: the section is already hidden.
        else if (result.failure.reason !== "disabled")
          dispatch({ type: "failed", query: loading, reason: result.failure.reason });
      });
    }, delayMs);
    return () => clearTimeout(timer);
  }, [loading, delayMs, songless, artistsOnly, searchKind]);

  return [section, on && scope === undefined ? block : null] as const;
};

/**
 * Add Songs' song-only online search. Shares the Search section's settling,
 * connectivity, answer retention and stale-query rules without asking its
 * artist, album, video or community-playlist endpoints.
 */
export const useYtMusicSongsSection = (query: string): YtSection<NativeYtSong> => {
  const on = useYtMusicEnabled();
  const isOnline = useSyncExternalStore(subscribeConnectivity, online);
  const enabled = on && isOnline;
  const [section, dispatch] = useReducer(stepYtSection<NativeYtSong>, YT_SECTION_HIDDEN);

  useEffect(
    () => dispatch({ type: "typed", query, enabled, libraryHasResults: false, always: true }),
    [query, enabled],
  );

  const loading = section.status === "loading" ? section.query : null;
  const delayMs = section.status === "loading" ? section.delayMs : 0;
  useLayoutEffect(() => {
    if (loading === null) return;
    const kept = keptYtSearch(loading, "songs");
    if (kept !== undefined) dispatch({ type: "found", query: loading, ...kept });
  }, [loading]);
  useEffect(() => {
    if (loading === null || keptYtSearch(loading, "songs") !== undefined) return undefined;
    const timer = setTimeout(() => {
      let found: Extract<YtSectionStep, { type: "found" }> | null = null;
      const step = (event: YtSectionStep) => {
        if (event.type === "found") found = event;
        dispatch(event);
      };
      void searchSongsOnly(loading, step).then((result) => {
        if (Result.isSuccess(result)) {
          if (found !== null) {
            const { songs, artists, albums, videos } = found;
            keepYtSearch(loading, "songs", {
              songs,
              artists,
              albums,
              videos,
              playlists: [],
            });
          }
          dispatch({ type: "playlistsFound", query: loading, playlists: [] });
        } else if (result.failure.reason !== "disabled")
          dispatch({ type: "failed", query: loading, reason: result.failure.reason });
      });
    }, delayMs);
    return () => clearTimeout(timer);
  }, [loading, delayMs]);

  return section;
};
