import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { makeExternalStore } from "@wave/client/externalStore";
import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

// YouTube Music's pages as a release has them, opened offline: they follow the phone back online
// while they stay on screen (#2638).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const phone = {
  connected: makeExternalStore(false),
  /** The pages asked for, each answered by the test. */
  asked: [] as ((page: unknown) => void)[],
  /** What waits for the player's flight to land; undefined while none is on its way. */
  landed: undefined as (() => void)[] | undefined,
  settled: true,
  artist: { status: "ready", saved: null, failure: null } as unknown,
};
Object.assign(globalThis, { __backOnline: phone });
const shared = "globalThis.__backOnline";

const MODULES = ["./YtSongList.tsx", "./artistPage.ts", "./artistSection.ts"].map((path) =>
  import.meta.resolve(path),
);
const network = {
  online: `() => ${shared}.connected.get()`,
  subscribeConnectivity: `(listener) => ${shared}.connected.subscribe(listener)`,
};
const FAKES = {
  "@/native/waveNative": network,
  "@/lib/screenTiming": {
    useScreenSettled: `() => ${shared}.settled`,
    useSettledOnce: `() => true`,
  },
  "@/lib/screenSight": { useScreenSight: `() => ({ visible: () => true })` },
  "@/settings/ytMusic": { useYtMusicEnabled: `() => true` },
  "@/settings/ytMobileData": { useYtOnlineAllowed: `() => true` },
  "@/library/hooks": {
    useAlbums: `() => []`,
    useArtists: `() => []`,
    useLoadedArtists: `() => null`,
  },
  "./askYtMusic": {
    askYtMusic: `() => new Promise((answer) => ${shared}.asked.push(answer))`,
  },
  "./knownYtPages": { keptYtList: `() => undefined`, keepYtList: `() => {}` },
  "./libraryFinder": { useLoadedLibraryFinder: `() => null`, useBuiltLibraryFinder: `() => null` },
  "@/nowPlaying/albumFlight": {
    albumFlightAloft: `() => ${shared}.landed !== undefined`,
    afterAlbumFlight: `(run) => ${shared}.landed !== undefined && (${shared}.landed.push(run), true)`,
  },
  "./artistSection": {
    useSavedYtArtist: `() => ({ state: ${shared}.artist, enabled: true, openedAt: 0, show() {} })`,
  },
  "./artistVisit": {
    createArtistVisits: `() => ({ visit: () => {
      const snapshot = { key: "justice", state: ${shared}.artist, openedAt: 0 };
      const reader = { subscribe: () => () => {}, snapshot: () => snapshot, tryAgain() {} };
      return { reader, hold: () => () => {}, update() {} };
    } })`,
  },
};
const REAL =
  /^(?:react|effect\/.*|@wave\/core|\.\/(?:artistPageOpening|beenOnline)|@wave\/client\/externalStore)$/;

const [{ useYtListPage }, { useYtArtistPage }, { useYtArtistSection }] = await loadWithStubs<
  [
    typeof import("./YtSongList.tsx"),
    typeof import("./artistPage.ts"),
    typeof import("./artistSection.ts"),
  ]
>(MODULES as never, stubImports(MODULES, REAL, FAKES), { compiled: true });

/** What [read] gives on a screen opened offline, live as the phone's connection changes. */
const opened = async <A>(read: () => A) => {
  phone.connected.set(false);
  phone.asked = [];
  let value: A;
  let tree: ReactTestRenderer | undefined;
  const Screen = () => {
    value = read();
    return null;
  };
  await act(() => {
    tree = create(createElement(Screen));
  });
  return {
    now: () => value,
    online: (connected: boolean) => act(async () => phone.connected.set(connected)),
    close: () => act(async () => tree?.unmount()),
  };
};

test("an album opened offline is read once the phone is back, and a later drop leaves it alone", async () => {
  const { Result } = await import("effect");
  const screen = await opened(() => useYtListPage("yt-album", "MPRE1"));
  assert.deepEqual(screen.now().load, { status: "quiet", reason: "offline" });
  await act(async () => screen.now().retry());
  assert.deepEqual(screen.now().load, { status: "quiet", reason: "offline" });
  assert.equal(phone.asked.length, 0);

  await screen.online(true);
  assert.equal(screen.now().load.status, "loading");
  assert.equal(phone.asked.length, 1);
  await act(async () => phone.asked[0]!(Result.succeed({ songs: [] })));
  assert.equal(screen.now().load.status, "loaded");

  await screen.online(false);
  assert.equal(screen.now().load.status, "loaded");
  await screen.online(true);
  assert.equal(phone.asked.length, 1, "a page read whole isn't read again");
  await screen.close();
});

test("an album the player flies to is asked for on the way and shows its songs once it landed (#3358)", async () => {
  const { Result } = await import("effect");
  phone.settled = false;
  try {
    const waits = await opened(() => useYtListPage("yt-album", "MPRE2"));
    await waits.online(true);
    assert.equal(phone.asked.length, 0, "without a flight it waits for the screen to settle");
    await waits.close();

    phone.landed = [];
    const flown = await opened(() => useYtListPage("yt-album", "MPRE3"));
    await flown.online(true);
    assert.equal(phone.asked.length, 1);
    await act(async () => phone.asked[0]!(Result.succeed({ songs: [] })));
    assert.equal(flown.now().load.status, "loading", "nothing renders in the middle of the flight");
    await act(async () => phone.landed!.forEach((run) => run()));
    assert.equal(flown.now().load.status, "loaded");
    await flown.close();
  } finally {
    Object.assign(phone, { landed: undefined, settled: true });
  }
});

test("an artist's page opened offline leaves the offline line once the phone is back", async () => {
  const screen = await opened(() => useYtArtistPage("UC1", "Justice"));
  assert.equal(screen.now().view?.note, "offline");
  await screen.online(true);
  assert.notEqual(screen.now().view?.note, "offline");
  await screen.online(false);
  assert.notEqual(screen.now().view?.note, "offline", "a drop doesn't take the page away");
  await screen.close();
});

test("a Library artist's online section follows the phone's connection", async () => {
  const albums: never[] = [];
  const held = new Set() as never;
  const screen = await opened(() => useYtArtistSection("Justice", 1, albums, true, held, true));
  assert.equal(screen.now().view?.note, "offline");
  await screen.online(true);
  assert.notEqual(screen.now().view?.note, "offline");
  await screen.online(false);
  assert.equal(screen.now().view?.note, "offline");
  await screen.close();
});
