import {
  detailPath,
  isDetailPath,
  recapId,
  type DetailScreen,
  type RecapPeriod,
  type StatsPeriod,
  type StatsRanking,
} from "@wave/core";
import {
  useGlobalSearchParams,
  useLocalSearchParams,
  usePathname,
  useSegments,
  type Href,
} from "expo-router";
import { router } from "@/lib/timingRouter";
import { useInsertionEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";

import { showInteractionRoute } from "@/lib/interactionCounts";
import { activeTiming, continueTiming, timingCommitting, timingRouteCommitted } from "@/lib/timing";
import { makeExternalStore } from "@wave/client/externalStore";
import { noteScreen } from "@/log/appLog";
import { artistPageSubject } from "@/catalog/artistHero";
import { landOnOpenPage, withFlight } from "@/motion/pageFlight";
import { albumPageSubject, PLAYING_ALBUM } from "@/nowPlaying/albumFlight";
import { genrePageSubject } from "@/catalog/genrePage";
import { playlistPageSubject } from "@/catalog/playlistPageSubject";
import { prefetchOnRest } from "@/lib/prefetchOnRest";
import { revealNowPlayingLink } from "@/nowPlaying/sheet";

import type { AlbumRow, ArtistRow, GenreRow, PlaylistRow } from "@wave/client";
import type { ListeningHistoryMonth } from "@wave/client/db/listeningHistory";
import type { DetailedSong } from "@wave/client/songDetails";

/** The route showing: its path and its params (the global ones, every segment's). */
export interface CurrentRoute {
  readonly pathname: string;
  readonly params: Readonly<Record<string, string | string[] | undefined>>;
}

/**
 * The route showing, for opening screens from outside React and for
 * components that follow it (`useCurrentRoute`). expo-router's own hooks read
 * a context that changes on every navigation, so each caller renders again on
 * every push, pop and tab switch; this store lets an always-mounted component
 * pick the part it needs, or stop following while it's hidden.
 */
const currentRoute = makeExternalStore<CurrentRoute>({ pathname: "/", params: {} });

/**
 * Keeps the current route's store up to date. Rendered once, by the root
 * layout: it renders nothing, so following the route renders only it. It
 * writes before the frame is drawn, so followers draw the new route with it.
 */
export function FollowCurrentRoute(): null {
  const pathname = usePathname();
  const params = useGlobalSearchParams();
  const segments = useSegments();
  useLayoutEffect(() => currentRoute.set({ pathname, params }), [pathname, params]);
  // The new route's first frame on screen is the first the UI thread begins after this (#1569).
  useInsertionEffect(timingCommitting, [pathname]);
  // The interactions Wave counts say which screen they were on, by its route's pattern (#2786).
  useLayoutEffect(() => showInteractionRoute(segments), [segments]);
  // The app log's freezes say which screen was showing.
  useLayoutEffect(() => {
    noteScreen(pathname);
    timingRouteCommitted(pathname);
  }, [pathname]);
  return null;
}

const idle = () => () => {};

/**
 * [select]ed from the route showing (return a primitive or a stable value).
 * The caller renders again when the selection changes, and only while
 * [active]: inactive, the selection is read when it renders for another
 * reason (Now Playing reads it as it opens, not on every navigation under it).
 */
export const useCurrentRoute = <A>(select: (route: CurrentRoute) => A, active = true): A =>
  useSyncExternalStore(active ? currentRoute.subscribe : idle, () => select(currentRoute.get()));

const pathOf = (route: CurrentRoute): string => route.pathname;

/** The path showing now, unfollowed: for what runs outside a render (a swipe). */
export const currentPath = (): string => currentRoute.get().pathname;

/** Hears the route showing change, outside React; returns how to stop. */
export const subscribeCurrentRoute = (listener: () => void): (() => void) =>
  currentRoute.subscribe(listener);

/** The route showing now, unfollowed: for what a row reads as it renders and a swipe reads as it runs. */
export const currentRouteNow = (): CurrentRoute => currentRoute.get();

/** The path showing, followed while [active] (`useCurrentRoute`). */
export const useCurrentPath = (active = true): string => useCurrentRoute(pathOf, active);

/** The row a list shows for each detail screen's item. */
interface DetailRows {
  readonly album: AlbumRow;
  readonly artist: ArtistRow;
  readonly genre: GenreRow;
  readonly playlist: PlaylistRow;
}

/** The row of the item last opened from a list that had it, for its screen's first frame. */
let opening: { readonly screen: DetailScreen; readonly row: { readonly id: number } } | undefined;

/** Detail screen [id]'s href, from the route showing (Core's `detailPath`). */
const detailHref = (screen: DetailScreen, id: number, query: string): string =>
  `${detailPath(currentRoute.get().pathname, screen, id)}${query}`;

/** What a detail screen reads as it mounts: the row the list showed, if any ([known]). */
const noteOpening = <S extends DetailScreen>(
  screen: S,
  known: DetailRows[S] | null | undefined,
): void => {
  opening = known === undefined || known === null ? undefined : { screen, row: known };
};

/**
 * Pushes [href], or nothing when its page is [underneath] already: a link from Now Playing to it
 * only uncovers it, rather than stacking it again (#2894).
 */
export const pushOrUncover = (href: Href, underneath: boolean): void => {
  if (underneath) revealNowPlayingLink(activeTiming()?.id);
  else router.push(href);
};

/**
 * Opens a detail screen (ids are DB integer ids): inside the section tab it's
 * opened from, on the Library stack otherwise (Core's `detailPath`). Given
 * the row the tapped list shows ([known]), the screen draws its header from it
 * on its first frame instead of waiting for its whole query (`useKnownRow`).
 */
const open = <S extends DetailScreen>(
  screen: S,
  id: number,
  known?: DetailRows[S] | null,
  query = "",
  again = false,
): void => {
  if (screen === "album" && /\/artist\//.test(currentRoute.get().pathname)) {
    continueTiming("albumLink", detailPath(currentRoute.get().pathname, screen, id));
  }
  noteOpening(screen, known);
  pushOrUncover(
    detailHref(screen, id, query) as Href,
    !again && isDetailPath(currentPath(), screen, id),
  );
};

/**
 * Builds the detail screen [open] would push, while the finger rests on its tile or row
 * (`prefetchOnRest`, #1603): the tap's push then adopts it. Returns its undo, for a scroll that
 * takes the touch.
 */
const prefetchDetail = <S extends DetailScreen>(
  screen: S,
  id: number,
  known?: DetailRows[S] | null,
  query = "",
): (() => void) => prefetchOnRest(detailHref(screen, id, query), () => noteOpening(screen, known));

/**
 * How an album or artist was opened: integrated, for an album from an
 * integrated view (Search showing YT Music, an integrated artist page), for
 * an artist from a streamed song.
 */
export interface DetailOpening {
  readonly integrated: boolean;
  /** Opens it over itself when it's the page showing, for a tap that nothing else would answer. */
  readonly again?: boolean | undefined;
}

/** The route param an integrated opening adds (read back by `useOpenedIntegrated`). */
const integratedQuery = (from: DetailOpening | undefined): string =>
  from?.integrated === true ? "?integrated=1" : "";

/**
 * Opens a Library album. Opened from an integrated view ([from]), it reads
 * its release on YouTube Music on its own (Core's `ytLibraryAlbumView`);
 * otherwise it opens on Library and waits for Online to be picked.
 */
export const openAlbum = (id: number, known?: AlbumRow | null, from?: DetailOpening): void => {
  const query = integratedQuery(from);
  // Open already under Now Playing: the player lands on it as it is uncovered.
  const uncovers = from?.again !== true && isDetailPath(currentPath(), "album", id);
  if (uncovers) landOnOpenPage(PLAYING_ALBUM, albumPageSubject("album", id));
  open("album", id, known, uncovers ? query : withFlight(query, PLAYING_ALBUM), from?.again);
};

/**
 * Opens a Library artist. Opened integrated ([from], from a streamed song's
 * artist), their page asks YouTube Music on its own when nothing stands for
 * them (Core's `ytArtistSectionAsks`); otherwise it opens on Library and waits
 * for Online to be picked.
 */
export const openArtist = (id: number, known?: ArtistRow | null, from?: DetailOpening): void =>
  open("artist", id, known, withFlight(integratedQuery(from), artistPageSubject(id)));
export const openGenre = (id: number, known?: GenreRow | null): void =>
  open("genre", id, known, withFlight("", genrePageSubject(id)));
export const openPlaylist = (id: number, known?: PlaylistRow | null): void =>
  open("playlist", id, known, withFlight("", playlistPageSubject(id)));

/** The playlist [id] in place of the screen showing: an accepted invite's preview becomes it. */
export const replaceWithPlaylist = (id: number): void => {
  noteOpening("playlist", null);
  router.replace(detailHref("playlist", id, "") as Href);
};

/** The Library album [id] in place of the screen showing: a YouTube Music album page becomes it. */
export const replaceWithAlbum = (id: number, known: AlbumRow, from: DetailOpening): void => {
  noteOpening("album", known);
  router.replace(detailHref("album", id, integratedQuery(from)) as Href);
};

/** `openAlbum`'s screen, built while the finger rests on its tile (`prefetchDetail`). */
export const prefetchAlbum = (id: number, known?: AlbumRow | null, from?: DetailOpening) =>
  prefetchDetail("album", id, known, integratedQuery(from));

/** Push the current artist's Songs child on the same stack, preserving the lookup mode. */
export const openArtistSongs = (): void => {
  const { pathname, params } = currentRoute.get();
  const query: string[] = [];
  for (const key of ["integrated", "name", "offline"]) {
    const value = params[key];
    if (typeof value === "string") query.push(`${key}=${encodeURIComponent(value)}`);
  }
  const search = query.join("&");
  router.push(`${pathname}/songs${search ? "?" + search : ""}` as Href);
};

/** Whether the album or artist screen was opened integrated (`openAlbum`'s, `openArtist`'s [from]). */
export const useOpenedIntegrated = (): boolean =>
  useLocalSearchParams<{ integrated?: string }>().integrated === "1";

/**
 * What the list or link knew about the item a detail screen shows when it was
 * tapped (`open*(id, row)`; links read theirs ahead with `useLinkRows`), read
 * once as the screen mounts; undefined when it wasn't known yet.
 */
export const useKnownRow = <S extends DetailScreen>(
  screen: S,
  id: number,
): DetailRows[S] | undefined => {
  const [known] = useState(() =>
    opening?.screen === screen && opening.row.id === id
      ? (opening.row as DetailRows[S])
      : undefined,
  );
  return known;
};

/** Stats, on [period] or the one it opens on; a Library stack screen so the mini player stays. */
const statsHref = "/library/stats" as const;
export const openStats = (period?: StatsPeriod): void => {
  const query = period === undefined ? "" : `?period=${period}`;
  router.push(`${statsHref}${withFlight(query, STATS_SUBJECT)}` as typeof statsHref);
};
/** What the flight from Home's week is called (`motion/pageFlight.ts`). */
export const STATS_SUBJECT = "stats";

/** Stats › Songs. Not `/songs`, which is the song ranking's See all. */
const statsSongsHref = "/library/stats/song-lists" as const;
export const openStatsSongs = (): void => router.push(statsSongsHref);

/** Stats' Time listened and Genres pages, on the period selected on Stats (Core's `statsPeriodRoute`). */
export const openStatsTimeListened = (period: StatsPeriod): void =>
  router.push(`/library/stats/time-listened?period=${period}`);
export const openStatsGenres = (period: StatsPeriod): void =>
  router.push(`/library/stats/genres?period=${period}`);

/** Stats' Habits page. */
export const openStatsHabits = (): void => router.push("/library/stats/habits");

/** Most played on one of its rankings, for the period selected on Stats (read back with Core's `statsSeeAll`). */
const statsSeeAllHref = (ranking: StatsRanking, period: StatsPeriod) =>
  `/library/stats/${ranking}?period=${period}` as const;
export const openStatsSeeAll = (ranking: StatsRanking, period: StatsPeriod): void =>
  router.push(statsSeeAllHref(ranking, period));

/** Stats' Discovery page. */
export const openStatsDiscovery = (): void => router.push("/library/stats/discovery");

/** Stats' Taste and Library page, its songs never played, and a decade's, by its first year. */
export const openStatsTaste = (): void => router.push("/library/stats/taste");
export const openStatsNeverPlayed = (): void => router.push("/library/stats/never-played");
/** [songs] is how many it lists, for their places before they are read. */
export const openStatsDecade = (decade: number, songs: number): void =>
  router.push(
    `/library/stats/decade/${decade}${withFlight(`?songs=${songs}`, statsDecadeSubject(decade))}` as `/library/stats/decade/${number}`,
  );
/** What the flight from a decade's bar to its page is called. */
export const statsDecadeSubject = (decade: number): string => `stats-decade:${decade}`;

/** A song as its stats page is opened: how its plays are found, and its names for the first frame. */
export interface StatsOfSong {
  readonly detailed: DetailedSong;
  readonly title: string;
  readonly artist: string;
}
/** A song's stats page (read back with `readStatsOfSong`). */
export const openSongStats = (song: StatsOfSong): void =>
  router.push({ pathname: "/library/stats/song", params: { song: JSON.stringify(song) } });
export const readStatsOfSong = (param: string): StatsOfSong => JSON.parse(param) as StatsOfSong;

/** Listening History, opened at the play [id] (Go to this moment). */
export const openHistoryAt = (id: number): void =>
  router.push(
    `/settings/history${withFlight(`?at=${id}`, historySubject(id))}` as "/settings/history",
  );
/** What the flight from a day to its play [id] in Listening History is called. */
export const historySubject = (id: number): string => `history:${id}`;

/** Changes the visible History month without adding another History screen to Back's stack. */
export const openHistoryMonthAt = ({ start, latestPlayId }: ListeningHistoryMonth): void =>
  router.replace({
    pathname: "/settings/history",
    params: { at: String(latestPlayId), month: String(start) },
  });

/** A genre family's page, for the period selected on Stats (read back with Core's `statsGenreRoute`). */
export const openStatsGenre = (family: string, period: StatsPeriod): void =>
  router.push(
    `/library/stats/genre/${encodeURIComponent(family)}${withFlight(`?period=${period}`, statsGenreSubject(family))}`,
  );
/** What a flight to a genre family's page is called (`motion/pageFlight.ts`). */
export const statsGenreSubject = (family: string): string => `stats-genre:${family}`;

/** A Recap's stories, full screen over everything (read back with Core's `parseRecapId`). */
const recapHref = (period: RecapPeriod) => `/recap/${recapId(period)}` as const;
export const openRecap = (period: RecapPeriod): void =>
  router.push(
    `${recapHref(period)}${withFlight("", recapSubject(period))}` as ReturnType<typeof recapHref>,
  );
/** What the flight from a Recap's card is called. */
export const recapSubject = (period: RecapPeriod): string => `recap:${recapId(period)}`;

/** Parses a route's `[id]` param; NaN-safe (an unknown id shows the "gone" state). */
export const parseId = (param: string | string[] | undefined): number => {
  const id = Number(Array.isArray(param) ? param[0] : param);
  return Number.isInteger(id) ? id : -1;
};
