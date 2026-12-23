import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

/** The phone and Wave around the shortcuts: the native inbox, the screen, and the last session. */
const phone = {
  pending: null as string | null,
  state: "active",
  listeners: new Set<() => void>(),
  path: "/",
  tabs: ["index", "search"],
  playerShown: false,
  /** Whether a list has songs checked. */
  selecting: false,
  /** Whether Favorites has a song that can play. */
  playable: true,
  restored: Promise.withResolvers<void>(),
  shuffled: Promise.withResolvers<void>(),
  events: [] as string[],
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __shortcuts: phone });
const p = "globalThis.__shortcuts";
const says = (what: string) => `() => { ${p}.events.push("${what}"); }`;
const listen = `(name, listener) => {
  ${p}.listeners.add(listener);
  return { remove: () => ${p}.listeners.delete(listener) };
}`;

const urls = [
  "./launcherShortcuts.ts",
  "../chrome/openTab.ts",
  "../nowPlaying/leaveNowPlaying.ts",
].map((file) => import.meta.resolve(file));
const load = () =>
  loadWithStubs<[typeof import("./launcherShortcuts.ts")]>(
    [urls[0]!],
    stubImports(urls, /^(@wave\/core|react|@\/chrome\/openTab|@\/nowPlaying\/leaveNowPlaying)$/, {
      "react-native": {
        AppState: `{ get currentState() { return ${p}.state; }, addEventListener: ${listen} }`,
      },
      "@/native/waveNative": {
        WaveNative: `{
            takeLauncherShortcut() { const next = ${p}.pending; ${p}.pending = null; return next; },
            addListener: ${listen},
          }`,
      },
      "@/lib/timingRouter": {
        router: `{
            navigate: (href) => ${p}.events.push("go " + href),
            dismissTo: (href) => ${p}.events.push("back to " + href),
            back: ${says("back")},
          }`,
      },
      "@/library/routes": { currentPath: `() => ${p}.path` },
      "@/library/playFavorites": {
        shuffleAllFavorites: `async () => {
            ${p}.events.push("shuffle");
            await ${p}.shuffled.promise;
            return ${p}.playable;
          }`,
      },
      "@/nowPlaying/sheet": {
        isNowPlayingShown: `() => ${p}.playerShown`,
        closeNowPlayingForLink: `(go) => { ${p}.events.push("player leaves"); go(); }`,
      },
      "@/overlay/overlay": { dismissAllOverlays: says("cards close") },
      "@/selection/selection": {
        endSelection: `() => { if (${p}.selecting) ${p}.events.push("selection ends"); ${p}.selecting = false; }`,
      },
      "@/share/songShare": { closeSongShare: "() => {}" },
      "@/playback/PlaybackPersistence": {
        savedQueueSettled: `{ then: (...on) => ${p}.restored.promise.then(...on) }`,
      },
      "@/search/focusRequest": { requestSearchFocus: says("keyboard") },
      "@/settings/tabBar": { getTabBar: `() => ${p}.tabs` },
    }),
  );
const [{ useLauncherShortcuts }] = await load();

const tell = (): void => {
  for (const listener of phone.listeners) listener();
};
const pick = (shortcut: string): void => {
  phone.pending = shortcut;
  tell();
};
function Root({ ready }: { ready: boolean }) {
  useLauncherShortcuts(ready);
  return null;
}
const render = (ready: boolean, tree?: ReactTestRenderer): ReactTestRenderer => {
  let shown = tree;
  act(() => {
    if (shown === undefined) shown = create(createElement(Root, { ready }));
    else shown.update(createElement(Root, { ready }));
  });
  return shown!;
};
const heard = async (): Promise<readonly string[]> => {
  for (let turn = 0; turn < 5; turn++) await setImmediate();
  return phone.events.splice(0);
};

let clock = 0;
performance.now = () => clock;
beforeEach(() => {
  Object.assign(phone, {
    pending: null,
    state: "active",
    path: "/",
    tabs: ["index", "search"],
    playerShown: false,
    selecting: false,
    playable: true,
    restored: Promise.withResolvers<void>(),
    shuffled: Promise.withResolvers<void>(),
  });
  phone.restored.resolve();
  phone.shuffled.resolve();
  phone.events.length = 0;
  // Picks of different tests are never a double tap.
  clock += 10_000;
});

test("Search from a cold start waits for the Library's screens and the foreground, and runs once", async () => {
  phone.pending = "search";
  phone.state = "background";
  const tree = render(false);
  render(true, tree);
  assert.deepEqual(await heard(), []);
  phone.state = "active";
  tell();
  tell();
  assert.deepEqual(await heard(), ["cards close", "keyboard", "go /search"]);
  // The screen again after a rotation or a return: the inbox has nothing left.
  act(() => tree.unmount());
  const again = render(true);
  assert.deepEqual(await heard(), []);
  act(() => again.unmount());
  assert.equal(phone.listeners.size, 0);
});

test("Search comes into sight from a page over the tabs and from under Now Playing", async () => {
  const tree = render(true);
  phone.path = "/library/album/7";
  pick("search");
  assert.deepEqual(await heard(), ["cards close", "keyboard", "back to /search"]);
  Object.assign(phone, { path: "/search", playerShown: true });
  pick("search");
  assert.deepEqual(await heard(), ["cards close", "player leaves", "keyboard", "go /search"]);
  act(() => tree.unmount());
});

test("a selection ends before Search or Favorites opens over it, and stays while songs only start", async () => {
  const tree = render(true);
  phone.selecting = true;
  pick("search");
  assert.deepEqual(await heard(), ["selection ends", "cards close", "keyboard", "go /search"]);
  phone.selecting = true;
  pick("shuffleFavorites");
  assert.deepEqual(await heard(), ["shuffle"]);
  clock += 5_000;
  phone.playable = false;
  pick("shuffleFavorites");
  assert.deepEqual(await heard(), [
    "shuffle",
    "selection ends",
    "cards close",
    "go /library/favorites",
  ]);
  act(() => tree.unmount());
});

test("Shuffle Favorites starts once the last session's queue is back, leaving the screen alone", async () => {
  phone.restored = Promise.withResolvers();
  phone.pending = "shuffleFavorites";
  const tree = render(true);
  assert.deepEqual(await heard(), []);
  phone.restored.resolve();
  assert.deepEqual(await heard(), ["shuffle"]);
  act(() => tree.unmount());
});

test("two quick taps on Shuffle Favorites start one queue; a later one starts another", async () => {
  phone.shuffled = Promise.withResolvers();
  const tree = render(true);
  pick("shuffleFavorites");
  clock += 5_000;
  pick("shuffleFavorites");
  phone.shuffled.resolve();
  assert.deepEqual(await heard(), ["shuffle"]);
  pick("shuffleFavorites");
  clock += 300;
  pick("shuffleFavorites");
  assert.deepEqual(await heard(), ["shuffle"]);
  clock += 1_000;
  pick("shuffleFavorites");
  assert.deepEqual(await heard(), ["shuffle"]);
  act(() => tree.unmount());
});

test("with nothing to play, Shuffle Favorites opens Favorites: its tab when the bar has it", async () => {
  phone.playable = false;
  const tree = render(true);
  pick("shuffleFavorites");
  assert.deepEqual(await heard(), ["shuffle", "cards close", "go /library/favorites"]);
  clock += 5_000;
  phone.path = "/library/favorites";
  pick("shuffleFavorites");
  assert.deepEqual(await heard(), ["shuffle", "cards close"]);
  clock += 5_000;
  Object.assign(phone, { tabs: ["index", "favorites"], path: "/settings" });
  pick("shuffleFavorites");
  assert.deepEqual(await heard(), ["shuffle", "cards close", "back to /favorites"]);
  act(() => tree.unmount());
});

test("a Recap, whose music borrows the queue, closes for Shuffle Favorites", async () => {
  phone.path = "/recap/2026-11";
  const tree = render(true);
  pick("shuffleFavorites");
  assert.deepEqual(await heard(), ["back", "shuffle"]);
  act(() => tree.unmount());
});
