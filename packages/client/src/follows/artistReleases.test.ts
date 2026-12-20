import assert from "node:assert/strict";
import { test } from "node:test";
import * as Effect from "effect/Effect";
import { followFeed } from "@wave/core";
import { hideFollowRelease, readFollowReleases } from "../db/followReleases.ts";
import { selectFollow } from "../db/follows.ts";
import { addTrack, closeTestDatabase, openTestDatabase } from "../db/testDatabase.ts";
import { artistReleasesLookup, type ArtistReleasesPorts } from "./artistReleases.ts";
import { followReleasesCheck } from "./followReleasesCheck.ts";
import { databaseFollowStore } from "./followStore.ts";

const daysAgo = (days: number) =>
  new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

/** Deezer's artists by name: their id and releases. */
const DEEZER: Record<
  string,
  { id: number; releases: { id: number; title: string; date: string }[] }
> = {
  ABBA: { id: 7, releases: [{ id: 1, title: "Voyage", date: daysAgo(2) }] },
  AURORA: {
    id: 8,
    releases: [
      { id: 11, title: "Cure for Me", date: daysAgo(1) },
      { id: 12, title: "Old Song", date: "2015-01-01" },
    ],
  },
  Blur: { id: 9, releases: [{ id: 21, title: "The Ballad", date: daysAgo(4) }] },
};

/** Deezer over [DEEZER]; [asked] collects each URL. */
const deezer = () => {
  const asked: string[] = [];
  const answer = (async (url: string) => {
    asked.push(url);
    const search = /search\/artist\?q=([^&]+)/.exec(url);
    const artist = search
      ? DEEZER[decodeURIComponent(search[1]!)]
      : Object.values(DEEZER).find((a) => url.includes(`/artist/${a.id}/albums`));
    const body = search
      ? { data: artist ? [{ id: artist.id, name: decodeURIComponent(search[1]!), nb_fan: 1 }] : [] }
      : {
          data: (artist?.releases ?? []).map((r) => ({
            id: r.id,
            title: r.title,
            release_date: r.date,
            record_type: "single",
          })),
        };
    return { ok: true, status: 200, json: async () => body };
  }) as unknown as typeof globalThis.fetch;
  return { asked, fetch: answer };
};

/**
 * YT Music whose Albums search finds "<artist> <title>" as [albums] names it, each album with one
 * song; [offline] fails every read as no connection. [reads] collects each search and album read.
 */
const ytMusic = (albums: Record<string, string>, { offline = false } = {}) => {
  const reads: string[] = [];
  return {
    reads,
    yt: {
      searchAlbums: (query: string) => {
        reads.push(query);
        if (offline) return Effect.fail({ offline: true });
        const found = albums[query];
        const [artist, ...title] = query.split(" ");
        return Effect.succeed(
          found === undefined
            ? []
            : [
                {
                  title: title.join(" "),
                  releaseType: "single" as const,
                  browseId: found,
                  artists: [artist!],
                },
              ],
        );
      },
      album: (browseId: string) => {
        reads.push(browseId);
        return Effect.succeed({
          artists: ["Credited"],
          artworkUrl: `https://lh3.example/${browseId}`,
          tracks: [{ videoId: `${browseId}-1`, title: "Song", artists: [], durationMs: 200_000 }],
        });
      },
      searchArtists: () => Effect.succeed([]),
    },
  };
};

const lookup = (fetch: typeof globalThis.fetch, over: Partial<ArtistReleasesPorts> = {}) =>
  artistReleasesLookup({
    ytEnabled: () => true,
    offline: (error) => (error as { offline?: boolean }).offline === true,
    fetch,
    ...over,
  });

test("a release lookup fetches two artists not followed and keeps their releases with their songs", async () => {
  const db = await openTestDatabase();
  try {
    const store = databaseFollowStore(db);
    const { asked, fetch } = deezer();
    const { yt, reads } = ytMusic({ "AURORA Cure for Me": "MPRE11", "Blur The Ballad": "MPRE21" });
    const artists = [{ name: "AURORA" }, { name: "Blur" }];
    const found = await Effect.runPromise(lookup(fetch)(store, yt, artists));
    assert.deepEqual(
      found.map((a) => [a.name, a.followed, a.releases.map((r) => [r.title, r.browseId])]),
      [
        ["AURORA", false, [["Cure for Me", "MPRE11"]]],
        ["Blur", false, [["The Ballad", "MPRE21"]]],
      ],
      "only the last 31 days' releases",
    );
    assert.deepEqual(found[0]!.releases[0]!.songs, [
      {
        videoId: "MPRE11-1",
        title: "Song",
        artists: ["Credited"],
        durationMs: 200_000,
        artworkUrl: "https://lh3.example/MPRE11",
      },
    ]);
    assert.equal(asked.length, 4, "an artist search and a releases page each");
    assert.deepEqual(reads, ["AURORA Cure for Me", "MPRE11", "Blur The Ballad", "MPRE21"]);
    // Kept on the phone: nothing is due for 24 hours, and what was found comes back.
    assert.deepEqual(
      readFollowReleases(db).artists.map((a) => a.key),
      ["aurora", "blur"],
    );
    const again = await Effect.runPromise(lookup(fetch)(store, yt, artists));
    assert.deepEqual(again, found);
    assert.equal(asked.length, 4);
    assert.equal(reads.length, 4);
    // Due again, the Deezer ids found before are reused.
    for (const kept of readFollowReleases(db).artists)
      await Effect.runPromise(store.saveFollowReleases(kept.key, kept.releases, 0));
    await Effect.runPromise(lookup(fetch)(store, yt, artists));
    assert.deepEqual(
      asked.slice(4).map((url) => url.replace(/\?.*/, "")),
      ["https://api.deezer.com/artist/8/albums", "https://api.deezer.com/artist/9/albums"],
    );
    assert.equal(reads.length, 4, "matched releases aren't searched again");
  } finally {
    closeTestDatabase(db);
  }
});

test("a release lookup asks nothing more for a followed artist: the follow check's releases answer", async () => {
  const db = await openTestDatabase();
  try {
    const store = databaseFollowStore(db);
    await Effect.runPromise(store.setFollow({ name: "ABBA" }, "releases"));
    const { asked, fetch } = deezer();
    const { yt, reads } = ytMusic({ "ABBA Voyage": "MPRE1", "AURORA Cure for Me": "MPRE11" });
    const check = followReleasesCheck({
      enabled: () => true,
      ytEnabled: () => true,
      country: () => "",
      showsCheckable: async () => false,
      checkShows: () => Effect.succeed(false),
      fetch,
    });
    await Effect.runPromise(check(store, yt, "home"));
    // Even due, a followed artist's releases wait for the follow check.
    const abba = readFollowReleases(db).artists.find((a) => a.key === "abba")!;
    await Effect.runPromise(store.saveFollowReleases(abba.key, abba.releases, 0));
    const followCheck = { asked: asked.length, reads: reads.length };
    const found = await Effect.runPromise(
      lookup(fetch)(store, yt, [{ name: "ABBA" }, { name: "AURORA" }]),
    );
    assert.deepEqual(
      found.map((a) => [a.name, a.followed, a.releases.map((r) => [r.title, r.browseId])]),
      [
        ["ABBA", true, [["Voyage", "MPRE1"]]],
        ["AURORA", false, [["Cure for Me", "MPRE11"]]],
      ],
    );
    assert.equal(found[0]!.releases[0]!.songs?.[0]?.title, "Song", "the follow check keeps songs");
    assert.equal(
      asked
        .slice(followCheck.asked)
        .some((url) => url.includes("/artist/7/") || url.includes("ABBA")),
      false,
    );
    assert.deepEqual(reads.slice(followCheck.reads), ["AURORA Cure for Me", "MPRE11"]);
  } finally {
    closeTestDatabase(db);
  }
});

test("following an artist the lookup fetched reuses its releases and Deezer id", async () => {
  const db = await openTestDatabase();
  try {
    const store = databaseFollowStore(db);
    const { asked, fetch } = deezer();
    const { yt } = ytMusic({ "AURORA Cure for Me": "MPRE11" });
    await Effect.runPromise(lookup(fetch)(store, yt, [{ name: "AURORA" }]));
    const looked = asked.length;
    await Effect.runPromise(store.setFollow({ name: "AURORA" }, "releases"));
    const check = followReleasesCheck({
      enabled: () => true,
      ytEnabled: () => true,
      country: () => "",
      showsCheckable: async () => false,
      checkShows: () => Effect.succeed(false),
      fetch,
    });
    assert.equal(await Effect.runPromise(check(store, yt, "home")), false, "nothing is due yet");
    assert.equal(asked.length, looked);
    const cache = readFollowReleases(db);
    const feed = followFeed({
      follows: [selectFollow(db, "AURORA")!],
      releases: cache.artists.flatMap((a) => a.releases),
      hidden: cache.hidden,
      countedPlays: [],
      now: Date.now(),
    });
    assert.deepEqual(
      feed.releaseCards.map((r) => r.title),
      ["Cure for Me"],
    );
    // Due, the follow takes the Deezer id the lookup found instead of searching for it.
    const kept = cache.artists.find((a) => a.key === "aurora")!;
    await Effect.runPromise(store.saveFollowReleases(kept.key, kept.releases, 0));
    await Effect.runPromise(check(store, yt, "home"));
    assert.deepEqual(
      asked.slice(looked).map((url) => url.replace(/\?.*/, "")),
      ["https://api.deezer.com/artist/8/albums"],
    );
    assert.equal(selectFollow(db, "AURORA")?.deezerId, 8);
  } finally {
    closeTestDatabase(db);
  }
});

test("a release lookup searches YT Music on its turns, and no connection ends the round", async () => {
  const db = await openTestDatabase();
  try {
    const store = databaseFollowStore(db);
    const { asked, fetch } = deezer();
    const turns: string[] = [];
    const offline = ytMusic({}, { offline: true });
    const found = await Effect.runPromise(
      lookup(fetch, {
        ytTurn: (query, read) => {
          turns.push(query);
          return read;
        },
      })(store, offline.yt, [{ name: "AURORA" }, { name: "Blur" }]),
    );
    assert.equal(asked.length, 4, "Deezer is read for both");
    assert.deepEqual(offline.reads, ["AURORA Cure for Me"], "the round ends at no connection");
    assert.deepEqual(turns, ["AURORA Cure for Me"]);
    assert.deepEqual(
      found.map((a) => a.releases.map((r) => [r.title, r.browseId])),
      [[["Cure for Me", null]], [["The Ballad", null]]],
      "unmatched releases come back, to search again next time",
    );
    // YT Music off: Deezer only.
    const off = ytMusic({ "AURORA Cure for Me": "MPRE11" });
    await Effect.runPromise(
      lookup(fetch, { ytEnabled: () => false })(store, off.yt, [{ name: "AURORA" }]),
    );
    assert.deepEqual(off.reads, []);
  } finally {
    closeTestDatabase(db);
  }
});

test("a release lookup leaves hidden releases out and doesn't search a release the Library has", async () => {
  const db = await openTestDatabase();
  try {
    const store = databaseFollowStore(db);
    addTrack(db, { title: "One", album: "The Ballad", artist: "Blur" });
    hideFollowRelease(db, "deezer:11", 1);
    const { fetch } = deezer();
    const { yt, reads } = ytMusic({ "Blur The Ballad": "MPRE21" });
    const found = await Effect.runPromise(
      lookup(fetch)(store, yt, [{ name: "AURORA" }, { name: "Blur" }]),
    );
    assert.deepEqual(reads, []);
    assert.deepEqual(
      found.map((a) => a.releases.map((r) => [r.title, typeof r.libraryAlbumId])),
      [[], [["The Ballad", "number"]]],
    );
  } finally {
    closeTestDatabase(db);
  }
});
