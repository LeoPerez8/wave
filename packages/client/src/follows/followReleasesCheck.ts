/**
 * The Follows check: each followed artist's releases from Deezer, then an Albums search on YT
 * Music for each release in the feed that isn't matched yet, so its card can show, open and play,
 * with the show check beside it. The phone and the desktop run this one
 * check; each gives its own settings and its own way to read YT Music.
 */
import {
  checkDue,
  followCheckDue,
  followReleasesToSearch,
  keepFollowReleases,
  pickYtArtist,
  type FollowCheckContext,
  type FollowedArtist,
} from "@wave/core";
import * as Effect from "effect/Effect";
import type { FollowStore } from "./followStore.ts";
import { releaseReads, type FollowYt, type ReleaseReadPorts } from "./releaseReads.ts";

export type { FollowYt, YtAlbumResult } from "./releaseReads.ts";

/** [Y] is what a YT Music read fails with; [R] is what the show check needs to run. */
export interface FollowReleasesPorts<Y = unknown, R = never> extends ReleaseReadPorts<Y> {
  /** Followed artists' switch, read again before each step. */
  readonly enabled: () => boolean;
  /** YT Music's switch, read again before each read. */
  readonly ytEnabled: () => boolean;
  /** Don't play explicit: an explicit release is never a card, so it's never searched. */
  readonly blockExplicit?: () => boolean;
  /** The country shows are looked up in; "" for none. */
  readonly country: () => string;
  /** Whether shows can be checked now: the service is configured and the account signed in. */
  readonly showsCheckable: () => Promise<boolean>;
  /** The show check, run first; its failure never holds back the releases. */
  readonly checkShows: (context: FollowCheckContext) => Effect.Effect<boolean, unknown, R>;
}

/**
 * The check on Home opening and in the phone's daily background task; the context picks the due
 * window. Failed artists retain their last successful answers and due time. With the switch
 * off, nothing followed or nothing due, it sends no request. With YT Music on, a checked follow
 * without its YT Music artist looks it up (`pickYtArtist`). After Deezer, it searches every
 * release Core's `followReleasesToSearch` names (with the Library, counted plays and Don't play
 * explicit, as the feed decides), newest first and one at a time, with no cap: the match is the
 * tap's (`followReleaseOpening`), saved with the album's songs when it has some; a miss or a
 * failed read is searched again at the next check, and no connection ends the round. Succeeds
 * with whether it saved anything.
 */
export const followReleasesCheck = <Y = unknown, R = never>(ports: FollowReleasesPorts<Y, R>) => {
  const allowed = () => ports.enabled();
  const ytAllowed = () => allowed() && ports.ytEnabled();
  const { settle, ytAnswer, deezerArtistReleases, matchRelease } = releaseReads(
    ports,
    allowed,
    ytAllowed,
  );
  /** Saves [follow]'s YT Music artist when it has none and a search finds them. */
  const findYtArtist = <E>(store: FollowStore<E>, yt: FollowYt<Y>, follow: FollowedArtist) =>
    Effect.gen(function* () {
      if (follow.ytBrowseId !== null) return false;
      const candidates = yield* ytAnswer(follow.name, yt.searchArtists(follow.name));
      if (candidates === undefined || candidates === "offline") return false;
      const browseId = pickYtArtist(follow.name, candidates);
      if (browseId === null || !allowed()) return false;
      // Do not resurrect a follow removed while the search ran.
      const current = yield* store.getFollow(follow.name);
      if (current === null || current.followedAt !== follow.followedAt) return false;
      if (current.ytBrowseId !== null) return false;
      yield* store.setFollow({ ...current, ytBrowseId: browseId }, current.level);
      return true;
    }).pipe(Effect.orElseSucceed(() => false));
  /** Searches the releases Core names, saving each match found; true when one was saved. */
  const matchReleases = <E>(store: FollowStore<E>, yt: FollowYt<Y>) =>
    Effect.gen(function* () {
      const follows = yield* store.listFollows;
      const cache = yield* store.followReleaseCache;
      const feed = {
        follows,
        hidden: cache.hidden,
        now: Date.now(),
        blockExplicit: ports.blockExplicit?.() ?? false,
      };
      // Only the listening read knows which are in the Library or played.
      const unmatched = followReleasesToSearch({
        ...feed,
        releases: cache.artists.flatMap((a) => a.releases),
        countedPlays: [],
      });
      const listening = yield* store.followReleaseListening(unmatched);
      const toSearch = followReleasesToSearch({
        ...feed,
        releases: listening.releases,
        countedPlays: listening.countedPlays,
      });
      let matched = false;
      for (const release of toSearch) {
        if (!ytAllowed()) break;
        const follow = follows.find((f) => f.key === release.artistKey);
        if (follow === undefined) continue;
        const saved = yield* matchRelease(yt, release, follow.name, (match) =>
          Effect.gen(function* () {
            // Do not resurrect a follow removed while the search ran.
            const current = yield* store.getFollow(follow.name);
            if (current === null || current.followedAt !== follow.followedAt) return false;
            const kept = store.artistReleases
              ? yield* store.artistReleases(release.artistKey)
              : (yield* store.followReleaseCache).artists.find((a) => a.key === release.artistKey);
            if (kept === undefined) return false;
            yield* store.saveFollowReleases(
              release.artistKey,
              kept.releases.map((r) => (r.key === release.key ? match(r) : r)),
              kept.checkedAt,
            );
            return true;
          }),
        );
        if (saved === "offline") break;
        if (saved) matched = true;
      }
      return matched;
    }).pipe(Effect.orElseSucceed(() => false));
  return <E>(
    store: FollowStore<E>,
    yt: FollowYt<Y>,
    context: FollowCheckContext = "home",
    youtubeEnabled = ports.ytEnabled(),
  ) =>
    Effect.gen(function* () {
      if (!allowed()) return false;
      const follows = yield* store.listFollows;
      const cache = yield* store.followReleaseCache;
      const shows = yield* store.followShowCache;
      // Signed out, shows aren't due: they can't be checked.
      const showsCheckable = yield* Effect.promise(ports.showsCheckable);
      if (
        !followCheckDue({
          enabled: allowed(),
          follows,
          releaseChecks: cache.artists,
          showChecks: shows.artists,
          country: showsCheckable ? ports.country() : "",
          now: Date.now(),
          context,
        })
      )
        return false;
      // A shows failure never holds back the releases.
      let changed = yield* ports.checkShows(context).pipe(Effect.orElseSucceed(() => false));
      // Deezer artists a release lookup found before the follow (`artistReleasesLookup`).
      const lookedUp = store.releaseDeezerIds
        ? yield* store.releaseDeezerIds.pipe(
            Effect.orElseSucceed((): ReadonlyMap<string, number> => new Map()),
          )
        : new Map<string, number>();
      for (const follow of follows) {
        yield* settle;
        if (!allowed()) break;
        const previous = cache.artists.find((a) => a.key === follow.key);
        if (!checkDue(previous?.checkedAt ?? null, Date.now(), context)) continue;
        yield* Effect.gen(function* () {
          /** Keeps the Deezer artist found on the follow; false when the follow went meanwhile. */
          const keepId = (id: number) =>
            Effect.gen(function* () {
              const current = yield* store.getFollow(follow.name);
              if (current === null || current.followedAt !== follow.followedAt) return false;
              yield* store.setFollow({ ...current, deezerId: id }, current.level);
              return true;
            }).pipe(Effect.orElseSucceed(() => false));
          let id = follow.deezerId;
          const known = id === null ? lookedUp.get(follow.key) : undefined;
          if (known !== undefined) {
            if (!(yield* keepId(known))) return;
            id = known;
          }
          const fresh = (yield* deezerArtistReleases(follow.name, follow.key, id, keepId)).releases;
          if (fresh === null) return;
          const releases = keepFollowReleases(fresh, previous?.releases);
          if (!allowed()) return;
          // Do not resurrect a follow removed while its requests were in flight.
          const current = yield* store.getFollow(follow.name);
          if (current === null || current.followedAt !== follow.followedAt) return;
          yield* store.saveFollowReleases(follow.key, releases, Date.now());
          changed = true;
        }).pipe(Effect.ignore);
        if (youtubeEnabled && ytAllowed() && (yield* findYtArtist(store, yt, follow)))
          changed = true;
      }
      if (youtubeEnabled && ytAllowed() && (yield* matchReleases(store, yt))) changed = true;
      return changed;
    });
};
