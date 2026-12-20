/**
 * The release lookup's reads, shared by the Follows check (`followReleasesCheck`) and the lookup
 * for any artist (`artistReleasesLookup`): an artist's releases from Deezer, and one release's
 * match on YT Music with its album's songs.
 */
import {
  deezerArtistAlbumsUrl,
  deezerArtistSearchUrl,
  deezerReleases,
  deezerReleasesNext,
  followReleaseOpening,
  followReleaseQuery,
  matchedRelease,
  resolveDeezerFollowArtist,
  type FollowRelease,
  type ReleaseAlbumRead,
  type ReleaseType,
  type YtArtistCandidate,
} from "@wave/core";
import * as Effect from "effect/Effect";

/** An Albums search's result. */
export interface YtAlbumResult {
  readonly title: string;
  readonly browseId: string;
  readonly releaseType?: ReleaseType | null;
  readonly artists: readonly string[];
}
/** The YT Music reads a release check makes. */
export interface FollowYt<E = unknown> {
  /** One Albums search. */
  readonly searchAlbums: (query: string) => Effect.Effect<readonly YtAlbumResult[], E>;
  /** An album page: its songs' video ids, with their titles, credits and durations when read. */
  readonly album: (browseId: string) => Effect.Effect<ReleaseAlbumRead, E>;
  /** Artists on YT Music named like [name], for a follow without its artist page. */
  readonly searchArtists: (name: string) => Effect.Effect<readonly YtArtistCandidate[], E>;
}

/** [Y] is what a YT Music read fails with. */
export interface ReleaseReadPorts<Y = unknown> {
  /** Whether a YT Music read failed for no connection; the round's searches stop there. */
  readonly offline?: (error: Y) => boolean;
  /** Waits for a quiet moment before each request. */
  readonly settle?: Effect.Effect<void>;
  /** Waits for a free turn before the JS that handles each answer: a network wait isn't a slice. */
  readonly answered?: Effect.Effect<void>;
  /**
   * Runs one YT Music read ([query] is what it asks for) under the device's allowance;
   * undefined when it may not run.
   */
  readonly ytTurn?: <A>(
    query: string,
    read: Effect.Effect<A | undefined, Y>,
  ) => Effect.Effect<A | undefined, Y>;
  readonly fetch?: typeof fetch;
}

/** The reads over [ports]; [allowed] and [ytAllowed] are the caller's switches, read before each. */
export const releaseReads = <Y>(
  ports: ReleaseReadPorts<Y>,
  allowed: () => boolean,
  ytAllowed: () => boolean,
) => {
  const settle = ports.settle ?? Effect.void;
  const answered = ports.answered ?? Effect.void;
  const json = (url: string) =>
    Effect.tryPromise(async (signal) => {
      const answer = await (ports.fetch ?? fetch)(url, { signal });
      if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
      return (await answer.json()) as unknown;
    }).pipe(
      Effect.timeout("20 seconds"),
      Effect.tap(() => answered),
    );
  const ytRead = <A>(query: string, read: Effect.Effect<A, Y>) =>
    Effect.gen(function* () {
      yield* settle;
      if (!ytAllowed()) return undefined;
      const guarded: Effect.Effect<A | undefined, Y> = Effect.gen(function* () {
        if (!ytAllowed()) return undefined;
        return yield* read;
      });
      const answer = yield* ports.ytTurn ? ports.ytTurn(query, guarded) : guarded;
      yield* answered;
      return answer;
    });
  /** A YT Music read; failing for no connection it gives "offline", otherwise undefined. */
  const ytAnswer = <A>(query: string, read: Effect.Effect<A, Y>) =>
    ytRead(query, read).pipe(
      Effect.catch((error) =>
        Effect.succeed(ports.offline?.(error) ? ("offline" as const) : undefined),
      ),
    );
  /**
   * [name]'s releases on Deezer, every page, keyed by [key]: [deezerId] or, without one, the
   * artist a search finds, which [found] hears first (false stops there). Null when Deezer has
   * no such artist, a page failed or the switch went off; the request's failure fails it.
   */
  const deezerArtistReleases = (
    name: string,
    key: string,
    deezerId: number | null,
    found: (id: number) => Effect.Effect<boolean>,
  ) =>
    Effect.gen(function* () {
      let id = deezerId;
      if (id === null) {
        const response = yield* json(deezerArtistSearchUrl(name));
        id = resolveDeezerFollowArtist(response, name);
        if (id === null) return { id: null, releases: null };
        if (!(yield* found(id))) return { id, releases: null };
      }
      const fresh: FollowRelease[] = [];
      let url: string | null = deezerArtistAlbumsUrl(id);
      const pages = new Set<string>();
      while (url !== null && !pages.has(url)) {
        pages.add(url);
        yield* settle;
        if (!allowed()) return { id, releases: null };
        const response: unknown = yield* json(url);
        const parsed = deezerReleases(response, key);
        if (parsed === null) return { id, releases: null };
        fresh.push(...parsed);
        url = deezerReleasesNext(response, id);
      }
      return { id, releases: fresh };
    });
  /**
   * Looks for [release] by [artist] on YT Music: the tap's match (`followReleaseOpening`) and its
   * album's songs, handed to [save] as what puts them on a kept copy of the release (its answer
   * is this one's). False for a miss, an album with no songs or a failed read; "offline" when
   * there's no connection, which ends the round.
   */
  const matchRelease = (
    yt: Pick<FollowYt<Y>, "searchAlbums" | "album">,
    release: FollowRelease,
    artist: string,
    save: (match: (kept: FollowRelease) => FollowRelease) => Effect.Effect<boolean, unknown>,
  ) =>
    Effect.gen(function* () {
      const query = followReleaseQuery(release, artist);
      const found = yield* ytAnswer(query, yt.searchAlbums(query));
      if (found === undefined || found === "offline") return found ?? false;
      const opening = followReleaseOpening(release, { ytMusic: true, found });
      if (opening.kind !== "open") return false;
      const album = yield* ytAnswer(opening.browseId, yt.album(opening.browseId));
      if (album === undefined || album === "offline") return album ?? false;
      // An album with no songs can't play: its tap would call it gone.
      if (album.tracks.length === 0 || !allowed()) return false;
      const browseId = opening.browseId;
      return yield* save((kept) => matchedRelease(kept, browseId, album));
    }).pipe(Effect.orElseSucceed(() => false as const));
  return { settle, ytAnswer, deezerArtistReleases, matchRelease };
};
