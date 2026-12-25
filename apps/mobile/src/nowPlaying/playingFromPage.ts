import {
  isMadeForYouId,
  isPlayingFromPage,
  madeForYouName,
  playingFrom,
  type Catalogue,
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

/** The name alone of a Library playlist, artist or genre, read by id. */
const nameOf = (kind: "playlist" | "artist" | "genre", id: number): LibraryQuery<string | null> =>
  libraryQuery(
    `nameOf:${kind}:${id}`,
    kind === "playlist" ? { playlists: [id] } : { tracks: true },
    // oxlint-disable-next-line react/rules-of-hooks -- Effect Service.use resolves a service; it is not a React Hook.
    LibraryStore.use((store) => store.nameOf(kind, id)),
  );

/** How a page is named, with what is in memory or a read by id, and opened. */
interface PageLink {
  readonly name: string | null | LibraryQuery<string | null>;
  readonly open: (name: string) => void;
}

const pageLink = (page: PlayingFromPage, strings: Catalogue): PageLink => {
  switch (page.kind) {
    case "playlist":
      return { name: nameOf("playlist", page.id), open: () => openPlaylist(page.id) };
    case "artist":
      return { name: nameOf("artist", page.id), open: () => openArtist(page.id) };
    case "genre":
      return { name: nameOf("genre", page.id), open: () => openGenre(page.id) };
    case "favorites":
      return { name: strings.tabs.favorites, open: () => router.push("/library/favorites") };
    case "smart": {
      const { id } = page;
      return isMadeForYouId(id)
        ? { name: madeForYouName(id, strings), open: () => openSmartPlaylist(id) }
        : { name: null, open: () => undefined };
    }
    case "ytPlaylist":
      return {
        name: libraryQuery(
          `nameOf:ytPlaylist:${page.id}`,
          {},
          Effect.sync(() => keptYtPlaylistHead(page.id)?.title ?? null),
        ),
        open: (title) =>
          openYtPlaylist(
            page.id,
            keptYtPlaylistHead(page.id) ?? { title, line: "", artworkUrl: null },
            { read: false },
          ),
      };
    case "ytArtist":
      return {
        name: libraryQuery(`nameOf:ytArtist:${page.id}`, {}, ytArtistName(page.id)),
        open: (name) => openYtArtist(page.id, name),
      };
    case "ytArtistNamed":
      return { name: page.id, open: () => openYtArtistNamed(page.id) };
    case "discoverMix":
      // Its title follows the saved mixes: `useDiscoverMixTitle`.
      return { name: null, open: () => openDiscoverMix(page.id) };
  }
};

/** Whether the screen under Now Playing is [page] already. */
const isHere = (page: PlayingFromPage): boolean => {
  const { pathname, params } = currentRouteNow();
  return page.kind === "ytArtistNamed"
    ? ytArtistPageHere(pathname, params) === page.id
    : isPlayingFromPage(page, pathname);
};

/**
 * [page]'s name as its page says it, and the tap on it: closes Now Playing onto the page, or alone
 * over it already. Null until the name is known, and once the page is gone.
 */
export const usePlayingFromLink = (
  page: PlayingFromPage | null,
): { readonly name: string; readonly open: () => void } | null => {
  const { strings } = useLocalisation();
  const link = useMemo(() => (page === null ? null : pageLink(page, strings)), [page, strings]);
  const said = link?.name ?? null;
  const read = useLibraryQuery<string | null>(typeof said === "string" ? null : said, null);
  const mix = useDiscoverMixTitle(page?.kind === "discoverMix" ? page.id : null);
  const name = mix ?? (typeof said === "string" ? said : read);
  if (page === null || link === null || name === null) return null;
  return {
    name,
    open: () => {
      if (isHere(page)) closeNowPlaying();
      else closeNowPlayingForLink(() => link.open(name));
    },
  };
};
