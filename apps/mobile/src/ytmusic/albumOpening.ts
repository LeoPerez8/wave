import {
  ytAlbumOpening,
  type LibraryAlbumTrack,
  type YtArtistSection,
  type YtLibraryAlbumContext,
  type YtSong,
} from "@wave/core";

/** The app's album data boundary: local rows draw while optional work is deferred. */
export const albumOpening = <
  S extends YtSong,
  L extends LibraryAlbumTrack & { readonly id: number },
>(
  state: YtArtistSection<S>,
  context: YtLibraryAlbumContext<S, L> & {
    readonly contentReady: boolean;
    readonly settled: boolean;
    readonly online: boolean;
    readonly retryArtist?: boolean;
  },
  find: ((song: S) => L | null) | null = null,
) => {
  const work = ytAlbumOpening(state, { ...context, elsewhere: find ?? (() => null) });
  if (find !== null || work.view === null) return work;
  return { ...work, view: { ...work.view, tracks: null } };
};

/** What an album page asks again for: the artist's page or the release's (Core's `retry`). */
export type AlbumAskAgain = "artist" | "release";

/**
 * Asks again for what an album page's ask got no answer for, once the phone
 * is back: [ports]' connectivity changes while it's online and may go online
 * (`ytOnlineAllowedNow`). [pending] is the page's latest `retry`, and whether
 * the artist's ask itself failed: a page drawn offline shows the artist's
 * retry with nothing to ask again. Returns the unsubscribe.
 */
export const albumAskAgainWhenBack = (
  ports: {
    readonly subscribe: (listener: () => void) => () => void;
    readonly online: () => boolean;
    readonly allowed: () => boolean;
  },
  pending: () => { readonly retry: AlbumAskAgain | null; readonly artistFailed: boolean },
  askAgain: (what: AlbumAskAgain) => void,
): (() => void) =>
  ports.subscribe(() => {
    if (!ports.online() || !ports.allowed()) return;
    const { retry, artistFailed } = pending();
    if (retry === "release" || (retry === "artist" && artistFailed)) askAgain(retry);
  });
