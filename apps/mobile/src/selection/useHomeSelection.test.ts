import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement, Fragment, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type { ActionItems } from "../playback/actionTargets.ts";
import type { MixedItem } from "../playback/mixedItems.ts";
import type { HomeSelection } from "./useHomeSelection.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    // Android Back is the only native boundary needed by the selection hook.
    if (specifier === "@/overlay/back")
      return {
        url: "data:text/javascript,export const addScreenBackHandler = () => () => {};",
        shortCircuit: true,
      };
    if (specifier.startsWith("@/"))
      specifier = new URL(`../${specifier.slice(2)}.ts`, import.meta.url).href;
    if (specifier.startsWith(".") && existsSync(new URL(`${specifier}.ts`, context.parentURL)))
      specifier += ".ts";
    return nextResolve(specifier, context);
  },
});
const { useHomeSelection, useHomeTiles } = await import("./useHomeSelection.ts");
const { endSelection, selectAllInList, useSelectedTarget, useSelectionSummary } =
  await import("./selection.ts");
hooks.deregister();

const playlist = (id: number, name: string): MixedItem =>
  ({ kind: "playlist", item: { id, name } }) as unknown as MixedItem;

test("Home's selection takes the tiles Home shows now, each as last drawn", () => {
  let selection: HomeSelection;
  function Row({ items, home }: { items: readonly MixedItem[]; home: HomeSelection }) {
    useHomeTiles(home, items);
    return null;
  }
  function Home({ rows }: { rows: readonly (readonly MixedItem[])[] }) {
    const home = useHomeSelection();
    useLayoutEffect(() => {
      selection = home;
    });
    return createElement(
      Fragment,
      null,
      // oxlint-disable-next-line react/no-array-index-key -- a test row stays in its place
      rows.map((items, place) => createElement(Row, { key: place, items, home })),
    );
  }
  let selected: ActionItems | null = null;
  function Chrome() {
    const current = useSelectedTarget();
    useLayoutEffect(() => {
      selected = current;
    });
    return null;
  }
  const page = (rows: readonly (readonly MixedItem[])[]) =>
    createElement(Fragment, null, createElement(Home, { rows }), createElement(Chrome));
  const first = playlist(1, "First");
  const refreshedAway = playlist(2, "Refreshed away");
  const renamed = playlist(1, "First, renamed");
  const fresh = playlist(3, "Fresh");
  const gone = playlist(4, "In a row that goes");
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(page([[first, refreshedAway], [gone]]));
    });
    act(() => selection.start(first));
    // A refresh redraws the first row; the second row leaves Home.
    act(() => renderer!.update(page([[renamed, fresh]])));
    act(() => selectAllInList());
    // Playlists alone get the playlists' bar, each as last drawn.
    assert.deepEqual(selected, { kind: "playlist", items: [renamed.item, fresh.item] });
    assert.equal((selected as ActionItems & { items: readonly unknown[] }).items[0], renamed.item);
  } finally {
    act(() => renderer?.unmount());
    act(() => endSelection());
  }
});

test("Home's tiles of different kinds, checked across rows, get the mixed bar and no Select All", () => {
  let selection: HomeSelection;
  function Row({ items, home }: { items: readonly MixedItem[]; home: HomeSelection }) {
    useHomeTiles(home, items);
    return null;
  }
  function Home({ rows }: { rows: readonly (readonly MixedItem[])[] }) {
    const home = useHomeSelection();
    useLayoutEffect(() => {
      selection = home;
    });
    return createElement(
      Fragment,
      null,
      // oxlint-disable-next-line react/no-array-index-key -- a test row stays in its place
      rows.map((items, place) => createElement(Row, { key: place, items, home })),
    );
  }
  let selected: ActionItems | null = null;
  let summary: ReturnType<typeof useSelectionSummary> | null = null;
  function Chrome() {
    const current = useSelectedTarget();
    const counted = useSelectionSummary();
    useLayoutEffect(() => {
      selected = current;
      summary = counted;
    });
    return null;
  }
  const mix = playlist(1, "Mix");
  const artist = { kind: "artist", item: { id: 7, name: "Artist" } } as unknown as MixedItem;
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(
        createElement(
          Fragment,
          null,
          createElement(Home, { rows: [[mix], [artist]] }),
          createElement(Chrome),
        ),
      );
    });
    act(() => selection.start(artist));
    assert.deepEqual(selected, { kind: "artist", items: [artist.item] });
    act(() => selection.toggle(mix));
    // In the order checked, planned from what Home shows.
    assert.deepEqual(selected, { kind: "mixed", items: [artist, mix], readOnAction: true });
    assert.deepEqual(summary, { count: 2, selectAll: false, all: false });
  } finally {
    act(() => renderer?.unmount());
    act(() => endSelection());
  }
});

// Home hands one selection to every section (#1423): a Home render that changes nothing
// selected must hand them the same one, or every section renders again with it.
test("Home's selection keeps its identity across a render that selects nothing", () => {
  const seen: HomeSelection[] = [];
  function Home() {
    const home = useHomeSelection();
    useLayoutEffect(() => {
      seen.push(home);
    });
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(createElement(Home));
  });
  act(() => renderer?.update(createElement(Home)));
  assert.equal(seen.length, 2);
  assert.equal(seen[1], seen[0]);
  act(() => renderer?.unmount());
});

test("Home's selection changes when a tile is selected", () => {
  const seen: HomeSelection[] = [];
  function Home() {
    const home = useHomeSelection();
    useLayoutEffect(() => {
      seen.push(home);
    });
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(createElement(Home));
    });
    act(() => seen[0]!.start(playlist(1, "First")));
    const last = seen.at(-1)!;
    assert.notEqual(last, seen[0]);
    assert.equal(last.selecting, true);
  } finally {
    act(() => renderer?.unmount());
    act(() => endSelection());
  }
});

// A return to Home re-runs every part's layout effects (#1590): reporting tiles must compute no
// key while nothing is selected, and a part's drawing registers once.
test("Home's tiles report themselves without computing a key until a selection starts", () => {
  let reads = 0;
  // A tile that counts how often its kind is read, which keying it does.
  const counted = (id: number): MixedItem => {
    const item = { item: { id, name: `Playlist ${id}` } };
    Object.defineProperty(item, "kind", {
      // Not enumerable: React's dev-mode prop diff would read it.
      enumerable: false,
      get: () => {
        reads += 1;
        return "playlist";
      },
    });
    return item as unknown as MixedItem;
  };
  let selection: HomeSelection;
  function Row({ items, home }: { items: readonly MixedItem[]; home: HomeSelection }) {
    useHomeTiles(home, items);
    return null;
  }
  function Home({ rows }: { rows: readonly (readonly MixedItem[])[] }) {
    const home = useHomeSelection();
    useLayoutEffect(() => {
      selection = home;
    });
    return createElement(
      Fragment,
      null,
      // oxlint-disable-next-line react/no-array-index-key -- a test row stays in its place
      rows.map((items, place) => createElement(Row, { key: place, items, home })),
    );
  }
  const first = [counted(1), counted(2)];
  const second = [counted(3)];
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(createElement(Home, { rows: [first, second] }));
    });
    act(() => renderer!.update(createElement(Home, { rows: [[counted(4), ...first], second] })));
    assert.equal(reads, 0);
    act(() => selection.start(first[0]!));
    act(() => selectAllInList());
    assert.ok(reads > 0);
  } finally {
    act(() => renderer?.unmount());
    act(() => endSelection());
  }
});

test("a part of Home registers its tiles once per drawing and leaves once", () => {
  const calls: string[] = [];
  const home = {
    show: (_part: object, items: readonly MixedItem[]) => calls.push(`show ${items.length}`),
    hide: () => calls.push("hide"),
  } as unknown as HomeSelection;
  // [label] changes to render the row again with the same tiles.
  function Row({ items }: { items: readonly MixedItem[]; label: string }) {
    useHomeTiles(home, items);
    return null;
  }
  const items = [playlist(1, "First")];
  let renderer: ReactTestRenderer | undefined;
  act(() => {
    renderer = create(createElement(Row, { items, label: "a" }));
  });
  // A render that draws the same tiles registers nothing again.
  act(() => renderer!.update(createElement(Row, { items, label: "b" })));
  assert.deepEqual(calls, ["show 1"]);
  act(() =>
    renderer!.update(createElement(Row, { items: [...items, playlist(2, "Two")], label: "b" })),
  );
  assert.deepEqual(calls, ["show 1", "hide", "show 2"]);
  act(() => renderer!.unmount());
  assert.deepEqual(calls, ["show 1", "hide", "show 2", "hide"]);
});
