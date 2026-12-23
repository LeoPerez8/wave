import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { loadWithStubs, stubModule } from "../perf/renderHarness.ts";

/** The native inbox: a link waits there until taken, once. */
const phone = {
  pending: null as string | null,
  listeners: new Set<() => void>(),
  playerShown: false,
  events: [] as string[],
};
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, __openedLinks: phone });

const [{ useOpenedLinks }] = await loadWithStubs<[typeof import("./openedLinks.ts")]>(
  [import.meta.resolve("./openedLinks.ts")],
  {
    "expo-router": stubModule(`
      export const router = { navigate: (href) => globalThis.__openedLinks.events.push(href) };
    `),
    "@/native/waveNative": stubModule(`
      const phone = globalThis.__openedLinks;
      export const WaveNative = {
        takeOpenedLink() { const link = phone.pending; phone.pending = null; return link; },
        addListener(name, listener) {
          if (name !== "onLinkOpened") throw new Error(name);
          phone.listeners.add(listener);
          return { remove: () => phone.listeners.delete(listener) };
        },
      };
    `),
    "@/nowPlaying/sheet": stubModule(`
      const phone = globalThis.__openedLinks;
      export const isNowPlayingShown = () => phone.playerShown;
      export const closeNowPlayingForLink = (go) => { phone.events.push("player leaves"); go(); };
    `),
  },
);

const arrives = (link: string): void => {
  phone.pending = link;
  for (const listener of phone.listeners) listener();
};
function Root({ ready }: { ready: boolean }) {
  useOpenedLinks(ready);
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

test("a link that comes while Wave starts opens its page once Wave is ready, exactly once", () => {
  phone.events.length = 0;
  arrives("wave:///library/album/7");
  const tree = render(false);
  assert.deepEqual(phone.events, []);
  render(true, tree);
  render(true, tree);
  assert.deepEqual(phone.events, ["/library/album/7"]);
  act(() => tree.unmount());
});

test("a link reaching an open Wave opens at once, with Now Playing out of its way", () => {
  phone.events.length = 0;
  const tree = render(true);
  arrives("wave://settings/library");
  phone.playerShown = true;
  arrives("wave://playlist-invite/a");
  assert.deepEqual(phone.events, ["/settings/library", "player leaves", "/playlist-invite/a"]);
  act(() => tree.unmount());
  assert.equal(phone.listeners.size, 0);
});
