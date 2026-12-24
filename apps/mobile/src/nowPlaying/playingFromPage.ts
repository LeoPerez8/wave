import {
  isMadeForYouId,
  isPlayingFromPage,
  madeForYouName,
  playingFrom,
  type PlayingFrom,
  type PlayingFromPage,
} from "@wave/core";
import { subscribeAll } from "@wave/client/externalStore";
import * as Effect from "effect/Effect";
import { useMemo } from "react";

import { useDiscoverMixTitle } from "@/home/discoverMixes";
import { LibraryStore } from "@/library/LibraryStore";
import { currentRouteNow, openArtist, openGenre, openPlaylist } from "@/library/routes";
import { libraryQuery, useLibraryQuery, type LibraryQuery } from "@/library/sharedQueries";
import { router } from "@/lib/timingRouter";
import { useLocalisation } from "@/localisation/localisation";
import { openSmartPlaylist } from "@/madeForYou/routes";
import { magicSession } from "@/playback/magicSessionStore";
import { queueState } from "@/playback/Queue";
import { keptYtArtist } from "@/ytmusic/knownYtArtists";
import {
  openDiscoverMix,
  openYtArtist,
  openYtArtistNamed,
  openYtPlaylist,
  ytArtistPageHere,
} from "@/ytmusic/routes";
import { keptYtPlaylistHead } from "@/ytmusic/ytPlaylistHeads";

import { useFollowWhileShown } from "./closedFollow";
import { closeNowPlaying, closeNowPlayingForLink } from "./sheet";

let last: PlayingFrom | null = null;

const pageOf = (from: PlayingFrom | null): PlayingFromPage | null =>
  from?.kind === "page" ? from.page : null;

/** What the song plays from now: the same value from one song of a list to the next, so nothing renders. */
const playingFromNow = (): PlayingFrom | null => {
  const now = playingFrom(queueState.get(), magicSession.get());
  const [was, is] = [pageOf(last), pageOf(now)];
  if (last?.kind !== now?.kind || was?.kind !== is?.kind || was?.id !== is?.id) last = now;
  return last;
};

const subscribe = subscribeAll(queueState, magicSession);

/** What the playing song plays from (Core's `playingFrom`), followed as the closed player is. */
export const usePlayingFrom = (shown: boolean): PlayingFrom | null =>
  useFollowWhileShown(subscribe, playingFromNow, shown);

/** A YouTube Music artist's name, as their page was read: from memory, else what was saved. */
const ytArtistName = (browseId: string) => {
  const key = `yt:${browseId}`;
  const kept = keptYtArtist(key);
  // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
  const saved = LibraryStore.use((store) =>
    kept === undefined ? store.ytArtist(key) : Effect.succeed(kept),
  );
  return Effect.map(saved, (found) => (found?.outcome === "found" ? found.page.name : null));
};

/** The read by id behind [page]'s name; null for one whose name is in memory. */
const nameQuery = (page: PlayingFromPage | null): LibraryQuery<string | null> | null => {
  switch (page?.kind) {
    case "playlist":
    case "artist":
    case "genre": {
      const { kind } = page;
      const id = Number(page.id);
      return libraryQuery(
        `nameOf:${kind}:${id}`,
        kind === "playlist" ? { playlists: [id] } : { tracks: true },
        // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
        LibraryStore.use((store) => store.nameOf(kind, id)),
      );
    }
    case "ytArtist":
      return libraryQuery(`nameOf:ytArtist:${page.id}`, {}, ytArtistName(page.id));
    case "ytPlaylist":
      return libraryQuery(
        `nameOf:ytPlaylist:${page.id}`,
        {},
        Effect.sync(() => keptYtPlaylistHead(page.id)?.title ?? null),
      );
    default:
      return null;
  }
};

/** [page]'s name as its page says it; null until it's known, and once the page is gone. */
export const usePlayingFromName = (page: PlayingFromPage | null): string | null => {
  const { strings } = useLocalisation();
  const query = useMemo(() => nameQuery(page), [page]);
  const read = useLibraryQuery<string | null>(query, null);
  const mix = useDiscoverMixTitle(page?.kind === "discoverMix" ? page.id : null);
  switch (page?.kind) {
    case "favorites":
      return strings.tabs.favorites;
    case "smart":
      return isMadeForYouId(page.id) ? madeForYouName(page.id, strings) : null;
    case "ytArtistNamed":
      return page.id;
    case "discoverMix":
      return mix;
    default:
      return read;
  }
};

const open = (page: PlayingFromPage, name: string): void => {
  switch (page.kind) {
    case "playlist":
      return openPlaylist(Number(page.id));
    case "artist":
      return openArtist(Number(page.id));
    case "genre":
      return openGenre(Number(page.id));
    case "favorites":
      return router.push("/library/favorites");
    case "smart":
      return isMadeForYouId(page.id) ? openSmartPlaylist(page.id) : undefined;
    case "ytPlaylist":
      return openYtPlaylist(
        page.id,
        keptYtPlaylistHead(page.id) ?? { title: name, line: "", artworkUrl: null },
        { read: false },
      );
    case "ytArtist":
      return openYtArtist(page.id, name);
    case "ytArtistNamed":
      return openYtArtistNamed(page.id);
    case "discoverMix":
      return openDiscoverMix(page.id);
  }
};

/** Closes Now Playing onto [page], named [name]: over the screen it is already, or opening it. */
export const openPlayingFrom = (page: PlayingFromPage, name: string): void => {
  const { pathname, params } = currentRouteNow();
  const here =
    page.kind === "ytArtistNamed"
      ? ytArtistPageHere(pathname, params) === page.id
      : isPlayingFromPage(page, pathname);
  if (here) closeNowPlaying();
  else closeNowPlayingForLink(() => open(page, name));
};
