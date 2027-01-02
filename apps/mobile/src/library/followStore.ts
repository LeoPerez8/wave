import {
  readFollowShows,
  saveFollowShows,
  type FollowShowCacheRow,
} from "@wave/client/db/followShows";
import {
  readArtistReleases,
  readFollowReleases,
  readReleaseDeezerIds,
  saveFollowReleases,
  hideFollowRelease,
  unhideFollowRelease,
  followReleaseListening,
  keyFollowArtists,
  type FollowReleaseCache,
} from "@wave/client/db/followReleases";
import { homeFollowRevision } from "@wave/client/db/homeFollowRevision";
import type { FollowRelease, FollowedArtist, FollowLevel } from "@wave/core";
import {
  selectFollow,
  selectFollows,
  countFollows,
  saveFollow,
  removeFollow,
  restoreFollow,
  type FollowTarget,
} from "@wave/client/db/follows";
import {
  dismissFollowSuggestion,
  selectDismissedFollowSuggestions,
  undoFollowSuggestionDismissal,
} from "@wave/client/db/followSuggestionDismissals";
import { followSaved } from "./followsSaved";
import * as Effect from "effect/Effect";
import { type LibraryStoreAccess, LibraryStoreError } from "./libraryStoreAccess.ts";

/** The Library store's follows, their shows and releases, and the follow suggestions dismissed. */
export interface FollowStore {
  /** Each shows-level artist's Ticketmaster attraction, country and last shows. */
  readonly followShowCache: Effect.Effect<ReturnType<typeof readFollowShows>, LibraryStoreError>;
  /** Replaces one artist's saved shows (a new country replaces the old country's). */
  readonly saveFollowShows: (row: FollowShowCacheRow) => Effect.Effect<void, LibraryStoreError>;
  readonly artistReleases?: (
    key: string,
  ) => Effect.Effect<ReturnType<typeof readArtistReleases>, LibraryStoreError>;
  readonly followReleaseCache: Effect.Effect<FollowReleaseCache, LibraryStoreError>;
  /** Replaces [key]'s kept releases; [deezerId], when given, is kept with them. */
  readonly saveFollowReleases: (
    key: string,
    releases: readonly FollowRelease[],
    checkedAt: number,
    deezerId?: number,
  ) => Effect.Effect<void, LibraryStoreError>;
  /** The Deezer artist ids release lookups found, by artist key. */
  readonly releaseDeezerIds: Effect.Effect<ReadonlyMap<string, number>, LibraryStoreError>;
  /** Hides a release; the change's time for `unhideFollowRelease`, null when it was hidden already. */
  readonly hideFollowRelease: (key: string) => Effect.Effect<number | null, LibraryStoreError>;
  /** Undo of the Hide made here at [hiddenAt], unless another phone hid the release since. */
  readonly unhideFollowRelease: (
    key: string,
    hiddenAt: number,
  ) => Effect.Effect<void, LibraryStoreError>;
  readonly followReleaseListening: (
    releases: readonly FollowRelease[],
  ) => Effect.Effect<ReturnType<typeof followReleaseListening>, LibraryStoreError>;
  readonly listFollows: Effect.Effect<readonly FollowedArtist[], LibraryStoreError>;
  readonly countFollows: Effect.Effect<number, LibraryStoreError>;
  readonly getFollow: (name: string) => Effect.Effect<FollowedArtist | null, LibraryStoreError>;
  readonly setFollow: (
    target: FollowTarget,
    level: FollowLevel,
  ) => Effect.Effect<void, LibraryStoreError>;
  /** Unfollows; the time of it, for `restoreFollow`, or null when the artist wasn't followed. */
  readonly unfollow: (name: string) => Effect.Effect<number | null, LibraryStoreError>;
  /**
   * Puts back a follow as it was before the unfollow made at [unfollowedAt] (its level and
   * date), unless it changed again since.
   */
  readonly restoreFollow: (
    follow: FollowedArtist,
    unfollowedAt: number,
  ) => Effect.Effect<void, LibraryStoreError>;
  /** The follow keys of the follow suggestions the owner dismissed. */
  readonly dismissedFollowSuggestions: Effect.Effect<readonly string[], LibraryStoreError>;
  /** Dismisses the follow suggestion with follow key [key], for good. */
  readonly dismissFollowSuggestion: (key: string) => Effect.Effect<void, LibraryStoreError>;
  /** Undo after a dismissal: the artist can be suggested again. */
  readonly undoFollowSuggestionDismissal: (key: string) => Effect.Effect<void, LibraryStoreError>;
  /**
   * Keys the artists from before follow keys (#1552) in slices, taking [turn] between them;
   * until then the follow cards' read checks the rows not keyed yet by name.
   */
  readonly keyFollowArtists: (turn: () => Promise<void>) => Effect.Effect<void, LibraryStoreError>;
}

/** The follows' part of the Library store, over its shared reads and writes. */
export const followStore = ({ db, attempt, writeAttempt }: LibraryStoreAccess): FollowStore => {
  // What the last few lists of releases read, by the releases asked about (#3461): Home's visit
  // and the check after it ask again each time, and mostly nothing they read has changed.
  const heard = new Map<
    string,
    { readonly revision: number; readonly answer: ReturnType<typeof followReleaseListening> }
  >();
  const KEPT_LISTS = 4;
  return {
    followShowCache: attempt("read shows", (db) => readFollowShows(db)),
    saveFollowShows: (row) => writeAttempt("save shows", () => saveFollowShows(db, row)),
    artistReleases: (key) => attempt("read artist releases", (db) => readArtistReleases(db, key)),
    followReleaseCache: attempt("read follow release cache", (db) => readFollowReleases(db)),
    saveFollowReleases: (key, releases, checkedAt, deezerId) =>
      writeAttempt("save follow releases", () =>
        saveFollowReleases(db, key, releases, checkedAt, deezerId),
      ),
    releaseDeezerIds: attempt("read release Deezer ids", (db) => readReleaseDeezerIds(db)),
    hideFollowRelease: (key) =>
      writeAttempt("hide follow release", () => hideFollowRelease(db, key, Date.now())).pipe(
        Effect.tap((hiddenAt) => Effect.sync(() => hiddenAt !== null && followSaved())),
      ),
    unhideFollowRelease: (key, hiddenAt) =>
      writeAttempt("unhide follow release", () => unhideFollowRelease(db, key, hiddenAt)).pipe(
        Effect.tap((changed) => Effect.sync(() => changed && followSaved())),
        Effect.asVoid,
      ),
    followReleaseListening: (releases) =>
      Effect.suspend(() => {
        const asked = JSON.stringify(releases);
        return attempt("read release listening", (db) => {
          // Read first: a write while the rest is read leaves the answer stale, never wrongly kept.
          const revision = homeFollowRevision(db).listening;
          const kept = heard.get(asked);
          if (kept?.revision === revision) return kept;
          return { revision, answer: followReleaseListening(db, releases) };
        }).pipe(
          Effect.map((read) => {
            heard.delete(asked);
            heard.set(asked, read);
            if (heard.size > KEPT_LISTS) heard.delete(heard.keys().next().value!);
            return read.answer;
          }),
        );
      }),
    listFollows: attempt("list follows", (db) => selectFollows(db)),
    countFollows: attempt("count follows", (db) => countFollows(db)),
    getFollow: (name) => attempt("read follow", (db) => selectFollow(db, name)),
    setFollow: (target, level) =>
      writeAttempt("follow artist", () => saveFollow(db, target, level, Date.now())).pipe(
        Effect.tap((changed) => Effect.sync(() => changed && followSaved())),
        Effect.asVoid,
      ),
    unfollow: (name) =>
      writeAttempt("unfollow artist", () => removeFollow(db, name, Date.now())).pipe(
        Effect.tap(() => Effect.sync(followSaved)),
      ),
    restoreFollow: (follow, unfollowedAt) =>
      writeAttempt("restore follow", () => restoreFollow(db, follow, unfollowedAt)).pipe(
        Effect.tap((changed) => Effect.sync(() => changed && followSaved())),
        Effect.asVoid,
      ),
    dismissedFollowSuggestions: attempt("read dismissed suggestions", (db) =>
      selectDismissedFollowSuggestions(db),
    ),
    dismissFollowSuggestion: (key) =>
      writeAttempt("dismiss suggestion", () => dismissFollowSuggestion(db, key, Date.now())).pipe(
        Effect.tap(() => Effect.sync(followSaved)),
      ),
    undoFollowSuggestionDismissal: (key) =>
      writeAttempt("undo suggestion dismissal", () =>
        undoFollowSuggestionDismissal(db, key, Date.now()),
      ).pipe(Effect.tap(() => Effect.sync(followSaved))),
    keyFollowArtists: (turn) =>
      Effect.tryPromise({
        try: () => keyFollowArtists(db, turn),
        catch: (cause) => new LibraryStoreError({ operation: "key followed artists", cause }),
      }),
  };
};
