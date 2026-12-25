import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import type { SongRow } from "@wave/client";
import { streamedArtistLink } from "@wave/core";

import { itemActionStubs } from "../perf/itemActionStubs.ts";
import { loadWithStubs, stubImports, stubModule } from "../perf/renderHarness.ts";

/**
 * Now Playing covers the page it opened over, so that page isn't the one you're on: a song's menu
 * still leads to it, and the link uncovers it instead of stacking it again (#2894).
 */
const app = {
  shown: true,
  path: "/",
  params: {} as Record<string, string>,
  events: [] as string[],
};
Object.assign(globalThis, { __covered: app });

const shownStub = "() => globalThis.__covered.shown";
const routesStub = {
  currentPath: "() => globalThis.__covered.path",
  currentRouteNow:
    "() => ({ pathname: globalThis.__covered.path, params: globalThis.__covered.params })",
};
const routerStub = `{ push: (href) => globalThis.__covered.events.push("push " + href) }`;
const revealStub = `() => globalThis.__covered.events.push("uncovers")`;

const menuUrl = import.meta.resolve("../playback/itemActions.ts");
const inSightUrl = import.meta.resolve("./pageInSight.ts");
const stubs = itemActionStubs({
  targetFacts: "() => [{ albumId: 2, artistIds: [3] }]",
  isLibraryTrack: `(item) => "song" in item`,
  isNowPlayingShown: shownStub,
});
stubs["@/library/routes"] = stubModule(
  Object.entries({ ...routesStub, openAlbum: "() => {}" })
    .map(([name, value]) => `export const ${name} = ${value};`)
    .join("\n"),
);
delete stubs["@/nowPlaying/pageInSight"];
stubs["./sheet"] = stubs["@/nowPlaying/sheet"]!;
const [{ songMenuEntriesNow }, { routeInSight }] = await loadWithStubs<
  [typeof import("../playback/itemActions.ts"), typeof import("./pageInSight.ts")]
>([menuUrl, inSightUrl], stubs);

const libraryUrl = import.meta.resolve("../library/routes.ts");
const [library] = await loadWithStubs<[typeof import("../library/routes.ts")]>(
  [libraryUrl],
  stubImports([libraryUrl], /^(@wave\/core|react)$/, {
    "@/lib/timingRouter": { router: routerStub },
    "@/nowPlaying/sheet": { revealNowPlayingLink: revealStub, leavingNowPlaying: shownStub },
    "@wave/client/externalStore": {
      makeExternalStore:
        "() => ({ get: () => ({ pathname: globalThis.__covered.path, params: globalThis.__covered.params }), subscribe: () => () => {} })",
    },
  }),
);
const ytUrl = import.meta.resolve("../ytmusic/routes.ts");
const [yt] = await loadWithStubs<[typeof import("../ytmusic/routes.ts")]>(
  [ytUrl],
  stubImports([ytUrl], /^(@wave\/core|react)$/, {
    "@/lib/timingRouter": { router: routerStub },
    "@/library/routes": {
      ...routesStub,
      pushOrUncover: `(href, underneath) => globalThis.__covered.events.push(underneath ? "uncovers" : "push " + href)`,
    },
  }),
);

beforeEach(() => {
  Object.assign(app, { shown: true, path: "/", params: {} });
  app.events.length = 0;
});

const goTo = () => {
  const song = { id: 7, albumId: 2, artistIds: [3] } as unknown as SongRow;
  return songMenuEntriesNow({ kind: "track", items: [{ song }] }, {}, false, {
    favorites: new Set(),
    disliked: new Set(),
  } as unknown as Parameters<typeof songMenuEntriesNow>[3])
    .map(({ action }) => action)
    .filter((action) => action.startsWith("goTo"));
};

test("over Now Playing a song's menu leads to its artist and album, their page underneath or not", () => {
  for (const path of ["/", "/library/artist/3", "/library/album/2"]) {
    app.path = path;
    assert.deepEqual(goTo(), ["goToAlbum", "goToArtist"], path);
  }
});

test("with Now Playing closed the menu leaves out the page you're on", () => {
  app.shown = false;
  app.path = "/library/artist/3";
  assert.deepEqual(goTo(), ["goToAlbum"]);
  app.path = "/library/album/2";
  assert.deepEqual(goTo(), ["goToArtist"]);
});

test("a streamed song leads to its artist's YouTube Music page underneath", () => {
  Object.assign(app, { path: "/library/yt-artist/by-name", params: { name: "Ktlyn" } });
  const link = () => {
    const { pathname, params } = routeInSight();
    return streamedArtistLink(["Ktlyn"], {
      libraryArtist: () => null,
      enabled: true,
      here: pathname,
      ytArtistHere: yt.ytArtistPageHere(pathname, params),
    });
  };
  assert.deepEqual(link(), { kind: "open", target: { kind: "yt", name: "Ktlyn" } });
  app.shown = false;
  assert.deepEqual(link(), { kind: "here" });
});

test("a link over Now Playing to the Library page underneath uncovers it; any other opens", () => {
  app.path = "/library/artist/3";
  library.openArtist(3);
  library.openArtist(4);
  app.path = "/library/album/2";
  library.openAlbum(2);
  assert.deepEqual(app.events, ["uncovers", "push /library/artist/4", "uncovers"]);
  // With nothing to uncover, a link always answers.
  app.events.length = 0;
  app.shown = false;
  library.openAlbum(2);
  assert.deepEqual(app.events, ["push /library/album/2"]);
});

test("a link over Now Playing to the YouTube Music page underneath uncovers it; any other opens", () => {
  Object.assign(app, { path: "/library/yt-artist/UC1", params: { name: "Ktlyn" } });
  yt.openYtArtistNamed("ktlyn");
  yt.openYtArtist("UC1", "Ktlyn");
  yt.openYtArtistNamed("Chic");
  // Their Songs page isn't the artist's own.
  app.path = "/library/yt-artist/UC1/songs";
  yt.openYtArtistNamed("Ktlyn");
  Object.assign(app, { path: "/library/yt-album/MPREb_a", params: {} });
  yt.openYtAlbum("MPREb_a");
  assert.deepEqual(app.events, [
    "uncovers",
    "uncovers",
    "push /library/yt-artist/by-name?name=Chic",
    "push /library/yt-artist/by-name?name=Ktlyn",
    "uncovers",
  ]);
});
