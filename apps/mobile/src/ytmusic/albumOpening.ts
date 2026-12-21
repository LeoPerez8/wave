import {
  ytAlbumOpening,
  type LibraryAlbumTrack,
  type YtArtistSection,
  type YtLibraryAlbumContext,
  type YtSong,
} from "@wave/core";

type Entry<S, L> =
  | { readonly source: "library"; readonly track: L; readonly number: number | null }
  | { readonly source: "stream"; readonly song: S; readonly number: number };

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

/** Retain the initial local disc furniture when the list becomes integrated. */
export const albumJoinedItems = <
  S,
  L extends { readonly id: number; readonly discNumber?: number | null },
>(
  localLayout: readonly L[],
  entries: readonly Entry<S, L>[],
): readonly (
  | { readonly type: "disc"; readonly disc: number }
  | { readonly type: "entry"; readonly entry: Entry<S, L>; readonly index: number }
)[] => {
  const discs = new Set(localLayout.map((track) => track.discNumber ?? 1));
  const localDisc = new Map(localLayout.map((track) => [track.id, track.discNumber ?? 1]));
  const items: (
    { type: "disc"; disc: number } | { type: "entry"; entry: Entry<S, L>; index: number }
  )[] = [];
  let disc: number | null = null;
  entries.forEach((entry, index) => {
    const current = entry.source === "library" ? localDisc.get(entry.track.id) : undefined;
    if (discs.size > 1 && current !== undefined && current !== disc) {
      items.push({ type: "disc", disc: current });
      disc = current;
    }
    items.push({ type: "entry", entry, index });
  });
  return items;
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
