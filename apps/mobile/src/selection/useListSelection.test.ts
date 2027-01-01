import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement, Fragment, useLayoutEffect, useMemo } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { selectableRows, ytArtistPageOpening, type YtArtistSection } from "@wave/core";
import type { NativeYtSong } from "../native/waveYtMusic.ts";
import type { ActionItems } from "../playback/actionTargets.ts";
import type { ListSelection } from "./useListSelection.ts";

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
const { useListSelection } = await import("./useListSelection.ts");
const {
  dragSelectBegan,
  endSelection,
  endSelectionIn,
  selectAllInList,
  useIsSelecting,
  useSelectedTarget,
  useSelectionBarTarget,
  useSelectionSummary,
  touchBegan,
} = await import("./selection.ts");
hooks.deregister();

const song = (videoId: string): NativeYtSong => ({
  videoId,
  title: videoId,
  artists: ["Artist"],
  album: null,
  durationMs: 180000,
  artworkUrl: null,
  albumId: null,
  explicit: false,
});
const songs = [song("first"), song("second")];
const state: YtArtistSection<NativeYtSong> = {
  status: "ready",
  failure: null,
  saved: {
    outcome: "found",
    checkedAt: 1000,
    browseId: "artist",
    page: { name: "Artist", songs, allSongs: songs, albums: [], singles: [], channelId: null },
  },
};
const context = {
  enabled: true,
  now: 1000,
  settled: true,
  online: true,
  librarySong: () => null,
  libraryAlbum: () => null,
};
type Item = { readonly ytSong: NativeYtSong };
const keyOf = (item: Item) => item.ytSong.videoId;
const target = (items: readonly Item[]): ActionItems => ({ kind: "track", items });

test("a playlist keeps checked copies across a drag, a reorder and a refresh", () => {
  let selection: ListSelection<Item>;
  let summary: ReturnType<typeof useSelectionSummary>;
  let selected: ActionItems | null;
  const gone = { ytSong: song("gone") };
  const items = [{ ytSong: songs[0]! }, gone, { ytSong: songs[1]! }];
  function List({ order, partial }: { order: Item[]; partial?: boolean }) {
    const rows = useMemo(() => selectableRows(order, keyOf, (item) => item !== gone), [order]);
    const current = useListSelection({
      items: rows,
      keyOf,
      target,
      reconcile: partial ? undefined : rows.retain,
    });
    const status = useSelectionSummary();
    const actions = useSelectedTarget();
    useLayoutEffect(() => {
      selection = current;
      summary = status;
      selected = actions;
    });
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(createElement(List, { order: items }));
    });
    act(() => selection.start(items[2]!));
    assert.deepEqual(selected!, target([items[2]!]));
    assert.equal(summary!.all, false);
    act(() => dragSelectBegan());
    act(() => selection.set({ keys: new Set(["second", "first"]) }, true));
    assert.deepEqual(selected!, target([items[0]!, items[2]!]));
    act(() => renderer!.update(createElement(List, { order: [...items].reverse() })));
    assert.deepEqual(selected!, target([items[2]!, items[0]!]));
    act(() => renderer!.update(createElement(List, { order: [], partial: true })));
    assert.equal(summary!.count, 2);
    act(() => renderer!.update(createElement(List, { order: [items[2]!] })));
    assert.deepEqual(summary!, { count: 1, all: true, selectAll: true });
    act(() => renderer!.update(createElement(List, { order: items })));
    assert.deepEqual(selected!, target([items[2]!]));
    act(() => selectAllInList());
    act(() => dragSelectBegan());
    const drag = selection!.selection!;
    act(() => renderer!.update(createElement(List, { order: [gone, items[0]!] })));
    act(() => selection.set(drag));
    act(() => selection.set(drag, true));
    assert.deepEqual(selected!, target([items[0]!]));
    assert.deepEqual(summary!, { count: 1, all: true, selectAll: true });
    act(() => selectAllInList());
    assert.deepEqual(summary!, { count: 1, all: true, selectAll: true });
    assert.equal(selection!.isChecked(gone), false);
    act(() => renderer!.update(createElement(List, { order: [gone] })));
    assert.equal(summary!, null);
    assert.equal(selected!, null);
  } finally {
    act(() => touchBegan());
    act(() => renderer?.unmount());
    act(() => endSelection());
  }
});

test("selecting online artist songs settles when the page rebuilds its selection source", () => {
  let selection: ListSelection<Item>;
  let renders = 0;
  function Songs() {
    // The artist page derives its selectable items from this fresh view.
    const { view } = ytArtistPageOpening(state, context);
    const items = useMemo(() => view.songs.map(({ song: ytSong }) => ({ ytSong })), [view]);
    const current = useListSelection({ items, keyOf, target });
    useLayoutEffect(() => {
      selection = current;
      assert.ok(++renders < 20, "selection source updates must not keep rendering the list");
    });
    return null;
  }
  let selected: ActionItems | null = null;
  let summary: ReturnType<typeof useSelectionSummary> = null;
  function Chrome() {
    const current = useSelectedTarget();
    const currentSummary = useSelectionSummary();
    useLayoutEffect(() => {
      selected = current;
      summary = currentSummary;
    });
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(createElement(Fragment, null, createElement(Songs), createElement(Chrome)));
    });
    act(() => selection.start({ ytSong: songs[0]! }));
    assert.equal(selection!.selecting, true);
    assert.equal(selection!.isChecked({ ytSong: songs[0]! }), true);
    assert.deepEqual(selected, { kind: "track", items: [{ ytSong: songs[0] }] });
    assert.deepEqual(summary, { count: 1, selectAll: true, all: false });

    act(() => selectAllInList());
    assert.equal(selection!.isChecked({ ytSong: songs[1]! }), true);
    assert.deepEqual(summary, { count: 2, selectAll: true, all: true });

    act(() => selection.toggle({ ytSong: songs[0]! }));
    assert.deepEqual(selected, { kind: "track", items: [{ ytSong: songs[1] }] });
    act(() => selection.toggle({ ytSong: songs[1]! }));
    assert.equal(selection!.selecting, false);
    assert.equal(selected, null);
  } finally {
    act(() => renderer?.unmount());
    act(() => endSelection());
  }
});

test("refreshing the source keeps checks and updates the bar's songs and order", () => {
  let selection: ListSelection<Item>;
  let renders = 0;
  function Songs({ items }: { items: readonly Item[] }) {
    const current = useListSelection({
      items,
      keyOf: (item) => item.ytSong.videoId,
      target: (checked) => ({ kind: "track", items: checked }),
    });
    useLayoutEffect(() => {
      selection = current;
      assert.ok(++renders < 20, "new source callbacks must not keep rendering the list");
    });
    return null;
  }
  let selected: ActionItems | null = null;
  function Chrome() {
    const current = useSelectedTarget();
    useLayoutEffect(() => {
      selected = current;
    });
    return null;
  }
  const page = (items: readonly Item[]) =>
    createElement(Fragment, null, createElement(Songs, { items }), createElement(Chrome));
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(page(songs.map((ytSong) => ({ ytSong }))));
    });
    act(() => selection.start({ ytSong: songs[0]! }));
    act(() => selection.toggle({ ytSong: songs[1]! }));
    const checked = selection!.selection;
    const updated = { ...songs[0]!, title: "Updated title" };
    const reordered = [{ ytSong: songs[1]! }, { ytSong: updated }];
    act(() => renderer!.update(page(reordered)));
    assert.equal(selection!.selection, checked);
    assert.equal(selection!.isChecked({ ytSong: updated }), true);
    assert.deepEqual(selected, { kind: "track", items: reordered });

    act(() => renderer!.update(createElement(Fragment, null, null, createElement(Chrome))));
    assert.equal(selected, null);
  } finally {
    act(() => renderer?.unmount());
    act(() => endSelection());
  }
});

test("a list in Now Playing selects there: the screens keep their chrome, and closing it ends it", () => {
  let selection: ListSelection<Item>;
  const items = songs.map((ytSong) => ({ ytSong }));
  function Songs() {
    const current = useListSelection({ items, keyOf, target, place: "nowPlaying" });
    useLayoutEffect(() => {
      selection = current;
    });
    return null;
  }
  let onScreen: boolean | undefined;
  let inNowPlaying: boolean | undefined;
  function Chrome() {
    const screen = useIsSelecting();
    const sheet = useIsSelecting("nowPlaying");
    useLayoutEffect(() => {
      onScreen = screen;
      inNowPlaying = sheet;
    });
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(createElement(Fragment, null, createElement(Songs), createElement(Chrome)));
    });
    act(() => selection.start(items[0]!));
    assert.equal(onScreen, false);
    assert.equal(inNowPlaying, true);

    act(() => endSelectionIn("screen"));
    assert.equal(selection!.selecting, true, "ending the screens' selection leaves Now Playing's");
    act(() => endSelectionIn("nowPlaying"));
    assert.equal(selection!.selecting, false);
    assert.equal(inNowPlaying, false);
  } finally {
    act(() => renderer?.unmount());
    act(() => endSelection());
  }
});

test("a drag-select's lift taps nothing, and unchecking every row by dragging ends selection only on lift", () => {
  let selection: ListSelection<Item>;
  const items = songs.map((ytSong) => ({ ytSong }));
  function Songs() {
    const current = useListSelection({ items, keyOf, target });
    useLayoutEffect(() => {
      selection = current;
    });
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(createElement(Songs));
    });
    act(() => selection.start(items[0]!));
    act(() => touchBegan());
    act(() => dragSelectBegan());
    // The drag unchecks the only checked row: still selecting while the finger is down.
    act(() => selection.set({ keys: new Set() }));
    assert.equal(selection!.selecting, true);
    // The row under the lifted finger gets no tap.
    act(() => selection.toggle(items[1]!));
    assert.equal(selection!.isChecked(items[1]!), false);
    act(() => selection.set({ keys: new Set(["second"]) }));
    // The next touch is a tap again.
    act(() => touchBegan());
    act(() => selection.toggle(items[0]!));
    assert.equal(selection!.isChecked(items[0]!), true);
    // Lifting with nothing checked leaves selection mode.
    act(() => selection.set({ keys: new Set() }, true));
    assert.equal(selection!.selecting, false);
  } finally {
    act(() => renderer?.unmount());
    act(() => endSelection());
  }
});

test("the bar keeps its target while a drag-select's finger is down, and the heading follows the drag (#2488)", () => {
  let selection: ListSelection<Item>;
  const items = songs.map((ytSong) => ({ ytSong }));
  let bar: ActionItems | null = null;
  let heading: ActionItems | null = null;
  let barRenders = 0;
  function Songs() {
    const current = useListSelection({ items, keyOf, target });
    useLayoutEffect(() => {
      selection = current;
    });
    return null;
  }
  function Bar() {
    const current = useSelectionBarTarget();
    useLayoutEffect(() => {
      bar = current;
      barRenders += 1;
    });
    return null;
  }
  function Heading() {
    const current = useSelectedTarget();
    useLayoutEffect(() => {
      heading = current;
    });
    return null;
  }
  const names = (shown: ActionItems | null) =>
    shown?.kind === "track" ? shown.items.map((item) => keyOf(item as Item)) : null;
  let renderer: ReactTestRenderer | undefined;
  try {
    act(() => {
      renderer = create(
        createElement(
          Fragment,
          null,
          createElement(Songs),
          createElement(Bar),
          createElement(Heading),
        ),
      );
    });
    act(() => selection.start(items[0]!));
    assert.deepEqual(names(bar), ["first"]);
    act(() => touchBegan());
    act(() => dragSelectBegan());
    const before = barRenders;
    act(() => selection.set({ keys: new Set(["first", "second"]) }));
    assert.deepEqual(names(heading), ["first", "second"], "the heading counts each row at once");
    assert.deepEqual(names(bar), ["first"]);
    assert.equal(barRenders, before, "the bar renders nothing while the finger is down");
    // The finger lifts: the bar acts on what the drag checked.
    act(() => selection.set({ keys: new Set(["first", "second"]) }, true));
    assert.deepEqual(names(bar), ["first", "second"]);
    // A tap after the drag updates the bar at once again.
    act(() => touchBegan());
    act(() => selection.toggle(items[1]!));
    assert.deepEqual(names(bar), ["first"]);
  } finally {
    act(() => renderer?.unmount());
    act(() => endSelection());
  }
});

for (const allKeepsHidden of [false, true]) {
  test(`filtered selectable rows keep checked targets (allKeepsHidden=${allKeepsHidden})`, () => {
    const first = { ytSong: songs[0]! };
    const second = { ytSong: songs[1]! };
    const lookup = (key: string) => [first, second].find((item) => keyOf(item) === key);
    let selection: ListSelection<Item>;
    let bar: ActionItems | null;
    let summary: ReturnType<typeof useSelectionSummary>;
    function List({ shown }: { shown: Item }) {
      const items = useMemo(() => selectableRows([shown], keyOf, () => true), [shown]);
      const current = useListSelection({ items, keyOf, target, lookup, allKeepsHidden });
      const actions = useSelectionBarTarget();
      const status = useSelectionSummary();
      useLayoutEffect(() => {
        selection = current;
        bar = actions;
        summary = status;
      });
      return null;
    }
    let renderer: ReactTestRenderer | undefined;
    try {
      act(() => {
        renderer = create(createElement(List, { shown: first }));
      });
      act(() => selection.start(first));
      act(() => renderer!.update(createElement(List, { shown: second })));
      assert.deepEqual(bar!, target([first]));
      assert.equal(summary!.all, false);
      act(() => selectAllInList());
      assert.deepEqual(bar!, target(allKeepsHidden ? [second, first] : [second]));
      assert.deepEqual(summary!, { count: allKeepsHidden ? 2 : 1, all: true, selectAll: true });
    } finally {
      act(() => renderer?.unmount());
      act(() => endSelection());
    }
  });
}

function renderSongs() {
  let selection: ListSelection<Item>;
  let summary: ReturnType<typeof useSelectionSummary>;
  let bar: ActionItems | null;
  function Songs({ items }: { items: readonly Item[] }) {
    const current = useListSelection({ items, keyOf, target });
    const header = useSelectionSummary();
    const actions = useSelectionBarTarget();
    useLayoutEffect(() => {
      selection = current;
      summary = header;
      bar = actions;
    });
    return null;
  }
  const items = songs.map((ytSong) => ({ ytSong }));
  let renderer: ReactTestRenderer;
  act(() => {
    renderer = create(createElement(Songs, { items }));
  });
  return {
    items,
    read: () => ({ selection, summary, bar }),
    refresh: (items: Item[]) => act(() => renderer.update(createElement(Songs, { items }))),
    unmount: () => act(() => renderer.unmount()),
  };
}

test("a saved Select ignores a removed song and uses the latest metadata if it returns", () => {
  const list = renderSongs();
  try {
    const { start } = list.read().selection;
    const first = list.items[0]!;
    list.refresh([list.items[1]!]);
    act(() => start(first));
    assert.equal(list.read().summary, null);
    assert.equal(list.read().bar, null);

    const updated = { ytSong: { ...first.ytSong, title: "Updated" } };
    list.refresh([updated]);
    act(() => start(first));
    assert.deepEqual(list.read().bar, target([updated]));
  } finally {
    list.unmount();
  }
});

test("a saved toggle cannot uncheck the same song in another list", () => {
  const previous = renderSongs();
  const { toggle } = previous.read().selection;
  previous.unmount();
  const current = renderSongs();
  try {
    const first = current.items[0]!;
    act(() => current.read().selection.start(first));
    act(() => toggle(previous.items[0]!));
    assert.equal(current.read().selection.isChecked(first), true);
    assert.deepEqual(current.read().bar, target([first]));
  } finally {
    current.unmount();
  }
});
