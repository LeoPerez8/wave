import {
  currentEntry,
  joinArtists,
  librarySearchSong,
  lookUpSongVideo,
  lookUpSpotifyTrack,
  MOTION_MS,
  parseTrackId,
  readSnapshotSongVideoId,
  SONG_LINKS_LOADING,
  type ArtworkPalette,
  type SongLinkLookup,
  type SongLinkSearch,
  type SongLinkSpotify,
  type SongLinksState,
  type UnsearchedSong,
  ytTrackId,
} from "@wave/core";
import * as Effect from "effect/Effect";
import { useSyncExternalStore } from "react";

import { artworkUri } from "@wave/client/artworkUri";
import { makeExternalStore } from "@wave/client/externalStore";
import { LibraryStore } from "@/library/LibraryStore";
import { type SongRow } from "@wave/client";
import { appRuntime } from "@/library/runtime";
import { appLog } from "@/log/appLog";
import { endFlight, flights, returnFlight, startFlight } from "@/motion/flight";
import { partsToShare, SHARE_FLIGHT } from "@/nowPlaying/playerCarry";
import { playbackState } from "@/playback/Player";
import { queueState } from "@/playback/Queue";
import { cacheStreamedCover } from "@/playback/queueTracks";
import { spotifySignedIn } from "@/settings/spotifyAccount";
import { ytMusicEnabled } from "@/settings/ytMusic";
import { askSpotifyAccount } from "@/spotify/askSpotify";
import { searchRecordingInTurn } from "@/ytmusic/askYtMusic";
import { YtMusic } from "@/ytmusic/YtMusic";

import { CARRY_WINDOW } from "./shareArrival";

const LOG_TAG = "SongShare";

/** What a song's card shows (docs/spec.md, "Sharing a song"). */
export interface SongShareContent {
  readonly title: string;
  readonly album?: string | null | undefined;
  readonly videoId?: string | undefined;
  readonly artist: string;
  /** URI of the cover (a file, or YouTube's address until it's cached); absent without artwork. */
  readonly artworkUri: string | undefined;
  /** The cover's palette, which the card and the story's gradient take; null without one (yet). */
  readonly palette: ArtworkPalette | null;
  /**
   * Where the song's links stand (Copy Link, Spotify, YT Music); null with YT
   * Music off, which hides the link options and asks nothing.
   */
  readonly links: SongLinksState | null;
}

/** The song whose share sheet is open, or null. */
const shared = makeExternalStore<SongShareContent | null>(null);

const playingTrackId = (): string | undefined => currentEntry(queueState.get())?.trackId;

const playingLibraryId = (): number | undefined => {
  const track = parseTrackId(playingTrackId() ?? "");
  return track?.kind === "library" ? track.id : undefined;
};

/** Which sheet is open: what arrives for an earlier one is dropped. */
let opened = 0;

/** One YouTube Music Songs search for a song without a video id, in the search allowance (as Share). */
const searchForLinks: SongLinkSearch = async (song) =>
  (await searchRecordingInTurn("share", song)) ?? { ok: false, reason: "failed" };

/** The signed-in Spotify account: its saved session, and its own search (as sharing a playlist). */
const spotifyForLinks: SongLinkSpotify = {
  signedIn: spotifySignedIn,
  search: (term) => askSpotifyAccount((spotify) => spotify.searchTracks(term)),
};

/** [lookUp]'s answer, a lookup that threw counting as a failure. */
const settled = <S>(what: string, lookUp: Promise<S>): Promise<S | { status: "failed" }> =>
  lookUp.catch((error: unknown) => {
    appLog("warn", LOG_TAG, `Couldn't look up the song's ${what}: ${String(error)}`);
    return { status: "failed" } as const;
  });

/**
 * Opens the song share sheet on [content]. [later], when given, finishes it
 * (the cover's palette, the cover cached on the phone), and [links] looks up
 * the song's links while YT Music is on: its video id, for Copy Link and YT
 * Music (Core's `lookUpSongVideo`), and apart from it its Spotify track
 * (`lookUpSpotifyTrack`). The sheet shows what it has meanwhile and takes
 * each answer if it's still open on that song. [playing]: it's the song Now Playing shows, whose
 * cover, title and artist then fly from the player to the card.
 */
const openSongShare = (
  content: Omit<SongShareContent, "links">,
  playing: boolean,
  later?: Promise<Partial<SongShareContent>>,
  links?: () => Promise<SongLinkLookup>,
): void => {
  const song = playing ? playbackState.get().item?.id : undefined;
  const parts = song === undefined ? null : partsToShare(CARRY_WINDOW, song);
  if (parts !== null)
    startFlight(SHARE_FLIGHT, {
      ms: MOTION_MS.coverToShare,
      parts,
      onEnd: (at) => {
        if (at === "from") closeSongShare();
      },
    });
  const sheet = ++opened;
  const withLinks = ytMusicEnabled() && links !== undefined;
  shared.set({ ...content, links: withLinks ? SONG_LINKS_LOADING : null });
  const take = (more: Partial<SongShareContent>): void => {
    const now = shared.get();
    if (sheet === opened && now !== null) shared.set({ ...now, ...more });
  };
  later
    ?.then(take)
    .catch((error: unknown) =>
      appLog("warn", LOG_TAG, `Couldn't read the cover: ${String(error)}`),
    );
  if (!withLinks) return;
  const found = links();
  // Each destination's answer lands on its own: Spotify doesn't wait for the video, or fail it.
  /** Looks up the song's [what] with [find] and takes the answer as its [key] links. */
  const lookUp = <K extends keyof SongLinksState>(
    key: K,
    what: string,
    find: (found: SongLinkLookup) => Promise<SongLinksState[K]>,
  ): void => {
    void settled(what, found.then(find)).then((state) => {
      if (state.status !== "found") appLog("info", LOG_TAG, `No ${key} link: ${state.status}`);
      take({ links: { ...(shared.get()?.links ?? SONG_LINKS_LOADING), [key]: state } });
    });
  };
  lookUp("video", "video", (found) => lookUpSongVideo(found, searchForLinks));
  lookUp("spotify", "Spotify track", (found) => lookUpSpotifyTrack(found.search, spotifyForLinks));
};

export const closeSongShare = (): void => {
  opened += 1;
  shared.set(null);
};

/** Close and Back: the card gives the player its cover back, or fades when it can't. */
export const leaveSongShare = (): void => {
  if (!returnFlight(SHARE_FLIGHT)) closeSongShare();
};

/**
 * Before the card is drawn into an image: what still flies to it lands now, so it is drawn whole.
 * False while the sheet closes, which waits for its flight home.
 */
export const landSongShare = async (): Promise<boolean> => {
  const flight = flights.get().get(SHARE_FLIGHT);
  if (flight?.towards === "from") return false;
  if (flight?.stage === "flying") {
    endFlight(SHARE_FLIGHT);
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  }
  return true;
};

export const useSongShare = (): SongShareContent | null =>
  useSyncExternalStore(shared.subscribe, shared.get);

/** Visibility only: covered screens do not render again as links or artwork arrive. */
export const useSongShareShown = (): boolean =>
  useSyncExternalStore(shared.subscribe, () => shared.get() !== null);

/**
 * The links lookup of the Library song [id]: by the video id it was
 * downloaded from, else a search for its title and artist (Core's
 * `librarySearchSong`); nothing to search for a song no longer indexed.
 */
const librarySongLinks = (id: number) => (): Promise<SongLinkLookup> =>
  appRuntime.runPromise(
    Effect.gen(function* () {
      const store = yield* LibraryStore;
      const [song] = yield* store.songsWithIds([id]);
      const videoIds = yield* store.videoIds([id]);
      return {
        videoId: videoIds.get(id) ?? null,
        search: song === undefined ? null : librarySearchSong(song),
      };
    }),
  );

/**
 * Shares a Library song: its cover, and its palette as the Library keeps it.
 * Its links go by the video id it was downloaded from, else a search for its
 * title and artist.
 */
export const shareLibrarySong = (song: SongRow): void =>
  openSongShare(
    {
      title: song.title,
      artist: song.artist,
      album: song.album,
      artworkUri: artworkUri(song, "original"),
      palette: null,
    },
    playingLibraryId() === song.id,
    appRuntime.runPromise(
      Effect.gen(function* () {
        const store = yield* LibraryStore;
        const details = yield* store.trackDetails(song.id);
        return { palette: details?.palette ?? null };
      }),
    ),
    librarySongLinks(song.id),
  );

/**
 * A song YouTube Music has (streamed, with its video id), or a playlist's
 * unsearched entry (searched for its links), as its share sheet needs it.
 */
export type StreamedShareSong = UnsearchedSong & { readonly videoId?: string };

/** The links lookup of streamed [song]: by its video id, else a search for its title and artists. */
const streamedSongLinks =
  ({ videoId, title, artists, album, durationMs }: StreamedShareSong) =>
  (): Promise<SongLinkLookup> =>
    Promise.resolve({
      videoId: videoId && readSnapshotSongVideoId(videoId) === null ? videoId : null,
      search: { title, artists, album, durationMs },
    });

/**
 * Shares a song that isn't a Library file: YouTube's cover, cached on the
 * phone as playback caches it, which gives its palette too. Its links go by
 * its video id, else (an unsearched entry) a search for its title and
 * artists. With YT Music off the card can still show a local cover, without links.
 */
export const shareStreamedSong = (song: StreamedShareSong): void => {
  const local = song.artworkUrl != null && /^(?:file|content):/i.test(song.artworkUrl);
  const url = ytMusicEnabled() || local ? song.artworkUrl : null;
  openSongShare(
    {
      title: song.title,
      artist: joinArtists(song.artists),
      videoId: song.videoId,
      album: song.album,
      artworkUri: url ?? undefined,
      palette: null,
    },
    song.videoId !== undefined && playingTrackId() === ytTrackId(song.videoId),
    url === null || local
      ? undefined
      : appRuntime.runPromise(
          Effect.gen(function* () {
            const ytMusic = yield* YtMusic;
            const artwork = yield* cacheStreamedCover(url, ytMusic.cacheArtwork);
            return {
              artworkUri: artworkUri({ artworkPath: artwork.path }, "original"),
              palette: artwork.palette,
            };
          }),
        ),
    streamedSongLinks(song),
  );
};

/**
 * Shares what Now Playing plays, as it shows it ([content]: its cover and
 * palette), with the song's links as its menu's Share looks them up: a
 * Library track ([trackId]) by its id, a streamed song ([ytSong], the
 * queue's) by its video id.
 */
export const shareNowPlaying = (
  content: Omit<SongShareContent, "links">,
  trackId: string | null,
  ytSong: StreamedShareSong | null,
): void => {
  const track = trackId === null ? null : parseTrackId(trackId);
  openSongShare(
    { ...content, videoId: ytSong?.videoId, album: ytSong?.album ?? content.album },
    true,
    undefined,
    track?.kind === "library"
      ? librarySongLinks(track.id)
      : ytSong === null
        ? undefined
        : streamedSongLinks(ytSong),
  );
};
