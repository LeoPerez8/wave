/**
 * The release lookup for any artist: New releases for you asks it about the artists the owner
 * plays most, followed or not. It reads Deezer and YT Music as the Follows check does
 * (`releaseReads`), keeping what it finds for an artist not followed in the same kept releases on
 * the phone, unsynced, so a follow made later starts from it.
 */
import {
  artistReleasesDue,
  artistReleasesKept,
  artistReleasesToSearch,
  followArtistKey,
  recentArtistReleases,
  type FollowRelease,
} from "@wave/core";
import * as Effect from "effect/Effect";
import type { FollowStore } from "./followStore.ts";
import { releaseReads, type FollowYt, type ReleaseReadPorts } from "./releaseReads.ts";

/** [Y] is what a YT Music read fails with. */
export interface ArtistReleasesPorts<Y = unknown> extends ReleaseReadPorts<Y> {
  /** YT Music's switch, read again before each read. */
  readonly ytEnabled: () => boolean;
}

/** One asked artist's recent releases (`recentArtistReleases`), with what the Library has. */
export interface ArtistReleases {
  /** Its follow key (`followArtistKey`). */
  readonly key: string;
  readonly name: string;
  /** Whether it's followed: its releases are the Follows check's, never asked for here. */
  readonly followed: boolean;
  /**
   * Newest first, hidden ones left out. `libraryAlbumId` names a Library album that has it; a
   * release matched on YT Music has its `browseId` and its album's `songs`.
   */
  readonly releases: readonly FollowRelease[];
}

export type ArtistReleaseStore<E> = Pick<
  FollowStore<E>,
  | "listFollows"
  | "artistReleases"
  | "followReleaseCache"
  | "saveFollowReleases"
  | "followReleaseListening"
> & {
  readonly releaseDeezerIds: Effect.Effect<ReadonlyMap<string, number>, E>;
};

/**
 * The lookup over [ports]: for each of [artists], once per follow key, their releases. An artist
 * not followed whose releases are due (`artistReleasesDue`, 24 hours) has them read from Deezer
 * (its id searched only the first time); a failed read keeps what was there. Then, with YT Music
 * on, each recent release the Library lacks and nothing matched (`artistReleasesToSearch`) is
 * searched, newest first, one at a time through [ports]' `ytTurn`; a miss is searched again the
 * next time, and no connection ends the round. A followed artist costs no request: the Follows
 * check reads and matches theirs.
 */
export const artistReleasesLookup = <Y = unknown>(ports: ArtistReleasesPorts<Y>) => {
  const ytAllowed = () => ports.ytEnabled();
  const { settle, deezerArtistReleases, matchRelease } = releaseReads(ports, () => true, ytAllowed);
  return <E>(
    store: ArtistReleaseStore<E>,
    yt: Pick<FollowYt<Y>, "searchAlbums" | "album">,
    artists: readonly { readonly name: string }[],
  ): Effect.Effect<ArtistReleases[], E> =>
    Effect.gen(function* () {
      const asked = [
        ...new Map(
          artists.map((a) => [followArtistKey(a.name), { key: followArtistKey(a.name), ...a }]),
        ).values(),
      ];
      const followed = new Set((yield* store.listFollows).map((f) => f.key));
      const mine = (key: string) => !followed.has(key) && asked.some((a) => a.key === key);
      const before = yield* store.followReleaseCache;
      const ids = yield* store.releaseDeezerIds;
      for (const artist of asked) {
        if (followed.has(artist.key)) continue;
        const previous = before.artists.find((a) => a.key === artist.key);
        if (!artistReleasesDue(previous?.checkedAt ?? null, Date.now())) continue;
        yield* settle;
        yield* Effect.gen(function* () {
          const read = yield* deezerArtistReleases(
            artist.name,
            artist.key,
            ids.get(artist.key) ?? null,
            () => Effect.succeed(true),
          );
          // A page that failed is asked again next time; Deezer without the artist, after 24 h.
          if (read.releases === null && read.id !== null) return;
          const releases =
            read.releases === null
              ? (previous?.releases ?? [])
              : artistReleasesKept(read.releases, previous?.releases, Date.now());
          yield* store.saveFollowReleases(artist.key, releases, Date.now(), read.id ?? undefined);
        }).pipe(Effect.ignore);
      }
      if (ytAllowed()) {
        const cache = yield* store.followReleaseCache;
        const input = { hidden: cache.hidden, now: Date.now() };
        const kept = cache.artists.filter((a) => mine(a.key)).flatMap((a) => a.releases);
        // Only the listening read knows which are in the Library.
        const unmatched = artistReleasesToSearch({ ...input, releases: kept });
        const listening = yield* store.followReleaseListening(unmatched);
        for (const release of artistReleasesToSearch({ ...input, releases: listening.releases })) {
          if (!ytAllowed()) break;
          const artist = asked.find((a) => a.key === release.artistKey);
          if (artist === undefined) continue;
          const saved = yield* matchRelease(yt, release, artist.name, (match) =>
            Effect.gen(function* () {
              const row = store.artistReleases
                ? yield* store.artistReleases(release.artistKey)
                : (yield* store.followReleaseCache).artists.find(
                    (a) => a.key === release.artistKey,
                  );
              if (row === undefined) return false;
              yield* store.saveFollowReleases(
                row.key,
                row.releases.map((r) => (r.key === release.key ? match(r) : r)),
                row.checkedAt,
              );
              return true;
            }),
          );
          if (saved === "offline") break;
        }
      }
      const cache = yield* store.followReleaseCache;
      const recent = recentArtistReleases({
        releases: cache.artists
          .filter((a) => asked.some((b) => b.key === a.key))
          .flatMap((a) => a.releases),
        hidden: cache.hidden,
        now: Date.now(),
      });
      const listening = yield* store.followReleaseListening(recent);
      return asked.map((artist) => ({
        key: artist.key,
        name: artist.name,
        followed: followed.has(artist.key),
        releases: listening.releases.filter((r) => r.artistKey === artist.key),
      }));
    });
};
