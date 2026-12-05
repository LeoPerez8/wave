import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, memo, useLayoutEffect, useSyncExternalStore } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import { useClosedFollow } from "./closedFollow.ts";

// The closed Now Playing hands its player a song change in a later, lower-priority commit than
// the change's own (#1547); shown, in the same one.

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
  };
};

/** What each commit held: the sheet's live song and the song its player showed. */
type Commit = { live: string; player: string | null };

const mount = async (shown: boolean) => {
  const song = makeStore("a");
  const commits: Commit[] = [];
  const playerRenders: string[] = [];
  let shownPlayer: string | null = null;
  const Player = memo(function Player({ song }: { song: string }) {
    playerRenders.push(song);
    useLayoutEffect(() => {
      shownPlayer = song;
    });
    return null;
  });
  function Sheet({ shown }: { shown: boolean }) {
    const live = useSyncExternalStore(song.subscribe, song.get);
    const followed = useClosedFollow(live, shown);
    useLayoutEffect(() => {
      commits.push({ live, player: shownPlayer });
    });
    return createElement(Player, { song: followed });
  }
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(createElement(Sheet, { shown }));
  });
  commits.length = 0;
  playerRenders.length = 0;
  return {
    song,
    commits,
    playerRenders,
    /** Opens or closes the sheet, inside the caller's `act`. */
    show: (next: boolean) => renderer!.update(createElement(Sheet, { shown: next })),
    unmount: () => act(() => renderer!.unmount()),
  };
};

test("closed, a song change commits without the player, which follows in a later commit", async () => {
  const sheet = await mount(false);
  try {
    await act(() => sheet.song.set("b"));
    assert.deepEqual(sheet.commits, [
      { live: "b", player: "a" },
      { live: "b", player: "b" },
    ]);
    assert.deepEqual(sheet.playerRenders, ["b"], "the player renders once, with the new song");
  } finally {
    await sheet.unmount();
  }
});

test("shown, the player follows in the song change's own commit", async () => {
  const sheet = await mount(true);
  try {
    await act(() => sheet.song.set("b"));
    assert.deepEqual(sheet.commits[0], { live: "b", player: "b" });
    assert.deepEqual(sheet.playerRenders, ["b"]);
  } finally {
    await sheet.unmount();
  }
});

test("opening shows the playing song in its first commit, even before the follow ran", async () => {
  const sheet = await mount(false);
  try {
    // The song changes and the sheet opens in the same batch: the low-priority follow hasn't run.
    await act(() => {
      sheet.song.set("b");
      sheet.show(true);
    });
    assert.equal(sheet.commits[0]?.player, "b");
    assert.ok(sheet.commits.every((commit) => commit.player === "b"));
  } finally {
    await sheet.unmount();
  }
});
