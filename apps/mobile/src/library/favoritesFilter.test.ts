import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// Albums and Artists each keep their Favorites pill on this phone, off until turned on, and
// never sync it with the Wave account (#2069, spec #2067).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type Filter = typeof import("./favoritesFilter.ts");

/** What a setting was made with and what it holds, as the stub keeps it. */
interface Kept {
  readonly key: string;
  readonly synced: boolean;
  readonly stored: () => string | null;
}

let loads = 0;

/** The module loaded fresh, over a store that holds [stored] by key. */
const load = async (
  stored: Readonly<Record<string, string>> = {},
): Promise<{ filter: Filter; kept: Kept[] }> => {
  const n = ++loads;
  (globalThis as { __waveStored?: Record<string, string> }).__waveStored = { ...stored };
  const setting = stubModule(`
    // ${n}
    import { useSyncExternalStore } from ${JSON.stringify(import.meta.resolve("react"))};
    export const kept = [];
    export const persistedSetting = ({ key, read, write, synced = false }) => {
      const store = globalThis.__waveStored;
      let value = read(store[key] ?? null);
      const listeners = new Set();
      kept.push({ key, synced, stored: () => store[key] ?? null });
      const subscribe = (listener) => { listeners.add(listener); return () => listeners.delete(listener); };
      return {
        get: () => value,
        set: (next) => {
          value = next;
          const text = write(next);
          if (text === null) delete store[key]; else store[key] = text;
          for (const listener of listeners) listener();
        },
        useValue: () => useSyncExternalStore(subscribe, () => value),
      };
    };
  `);
  const [filter, { kept }] = await loadWithStubs<[Filter, { kept: Kept[] }]>(
    [`${import.meta.resolve("./favoritesFilter.ts")}?${n}`, setting],
    { ...nativeStubs(), "@/lib/persistedSetting": setting },
  );
  return { filter, kept };
};

/** A screen rendered with its pill, and the pill as it last saw it. */
const render = (filter: Filter, screen: "albums" | "artists") => {
  const seen: { pill?: ReturnType<Filter["useFavoritesFilter"]> } = {};
  const Screen = () => {
    seen.pill = filter.useFavoritesFilter(screen);
    return null;
  };
  act(() => {
    create(createElement(Screen));
  });
  return seen;
};

test("both pills start off", async () => {
  const { filter } = await load();
  assert.equal(render(filter, "albums").pill?.on, false);
  assert.equal(render(filter, "artists").pill?.on, false);
});

test("each screen keeps its own pill: turning Albums' on leaves Artists' off", async () => {
  const { filter } = await load();
  const albums = render(filter, "albums");
  const artists = render(filter, "artists");
  act(() => albums.pill?.toggle());
  assert.equal(albums.pill?.on, true);
  assert.equal(artists.pill?.on, false);
  act(() => albums.pill?.toggle());
  assert.equal(albums.pill?.on, false);
});

test("a pill turned on is still on the next time Wave opens", async () => {
  const first = await load();
  const artists = render(first.filter, "artists");
  act(() => artists.pill?.toggle());
  const stored = Object.fromEntries(first.kept.map((setting) => [setting.key, setting.stored()]));
  const again = await load(
    Object.fromEntries(Object.entries(stored).filter(([, value]) => value !== null)) as Record<
      string,
      string
    >,
  );
  assert.equal(render(again.filter, "artists").pill?.on, true);
  assert.equal(render(again.filter, "albums").pill?.on, false);
});

test("the pills stay on this phone: neither syncs with the Wave account", async () => {
  const { filter, kept } = await load();
  render(filter, "albums");
  render(filter, "artists");
  assert.equal(new Set(kept.map((setting) => setting.key)).size, 2);
  assert.ok(kept.every((setting) => !setting.synced));
});
