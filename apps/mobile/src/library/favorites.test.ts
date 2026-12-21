import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";
import { normalizeTrack, playingStarSubject, ytFavoriteWithoutFile } from "@wave/core";
import { loadLibraryStore, loadWorktreeModule } from "../../bench/fastAgain/store.ts";
import { closeTestDatabase, openTestDatabase } from "@wave/client/testing";
import { favoriteRow } from "../songs/songListSources.ts";
import { songRowState } from "../songs/songRowState.ts";
import type { LibraryStore } from "./LibraryStore.ts";

/**
 * The real favorite adapter, Effect service and SQLite store over a Library of one song. Only
 * the Android app runtime boundary is replaced; no React hooks or native downloads are run.
 */
const openFavorites = async (videoId: string | null = null) => {
  const root = fileURLToPath(new URL("../../../../", import.meta.url));
  const db = await openTestDatabase();
  const storeUrl = new URL("./LibraryStore.ts", import.meta.url).href;
  const runtimeUrl = `data:text/javascript,${encodeURIComponent(`
    import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
    import { LibraryStore } from ${JSON.stringify(storeUrl)};
    let service;
    export const provide = value => { service = value; };
    export const appRuntime = {
      runPromise: effect => Effect.runPromise(Effect.provideService(effect, LibraryStore, service))
    };
  `)}`;
  // Screen sight is navigation and React Native; the hooks that follow it aren't run here.
  const sightUrl = `data:text/javascript,${encodeURIComponent("export const useSightedStore = () => { throw new Error('not in a screen'); };")}`;
  const favoritesUrl = import.meta.url.replace("favorites.test.ts", "favorites.ts");
  // The disliked set, which a star changes, reaches the store through the same runtime.
  const dislikesUrl = import.meta.url.replace("favorites.test.ts", "dislikes.ts");
  const usesRuntime = (parent: string | undefined): boolean =>
    parent === favoritesUrl || parent === dislikesUrl;
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        usesRuntime(context.parentURL) &&
        (specifier === "./runtime" || specifier === new URL("./runtime.ts", import.meta.url).href)
      )
        return { url: runtimeUrl, shortCircuit: true };
      if (context.parentURL === favoritesUrl && /lib\/screenSight(\.ts)?$/.test(specifier))
        return { url: sightUrl, shortCircuit: true };
      return nextResolve(specifier, context);
    },
  });
  const close = (): void => {
    hooks.deregister();
    closeTestDatabase(db);
  };
  try {
    const store = await loadLibraryStore(root, db);
    const { LibraryStoreError } = await loadWorktreeModule<typeof import("./LibraryStore.ts")>(
      root,
      "apps/mobile/src/library/LibraryStore.ts",
    );
    Effect.runSync(
      store.saveBatch(
        [
          {
            ...normalizeTrack({
              path: "/Music/One.m4a",
              title: "One",
              artist: "Artist",
              album: "Record",
              durationMs: 180000,
            }),
            sizeBytes: 1000,
            modifiedAt: 0,
            sampleRate: null,
            bitrateKbps: null,
            artworkHash: null,
            hasLyrics: false,
            explicit: "unknown",
            ...(videoId === null ? {} : { videoId }),
          },
        ],
        [],
      ),
    );
    const track = Effect.runSync(store.listSongs)[0]!;
    const runtime = (await import(runtimeUrl)) as {
      provide: (service: LibraryStore["Service"]) => void;
    };
    const favorites = await loadWorktreeModule<typeof import("./favorites.ts")>(
      root,
      "apps/mobile/src/library/favorites.ts",
    );
    return {
      root,
      db,
      store,
      LibraryStoreError,
      track,
      provide: runtime.provide,
      favorites,
      close,
    };
  } catch (error) {
    close();
    throw error;
  }
};

test("cold scoped stars follow optimistic gestures and restore the saved star after a failed write without loading global lists", async () => {
  const { root, store, LibraryStoreError, track, provide, favorites, close } =
    await openFavorites();
  try {
    Effect.runSync(store.setFavorites([track.id], true));
    let globalReads = 0;
    let fail = true;
    let release!: () => void;
    let gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    provide({
      ...store,
      favoriteTrackIds: Effect.suspend(() => {
        globalReads++;
        return store.favoriteTrackIds;
      }),
      listFavoritesWithoutFile: Effect.suspend(() => {
        globalReads++;
        return store.listFavoritesWithoutFile;
      }),
      setFavorites: (ids, on) =>
        Effect.promise(() => gate).pipe(
          Effect.andThen(() =>
            fail
              ? Effect.fail(new LibraryStoreError({ operation: "write star", cause: "disk full" }))
              : store.setFavorites(ids, on),
          ),
        ),
    });
    const saved = { favorite: true, favoriteWithoutFile: false };
    favorites.rememberSongFavorite(track.id, saved.favorite);
    const unstar = favorites.setFavorites([track.id], false);
    assert.equal(favorites.scopedSongStarredNow(track.id, null, saved), false);
    release();
    await unstar;
    assert.equal(favorites.scopedSongStarredNow(track.id, null, saved), true);
    assert.equal(
      Effect.runSync(store.nowPlayingSong({ trackId: String(track.id), song: null })).favorite,
      true,
    );

    fail = false;
    gate = Promise.resolve();
    await favorites.setFavorites([track.id], false);
    assert.equal(favorites.scopedSongStarredNow(track.id, null, saved), false);
    assert.equal(
      Effect.runSync(store.nowPlayingSong({ trackId: String(track.id), song: null })).favorite,
      false,
    );

    const song = {
      videoId: "pending",
      title: "Absent",
      artists: ["Artist"],
      album: null,
      durationMs: 180000,
      artworkUrl: null,
      explicit: false,
    };
    const pendingSaved = { favorite: false, favoriteWithoutFile: true };
    Effect.runSync(store.addFavoritesWithoutFile([ytFavoriteWithoutFile(song)]));
    const pending = favorites.setFavoritesWithoutFile([ytFavoriteWithoutFile(song)], false);
    assert.equal(favorites.scopedSongStarredNow(null, song.videoId, pendingSaved), false);
    await pending;
    assert.equal(
      Effect.runSync(
        store.nowPlayingSong({
          trackId: "yt:pending",
          song,
        }),
      ).favoriteWithoutFile,
      false,
    );
    assert.equal(globalReads, 0);

    // A star set straight through here (an import does) removes the song's dislike: the
    // store's, the set's that menus and pickers read, and the taste profile hears of it.
    const dislikes = await loadWorktreeModule<typeof import("./dislikes.ts")>(
      root,
      "apps/mobile/src/library/dislikes.ts",
    );
    const changes = await loadWorktreeModule<typeof import("./libraryChanges.ts")>(
      root,
      "apps/mobile/src/library/libraryChanges.ts",
    );
    const undisliked: string[] = [];
    const stop = changes.onUndisliked((keys) => undisliked.push(...keys));
    await dislikes.keepDislikes([
      { key: String(track.id), title: "One", artists: ["Artist"], durationMs: 180000 },
    ]);
    assert.deepEqual([...dislikes.dislikedSongsNow()], [String(track.id)]);
    await favorites.setFavorites([track.id], true);
    stop();
    assert.deepEqual([...dislikes.dislikedSongsNow()], []);
    assert.deepEqual(undisliked, [String(track.id)]);
    assert.deepEqual(Effect.runSync(store.listDislikes), []);
    assert.equal(favorites.favoriteIdsNow().has(track.id), true);
  } finally {
    close();
  }
});

test("Now Playing's star is on for a favorite Library song before the song is read", async () => {
  const { store, track, provide, favorites, close } = await openFavorites();
  try {
    provide(store);
    Effect.runSync(store.setFavorites([track.id], true));
    // The notification's star reads the stars into memory as the app starts.
    const loaded = new Promise<void>((resolve) => {
      const stop = favorites.subscribeSongStars(() => {
        if (!favorites.favoriteIdsNow().has(track.id)) return;
        stop();
        resolve();
      });
    });
    favorites.loadStars();
    await loaded;
    // The first frame Now Playing draws: the sheet hasn't read the song yet.
    const first = playingStarSubject(String(track.id), undefined);
    assert.equal(favorites.scopedSongStarredNow(first.track, first.video, first.saved), true);
    await favorites.setFavorites([track.id], false);
    assert.equal(favorites.scopedSongStarredNow(first.track, first.video, first.saved), false);
  } finally {
    close();
  }
});

test("a deleted favorite stays starred, as a favorite without a file of its video", async () => {
  const { store, track, provide, favorites, close } = await openFavorites("one-video");
  try {
    provide(store);
    await favorites.setFavorites([track.id], true);
    await favorites.loadStars();

    Effect.runSync(store.removeSongs([track.id]));
    await favorites.starsLeftLibrary([track.id]);

    assert.equal(favorites.favoriteIdsNow().has(track.id), false);
    assert.equal(favorites.ytSongStarredNow("one-video", null), true);
    assert.deepEqual(
      Effect.runSync(store.listFavoritesWithoutFile).map((favorite) => favorite.song.song.title),
      ["One"],
    );
  } finally {
    close();
  }
});

test("starring a video that resolves to a Library file updates the loaded song rows (#2456)", async () => {
  const { store, track, provide, favorites, close } = await openFavorites("one-video");
  try {
    provide(store);
    await favorites.loadStars();
    assert.equal(favorites.favoriteIdsNow().has(track.id), false);
    const favorite = ytFavoriteWithoutFile({
      videoId: "one-video",
      title: "One",
      artists: ["Artist"],
      album: "Record",
      durationMs: 180000,
      artworkUrl: null,
      explicit: false,
    });
    await favorites.setFavoritesWithoutFile([favorite], true);
    const entry = Effect.runSync(store.listFavoriteEntries)[0]!;
    assert.equal(entry.source, "library");
    const row = songRowState(favoriteRow(entry), String(track.id), {
      playing: new Set(),
      favorites: favorites.favoriteIdsNow(),
      pending: favorites.withoutFileVideosNow(),
      download: () => null,
      ytMusic: false,
      unplayable: new Set(),
    });
    assert.equal(row.state.starred, true);
    await favorites.setFavoritesWithoutFile([favorite], false);
    assert.equal(favorites.favoriteIdsNow().has(track.id), false);
  } finally {
    close();
  }
});
