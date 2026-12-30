import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// A played artist is drawn on Home's DJ card and Most played artists: a visit
// elsewhere and back, or a screen settling, changes nothing it draws, so it
// isn't drawn again for them (#1439). An online artist still gets its photo
// once Home is in sight and settled.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const harness = {
  onLoad: undefined as (() => void) | undefined,
  hold: undefined as Promise<void> | undefined,
  visible: true,
  online: true,
  settled: false,
  sightListeners: new Set<(visible: boolean) => void>(),
  settleListeners: new Set<() => void>(),
  loads: [] as string[],
  clear: () => {},
};
Object.assign(globalThis, { __playedArtistTest: harness });

const show = (visible: boolean): void => {
  harness.visible = visible;
  for (const listener of harness.sightListeners) listener(visible);
};
const settle = (settled: boolean): void => {
  harness.settled = settled;
  for (const listener of harness.settleListeners) listener();
};

const react = JSON.stringify(import.meta.resolve("react"));
const t = "globalThis.__playedArtistTest";
const component = (name: string) => stubModule(`export const ${name} = "${name}";`);
const [{ usePlayedArtist }] = await loadWithStubs<[typeof import("./PlayedEntityViews.tsx")]>(
  [import.meta.resolve("./PlayedEntityViews.tsx")],
  {
    ...nativeStubs(),
    "@/library/portraitCache": stubModule(`
      const cache = new Map();
      let epoch = 0;
      const listeners = new Set();
      export const portraitGeneration = {
        get: () => epoch,
        subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn); },
      };
      ${t}.clear = () => { epoch++; cache.clear(); for (const fn of listeners) fn(); };
      export const knownPortrait = key => cache.get(key);
      export const portraitWriter = key => { const at = epoch; return url => { if (at === epoch) cache.set(key,url); }; };
      export const restorePortraits = async () => {};
    `),
    "@/lib/screenSight": stubModule(
      `const sight = {
         visible: () => ${t}.visible,
         subscribe: (listener) => {
           ${t}.sightListeners.add(listener);
           return () => ${t}.sightListeners.delete(listener);
         },
       };
       export const useScreenSight = () => sight;`,
    ),
    "@/lib/timing": stubModule(
      `export const isScreenSettled = () => ${t}.settled;
       export const onScreenSettled = (listener) => {
         ${t}.settleListeners.add(listener);
         return () => ${t}.settleListeners.delete(listener);
       };`,
    ),
    // As the app has it: settled while in sight and the screen's timing settled.
    "@/lib/screenTiming": stubModule(
      `import { useCallback, useSyncExternalStore } from ${react};
       import { useScreenSight } from "@/lib/screenSight";
       import { isScreenSettled, onScreenSettled } from "@/lib/timing";
       export const useScreenSettled = () => {
         const sight = useScreenSight();
         const subscribe = useCallback((listener) => {
           const stopSettled = onScreenSettled(listener);
           const stopSight = sight.subscribe(listener);
           return () => { stopSettled(); stopSight(); };
         }, [sight]);
         return useSyncExternalStore(subscribe, () => sight.visible() && isScreenSettled());
       };`,
    ),
    "@/native/waveNative": stubModule(`export const online = () => ${t}.online;`),
    "./playedEntityOpening": stubModule(
      `export const loadPlayedArtistImage = async (name) => {
         ${t}.loads.push(name);
         ${t}.onLoad?.();
         await ${t}.hold;
         if (name === "Failed") throw new Error("Network unavailable");
         return "photo:" + name;
       };
       export const openPlayedRelease = async () => "opened";`,
    ),
    "@wave/client/artworkUri": stubModule(`export const artworkUri = () => undefined;`),
    "@/catalog/cards/AlbumCard": component("AlbumCard"),
    "@/catalog/cards/ArtistCard": component("ArtistCard"),
    "@/catalog/NameRow": component("NameRow"),
    "@/search/ArtworkRow": component("ArtworkRow"),
    "@/library/routes": stubModule(
      `export const openAlbum = () => {}, openArtist = () => {}, prefetchAlbum = () => {};`,
    ),
    "@/library/runtime": stubModule(`export const appRuntime = { runPromise: async () => [] };`),
    "@/localisation/localisation": stubModule(`export const currentLocalisation = () => ({});`),
    "@/overlay/alert": stubModule(`export const showMessage = async () => {};`),
    "@/playback/ActionsMenu": stubModule(
      `export const openAlbumActions = () => {}, openArtistActions = () => {};`,
    ),
    "@/settings/ytMusic": stubModule(
      `export const useYtMusicEnabled = () => true, ytMusicEnabled = () => true;`,
    ),
    "@/library/pageOpening": stubModule(`export const openPageFor = async () => true;`),
    "@/ytmusic/searchAllowance": stubModule(
      "export const withSearchTurn = (_, __, effect) => effect;",
    ),
    "@/ytmusic/YtMusic": stubModule(`export const YtMusic = {};`),
  },
);

type Artist = Parameters<typeof usePlayedArtist>[0];

/** Draws [artist] as a played artist; counts its renders and keeps what it last drew. */
const draw = async (artist: Artist) => {
  let renders = 0;
  let pending = false;
  let image: ReturnType<typeof usePlayedArtist>["image"] | undefined;
  const drew = (row: ReturnType<typeof usePlayedArtist>) => {
    image = row.image;
    pending = row.awaitingPhoto;
  };
  function Face() {
    renders++;
    drew(usePlayedArtist(artist));
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(Face));
  });
  return {
    renders: () => renders,
    pending: () => pending,
    image: () => image,
    close: () => act(() => renderer!.unmount()),
  };
};

/** Lets a started photo lookup answer and its result render. */
const answered = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

/** Hides Home and shows it again, as a Settings push and pop or a tab switch does. */
const visit = async () => {
  await act(() => show(false));
  await act(() => show(true));
};

test("an offline portrait can print immediately without a lookup", async () => {
  harness.online = false;
  const face = await draw({ name: "Offline", online: true } as unknown as Artist);
  try {
    await act(() => settle(true));
    assert.equal(face.pending(), false);
    assert.deepEqual(harness.loads, []);
  } finally {
    await face.close();
    harness.online = true;
    settle(false);
  }
});

test("a failed portrait lookup releases the Recap capture", async () => {
  const face = await draw({ name: "Failed", online: true } as unknown as Artist);
  try {
    assert.equal(face.pending(), true);
    await act(() => settle(true));
    await answered();
    assert.equal(face.pending(), false);
  } finally {
    await face.close();
    harness.loads.length = 0;
    settle(false);
  }
});

test("a Library artist isn't drawn again on a visit elsewhere or as Home settles", async () => {
  const library = { id: 3, name: "Library Artist" } as unknown as Artist;
  const face = await draw(library);
  try {
    const drawn = face.renders();
    await act(() => settle(true));
    await visit();
    await act(() => settle(false));
    await act(() => settle(true));
    assert.equal(face.renders(), drawn);
  } finally {
    await face.close();
    settle(false);
  }
});

test("an online artist gets its photo once settled, then isn't drawn again for a visit", async () => {
  const streamed = { name: "Online Artist", online: true } as unknown as Artist;
  const face = await draw(streamed);
  try {
    await answered();
    assert.deepEqual(harness.loads, [], "no lookup before Home settles");
    await act(() => settle(true));
    await answered();
    assert.deepEqual(harness.loads, ["Online Artist"]);
    assert.equal((face.image() as { imageUrl: string | null }).imageUrl, "photo:Online Artist");
    const drawn = face.renders();
    await visit();
    await answered();
    await act(() => settle(false));
    await act(() => settle(true));
    await answered();
    assert.equal(face.renders(), drawn);
    assert.equal((face.image() as { imageUrl: string | null }).imageUrl, "photo:Online Artist");
  } finally {
    await face.close();
    settle(false);
  }
});

test(
  "a large DJ grid leaves room for Search and drops unseen photo work",
  { timeout: 10000 },
  async () => {
    harness.loads.length = 0;
    const hold = Promise.withResolvers<void>();
    harness.hold = hold.promise;
    const resumed = Promise.withResolvers<void>();
    harness.onLoad = () => {
      if (harness.loads.length === 120) resumed.resolve();
    };
    let grid!: ReactTestRenderer;
    function Face({ id, active }: { id: number; active: boolean }) {
      usePlayedArtist({ name: "Grid " + id, online: true } as unknown as Artist, active);
      return null;
    }
    const tiles = (active: boolean) =>
      createElement(
        "grid",
        null,
        Array.from({ length: 120 }, (_, id) => createElement(Face, { id, active, key: id })),
      );
    try {
      await act(() => {
        grid = create(tiles(true));
      });
      await act(() => settle(true));
      await answered();
      assert.equal(harness.loads.length, 2);
      // The DJ search covers the grid while the route stays visible.
      await act(() => grid.update(tiles(false)));
      await act(async () => {
        hold.resolve();
        await hold.promise;
      });
      assert.equal(harness.loads.length, 2);
      await act(async () => {
        grid.update(tiles(true));
      });
      await act(() => resumed.promise);
      assert.equal(new Set(harness.loads).size, 120);
    } finally {
      hold.resolve();
      harness.hold = undefined;
      harness.onLoad = undefined;
      await act(() => grid.unmount());
      settle(false);
      show(true);
    }
  },
);

test("a remounted artist shows the saved portrait before settling, including offline", async () => {
  harness.loads.length = 0;
  const artist = { name: "Repeated", online: true } as unknown as Artist;
  const first = await draw(artist);
  await act(() => settle(true));
  await answered();
  await first.close();
  settle(false);
  harness.online = false;
  const next = await draw(artist);
  try {
    assert.equal((next.image() as { imageUrl: string }).imageUrl, "photo:Repeated");
    assert.equal(next.pending(), false);
    assert.equal(next.renders(), 1);
    assert.deepEqual(harness.loads, ["Repeated"]);
  } finally {
    await next.close();
    harness.online = true;
  }
});

test("clearing removes mounted photos and rejects a pending portrait", async () => {
  harness.loads.length = 0;
  const first = await draw({ name: "Drawn", online: true } as unknown as Artist);
  await act(() => settle(true));
  await answered();
  const hold = Promise.withResolvers<void>();
  harness.hold = hold.promise;
  const waiting = await draw({ name: "Waiting", online: true } as unknown as Artist);
  try {
    await answered();
    assert.deepEqual(harness.loads, ["Drawn", "Waiting"]);
    await act(() => harness.clear());
    hold.resolve();
    await answered();
    for (const face of [first, waiting])
      assert.equal((face.image() as { imageUrl: string | null }).imageUrl, null);
    assert.deepEqual(harness.loads, ["Drawn", "Waiting"]);
  } finally {
    hold.resolve();
    harness.hold = undefined;
    await first.close();
    await waiting.close();
    settle(false);
  }
});

test("a tile inactive at Clear looks up its photo on reactivation without another settle", async () => {
  harness.loads.length = 0;
  const artist = { name: "Reactivated", online: true } as unknown as Artist;
  function Tile({ active }: { active: boolean }) {
    usePlayedArtist(artist, active);
    return null;
  }
  let tree!: ReactTestRenderer;
  try {
    await act(() => {
      settle(true);
      tree = create(createElement(Tile, { active: false }));
    });
    await act(() => harness.clear());
    assert.deepEqual(harness.loads, []);
    await act(() => tree.update(createElement(Tile, { active: true })));
    await answered();
    assert.deepEqual(harness.loads, ["Reactivated"]);
  } finally {
    await act(() => tree.unmount());
    settle(false);
  }
});
