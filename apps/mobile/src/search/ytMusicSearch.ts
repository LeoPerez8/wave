import {
  YT_SECTION_HIDDEN,
  localeRegion,
  stepYtSection,
  ytAlbumLogItem,
  ytAlbumSongs,
  ytArtistLogItem,
  ytPlaylistLogItem,
  ytSearchLogLine,
  ytSearchQuery,
  ytSearchSingleToRead,
  ytSearchVideoAudioTrack,
  ytSongLogItem,
  type YtSearchLogContext,
  type YtCommunityPlaylist,
  type YtOnlineBlock,
  type YtSection,
  type YtArtistAlbum,
} from "@wave/core";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import { useEffect, useLayoutEffect, useReducer, useState, useSyncExternalStore } from "react";

import { appLog } from "@/log/appLog";
import { online, phoneLanguages, subscribeConnectivity } from "@/native/waveNative";
import type { NativeYtSong } from "@/native/waveYtMusic";
import { useYtOnlineBlock, ytOnlineAllowedNow } from "@/settings/ytMobileData";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { askYtMusic } from "@/ytmusic/askYtMusic";
import { withSearchTurn } from "@/ytmusic/searchAllowance";
import { artistOpeningRequest } from "@wave/client/ytArtistFetch";
import type { YtMusicError } from "@/ytmusic/YtMusic";

import { keepYtSearch, keptYtSearch, type KeptYtSearch } from "./knownYtSearches";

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
 * YT Music's songs and videos (unless [songless]), artists and albums unless [artistsOnly], for
 * [query], asked together; Core picks the official music videos that show among the songs
 * (`stepYtSection`). They're handed to [step] as soon as they are in; then the
 * Community playlists shelf (none when [songless]), which the answer carries.
 * Kept out of the hook, so the React Compiler builds the hook.
 */
const searchAll = (
  query: string,
  songless: boolean,
  step: (event: YtSectionStep, preview?: boolean) => void,
  artistsOnly = false,
  canSend: () => boolean = sendAlways,
) =>
  // Only the query is sent. A failed requested section search fails the answer with one quiet line.
  askYtMusic((ytMusic) =>
    Effect.all(
      {
        found: Effect.gen(function* () {
          const known = artistsOnly ? undefined : keptYtSearch(query, "artistsAlbums")?.artists;
          let videosReady = songless;
          const { found, videos } = yield* Effect.all(
            {
              found: Effect.all(
                {
                  songs: songless
                    ? Effect.succeed({ songs: [] as NativeYtSong[] })
                    : inTurn(query, ytMusic.searchSongs(query), canSend).pipe(
                        Effect.tap((page) => Effect.sync(() => logSongs(query, page.songs))),
                      ),
                  artists: known?.length
                    ? Effect.succeed(known)
                    : inTurn(query, ytMusic.searchArtists(query), canSend),
                  albums: artistsOnly
                    ? Effect.succeed([] as readonly YtArtistAlbum[])
                    : inTurn(query, ytMusic.searchAlbums(query), canSend),
                },
                { concurrency: "unbounded" },
              ).pipe(
                Effect.tap(({ songs, artists, albums }) =>
                  Effect.sync(() => {
                    // Do not show a false empty state while Videos can still add a match.
                    if (!videosReady && (songs.songs.length || artists.length || albums.length)) {
                      step({ type: "found", query, songs: songs.songs, artists, albums }, true);
                    }
                  }),
                ),
              ),
              // A failed Videos search shows no video and leaves the rest.
              videos: songless
                ? Effect.succeed(undefined)
                : inTurn(query, ytMusic.searchVideos(query), canSend).pipe(
                    Effect.map((page): readonly NativeYtSong[] | undefined => page.songs),
                    Effect.orElseSucceed(() => []),
                    Effect.tap(() =>
                      Effect.sync(() => {
                        videosReady = true;
                      }),
                    ),
                  ),
            },
            { concurrency: "unbounded" },
          );

          const initial = found.songs.songs;
          const lookup = ytSearchVideoAudioTrack(query, initial, videos);
          const songs =
            lookup === null
              ? initial
              : // The official video's audio track Songs left out (#1915), in its turn in the
                // allowance; a failed search leaves the video in place.
                yield* inTurn(query, ytMusic.searchSongs(lookup.query), canSend).pipe(
                  Effect.tap((page) => Effect.sync(() => logSongs(lookup.query, page.songs))),
                  Effect.map((page) => lookup.resolve(page.songs)),
                  Effect.orElseSucceed(() => initial),
                );
          // A song the Songs answer lacks may be on the single named after it (#1955): its page
          // is read before the answer shows, and a failed read leaves the answer as it is.
          const release = ytSearchSingleToRead(query, { songs, videos, albums: found.albums });
          const single =
            release === null
              ? undefined
              : yield* inTurn(query, ytMusic.album(release.browseId), canSend).pipe(
                  Effect.map((page): readonly NativeYtSong[] =>
                    ytAlbumSongs(release.browseId, page),
                  ),
                  Effect.orElseSucceed(() => undefined),
                );
          // Shown as soon as they are in, without waiting for the shelf.
          step({
            type: "found",
            query,
            songs,
            artists: found.artists,
            albums: found.albums,
            videos,
            single,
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
const searchSongsOnly = (query: string, step: (event: YtSectionStep, preview?: boolean) => void) =>
  askYtMusic((ytMusic) =>
    inTurn(query, ytMusic.searchSongs(query)).pipe(
      Effect.map((found) => {
        logSongs(query, found.songs);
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

/** Which kept answers a section reads and writes (`keptYtSearch`): what it asks YT Music for. */
type YtSearchKind = Parameters<typeof keptYtSearch>[1];

/** DJ's artists and albums, sent whatever the network. */
const searchArtistsAlbums = (
  query: string,
  step: (event: YtSectionStep, preview?: boolean) => void,
  artistsOnly: boolean,
) => searchAll(query, true, step, artistsOnly, sendAlways);

/** Search's everything, rechecking the network as each search goes. */
const searchEverything = (
  query: string,
  step: (event: YtSectionStep, preview?: boolean) => void,
  artistsOnly: boolean,
) => searchAll(query, false, step, artistsOnly, searchMaySend);

/**
 * How a section asks YT Music. Each hook hands its own in, so Add Songs' hook reaches only the
 * Songs endpoint (`performanceGuards.test.ts` follows these calls).
 */
type YtSearch = (
  query: string,
  step: (event: YtSectionStep, preview?: boolean) => void,
  artistsOnly: boolean,
) => ReturnType<typeof searchSongsOnly>;

const searchContext = (query: string): YtSearchLogContext => {
  const language = phoneLanguages()[0];
  return {
    query,
    region: language === undefined ? null : (localeRegion(language) ?? "US"),
    // Searches go out signed out whatever the account (`YtClient.searched`, #2005).
    signedIn: false,
  };
};

const logSearchLine = (...args: Parameters<typeof ytSearchLogLine>) =>
  appLog("info", "WaveYtMusic", ytSearchLogLine(...args));

/** Logs each Songs reply under the query it was asked for, before #1915's lookup reorders it. */
const logSongs = (query: string, songs: readonly NativeYtSong[]) =>
  logSearchLine("songs", searchContext(query), songs.map(ytSongLogItem));

/**
 * Writes what YT Music answered [query] to the app log, one line per search [kind] asked
 * besides Songs, which `logSongs` writes as each reply comes (Core's `ytSearchLogLine`, #1914):
 * the country YouTube was told, as the native client reads it from the phone's language (`gl`,
 * "US" for a language with no country), and that it went signed out. Kept answers aren't
 * logged again.
 */
const logYtSearch = (
  query: string,
  kind: YtSearchKind,
  artistsOnly: boolean,
  answer: KeptYtSearch,
): void => {
  if (kind === "songs") return;
  const context = searchContext(query);
  if (answer.videos !== undefined)
    logSearchLine("videos", context, answer.videos.map(ytSongLogItem));
  logSearchLine("artists", context, answer.artists.map(ytArtistLogItem));
  if (!artistsOnly) logSearchLine("albums", context, answer.albums.map(ytAlbumLogItem));
  if (kind === "all")
    logSearchLine("communityPlaylists", context, answer.playlists.map(ytPlaylistLogItem));
};

/**
 * Answers [section]'s loading query: from this session's kept answers in the first frame when
 * it has one, else by asking YT Music once its delay passes, then keeps the whole answer.
 */
const useYtSearchAnswers = (
  section: YtSection<NativeYtSong>,
  dispatch: (event: YtSectionStep) => void,
  kind: YtSearchKind,
  search: YtSearch,
  artistsOnly: boolean,
): YtSection<NativeYtSong> => {
  // A preview belongs to this exact request, even if the same text is typed again later.
  const [preview, setPreview] = useState<{ request: typeof section; answer: typeof section }>();
  const request = section.status === "loading" ? section : null;
  const loading = request?.query ?? null;
  const delayMs = section.status === "loading" ? section.delayMs : 0;
  // A query answered this session shows its answer before the frame is drawn, with no request.
  useLayoutEffect(() => {
    if (loading === null) return;
    const kept = keptYtSearch(loading, kind);
    if (kept !== undefined) dispatch({ type: "found", query: loading, ...kept });
  }, [loading, kind, dispatch]);
  useEffect(() => {
    if (loading === null || keptYtSearch(loading, kind) !== undefined) return undefined;
    const timer = setTimeout(() => {
      let found: Extract<YtSectionStep, { type: "found" }> | null = null;
      const step = (event: YtSectionStep, provisional = false) => {
        if (provisional && request) {
          setPreview({ request, answer: stepYtSection(request, event) });
          return;
        }
        if (event.type === "found") found = event;
        dispatch(event);
      };
      void search(loading, step, artistsOnly).then((result) => {
        // The shelf joins the answer shown, if it is still this query's (Core's `stepYtSection`).
        if (Result.isSuccess(result)) {
          const { playlists } = result.success;
          if (found !== null) {
            const { songs, artists, albums, videos, single } = found;
            const answer = { songs, artists, albums, videos, single, playlists };
            keepYtSearch(loading, kind, answer);
            logYtSearch(loading, kind, artistsOnly, answer);
          }
          dispatch({ type: "playlistsFound", query: loading, playlists });
        }
        // Turned off meanwhile: the section is already hidden.
        else if (result.failure.reason !== "disabled")
          dispatch({ type: "failed", query: loading, reason: result.failure.reason });
      });
    }, delayMs);
    return () => clearTimeout(timer);
  }, [loading, request, delayMs, kind, search, artistsOnly, dispatch]);
  return preview?.request === request ? preview.answer : section;
};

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
 * dropped (Core's `stepYtSection`). A Videos search goes with the others, and
 * the official music videos Core picks from it show among the songs; a failed
 * one shows none, as a failed Community playlists search does. Off in Settings, it stays hidden,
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

  const shown = useYtSearchAnswers(
    section,
    dispatch,
    searchKind,
    songless ? searchArtistsAlbums : searchEverything,
    artistsOnly,
  );

  return [shown, on && scope === undefined ? block : null] as const;
};

/**
 * Add Songs' song-only online search. Shares the Search section's settling,
 * connectivity, answer retention and stale-query rules without asking its
 * artist, album, video or community-playlist endpoints. `searching` holds from the render that
 * brings [query] until it is answered; `block` says why nothing is asked, as Search's does.
 */
export const useYtMusicSongsSection = (
  query: string,
): {
  readonly section: YtSection<NativeYtSong>;
  readonly searching: boolean;
  readonly block: YtOnlineBlock | null;
} => {
  const on = useYtMusicEnabled();
  const isOnline = useSyncExternalStore(subscribeConnectivity, online);
  const enabled = on && isOnline;
  const [section, dispatch] = useReducer(stepYtSection<NativeYtSong>, YT_SECTION_HIDDEN);

  useEffect(
    () => dispatch({ type: "typed", query, enabled, libraryHasResults: false, always: true }),
    [query, enabled],
  );

  useYtSearchAnswers(section, dispatch, "songs", searchSongsOnly, false);

  // The section learns of a new query in an effect: until then it still stands on the last one.
  const asked = enabled ? ytSearchQuery(query) : null;
  const answered = section.status === "results" || section.status === "quiet";
  const searching = asked !== null && !(answered && section.query === asked);
  return { section, searching, block: on && !isOnline ? "offline" : null };
};
