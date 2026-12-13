import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, memo, useLayoutEffect, useSyncExternalStore } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { useFollowWhileShown } from "./closedFollow.ts";

// Closed, Now Playing follows nothing: a song change renders neither the sheet nor its player
// (#1547). Opening catches up in its first commit.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const makeStore = <T>(initial: T) => {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: (next: T) => {
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    listenerCount: () => listeners.size,
  };
};

const mount = async (shownAtFirst: boolean) => {
  const playing = makeStore("a");
  const sheetRenders: string[] = [];
  const playerRenders: string[] = [];
  const committed: string[] = [];
  const Player = memo(function Player({ song }: { song: string }) {
    playerRenders.push(song);
    useLayoutEffect(() => void committed.push(song));
    return null;
  });
  function Sheet({ open, tick = 0 }: { open: boolean; tick?: number }) {
    void tick;
    const followed = useFollowWhileShown(playing.subscribe, playing.get, open);
    sheetRenders.push(followed);
    return createElement(Player, { song: followed });
  }
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(Sheet, { open: shownAtFirst }));
  });
  sheetRenders.length = 0;
  playerRenders.length = 0;
  committed.length = 0;
  return {
    song: playing,
    sheetRenders,
    playerRenders,
    committed,
    show: (next: boolean, tick = 0) => renderer!.update(createElement(Sheet, { open: next, tick })),
    unmount: () => act(() => renderer!.unmount()),
  };
};

test("closed, a song change renders neither the sheet nor its player", async () => {
  const sheet = await mount(false);
  try {
    await act(() => sheet.song.set("b"));
    await act(() => sheet.song.set("c"));
    assert.deepEqual(sheet.sheetRenders, []);
    assert.deepEqual(sheet.playerRenders, []);
    assert.equal(sheet.song.listenerCount(), 0, "closed, it doesn't subscribe to the store");
  } finally {
    await sheet.unmount();
  }
});

test("opening after a song change shows the playing song in its first commit", async () => {
  const sheet = await mount(false);
  try {
    await act(() => sheet.song.set("b"));
    await act(() => sheet.show(true));
    assert.deepEqual(sheet.committed, ["b"]);
    assert.deepEqual(sheet.playerRenders, ["b"]);
  } finally {
    await sheet.unmount();
  }
});

test("a song change and an open in the same batch show the new song in the first commit", async () => {
  const sheet = await mount(false);
  try {
    await act(() => {
      sheet.song.set("b");
      sheet.show(true);
    });
    assert.deepEqual(sheet.committed, ["b"]);
  } finally {
    await sheet.unmount();
  }
});

test("shown, the sheet follows a song change in its own commit", async () => {
  const sheet = await mount(true);
  try {
    await act(() => sheet.song.set("b"));
    assert.deepEqual(sheet.committed, ["b"]);
  } finally {
    await sheet.unmount();
  }
});

test("closing keeps the song shown last, and later changes wait for the next open", async () => {
  const sheet = await mount(true);
  try {
    await act(() => sheet.song.set("b"));
    await act(() => sheet.show(false));
    sheet.sheetRenders.length = 0;
    sheet.playerRenders.length = 0;
    await act(() => sheet.song.set("c"));
    assert.deepEqual(sheet.sheetRenders, []);
    assert.equal(sheet.song.listenerCount(), 0);
    // An unrelated re-render while closed still holds the last shown song, not the new one.
    await act(() => sheet.show(false, 1));
    assert.deepEqual(sheet.sheetRenders, ["b"]);
    assert.deepEqual(sheet.playerRenders, []);
    await act(() => sheet.show(true, 1));
    assert.deepEqual(sheet.playerRenders, ["c"]);
  } finally {
    await sheet.unmount();
  }
});

test("closed, a key change reads the store once (playback start/stop), and song changes in between render nothing", async () => {
  const playing = makeStore<string | null>(null);
  const sheetRenders: (string | null)[] = [];
  function Sheet() {
    const present = useSyncExternalStore(playing.subscribe, () => playing.get() !== null);
    const followed = useFollowWhileShown(playing.subscribe, playing.get, false, present);
    sheetRenders.push(followed);
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(Sheet));
  });
  try {
    sheetRenders.length = 0;
    await act(() => playing.set("a"));
    assert.deepEqual(sheetRenders, ["a"]);
    await act(() => playing.set("b"));
    await act(() => playing.set("c"));
    assert.deepEqual(sheetRenders, ["a"], "a song change after the first renders nothing");
    await act(() => playing.set(null));
    assert.deepEqual(sheetRenders, ["a", null]);
  } finally {
    await act(() => renderer!.unmount());
  }
});
