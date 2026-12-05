import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement, memo, useLayoutEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { useFollowWhileShown } from "./closedFollow.ts";

// Closed, Now Playing follows nothing: a song change renders neither the sheet nor its player
// (#1547). It catches up when it opens.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

/** A store as the player's: a song change is a synchronous `useSyncExternalStore` update. */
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
  /** The song each commit put on screen. */
  const committed: string[] = [];
  const Player = memo(function Player({ song }: { song: string }) {
    playerRenders.push(song);
    useLayoutEffect(() => void committed.push(song));
    return null;
  });
  function Sheet({ open }: { open: boolean }) {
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
    /** Opens or closes the sheet, inside the caller's `act`. */
    show: (next: boolean) => renderer!.update(createElement(Sheet, { open: next })),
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
    await act(() => sheet.show(true));
    assert.deepEqual(sheet.playerRenders, ["c"]);
  } finally {
    await sheet.unmount();
  }
});

test("the sheet and its player read the playing song only through the closed gate", () => {
  for (const file of ["NowPlayingSheet.tsx", "PlayerView.tsx"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    assert.doesNotMatch(source, /useSyncExternalStore\(\s*playbackState\.subscribe/, file);
    assert.doesNotMatch(source, /useCurrentTrackId\(/, file);
    assert.doesNotMatch(source, /useClosedFollow|useDeferredValue/, file);
  }
});
