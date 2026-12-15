import assert from "node:assert/strict";
import { mock, test } from "node:test";
import { createElement, memo, useLayoutEffect, useSyncExternalStore } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  CLOSED_CATCH_UP_MS,
  closedCatchUpWaitsFor,
  useClosedCatchUpWaitsFor,
  useFollowWhileShown,
} from "./closedFollow.ts";

// Closed, Now Playing doesn't follow a song change as it happens: the change renders neither the
// sheet nor its player (#1547). Once playback has been quiet for CLOSED_CATCH_UP_MS it catches up
// once, so an open finds the playing song drawn instead of rendering it on the tap (#2237).
// Opening before then catches up in its first commit.

mock.timers.enable({ apis: ["setTimeout"] });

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
  } finally {
    await sheet.unmount();
  }
});

test("closed, the sheet catches up once playback has been quiet, a burst of changes rendering once", async () => {
  const sheet = await mount(false);
  try {
    await act(() => sheet.song.set("b"));
    await act(() => mock.timers.tick(CLOSED_CATCH_UP_MS - 1));
    await act(() => sheet.song.set("c"));
    await act(() => mock.timers.tick(CLOSED_CATCH_UP_MS - 1));
    assert.deepEqual(sheet.playerRenders, [], "each change restarts the wait");
    await act(() => mock.timers.tick(1));
    assert.deepEqual(sheet.playerRenders, ["c"]);
    assert.deepEqual(sheet.committed, ["c"]);
    // Opening then has nothing left to render for the song.
    await act(() => sheet.show(true));
    assert.deepEqual(sheet.playerRenders, ["c"]);
  } finally {
    await sheet.unmount();
  }
});

test("a catch-up that would read the same song renders nothing", async () => {
  const sheet = await mount(false);
  try {
    await act(() => sheet.song.set("b"));
    await act(() => sheet.song.set("a"));
    await act(() => mock.timers.tick(CLOSED_CATCH_UP_MS));
    assert.deepEqual(sheet.sheetRenders, []);
  } finally {
    await sheet.unmount();
  }
});

test("unmounted while waiting, the sheet stops listening", async () => {
  const sheet = await mount(false);
  await act(() => sheet.song.set("b"));
  await sheet.unmount();
  assert.equal(sheet.song.listenerCount(), 0);
  await act(() => mock.timers.tick(CLOSED_CATCH_UP_MS));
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

// #2247: the catch-up draws the whole player out of sight, so it never lands under a finger
// that scrolls a list, drags or holds: it waits for the lift, then for quiet again.
const makeFinger = () => {
  let down = false;
  const listeners = new Set<() => void>();
  return {
    isDown: () => down,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    set: (next: boolean) => {
      down = next;
      for (const listener of listeners) listener();
    },
    listenerCount: () => listeners.size,
  };
};

test("with a finger down, the catch-up waits for the lift and for quiet after it", async () => {
  const finger = makeFinger();
  const stop = closedCatchUpWaitsFor(finger);
  const sheet = await mount(false);
  try {
    await act(() => sheet.song.set("b"));
    finger.set(true);
    await act(() => mock.timers.tick(CLOSED_CATCH_UP_MS * 10));
    assert.deepEqual(sheet.playerRenders, [], "nothing while the finger scrolls");
    await act(() => finger.set(false));
    await act(() => mock.timers.tick(CLOSED_CATCH_UP_MS - 1));
    assert.deepEqual(sheet.playerRenders, [], "a fling's motion settles first");
    await act(() => mock.timers.tick(1));
    assert.deepEqual(sheet.playerRenders, ["b"]);
    assert.equal(finger.listenerCount(), 0, "it stops listening to the finger once caught up");
  } finally {
    stop();
    await sheet.unmount();
  }
});

test("a song change while waiting for the lift catches up once, on the newest song", async () => {
  const finger = makeFinger();
  const stop = closedCatchUpWaitsFor(finger);
  const sheet = await mount(false);
  try {
    await act(() => sheet.song.set("b"));
    finger.set(true);
    await act(() => mock.timers.tick(CLOSED_CATCH_UP_MS));
    await act(() => sheet.song.set("c"));
    await act(() => mock.timers.tick(CLOSED_CATCH_UP_MS));
    await act(() => finger.set(false));
    await act(() => mock.timers.tick(CLOSED_CATCH_UP_MS));
    assert.deepEqual(sheet.playerRenders, ["c"]);
    assert.equal(finger.listenerCount(), 0);
  } finally {
    stop();
    await sheet.unmount();
  }
});

test("a finger that lifts before the wait ends doesn't hold the catch-up", async () => {
  const finger = makeFinger();
  const stop = closedCatchUpWaitsFor(finger);
  const sheet = await mount(false);
  try {
    await act(() => sheet.song.set("b"));
    finger.set(true);
    finger.set(false);
    await act(() => mock.timers.tick(CLOSED_CATCH_UP_MS));
    assert.deepEqual(sheet.playerRenders, ["b"]);
  } finally {
    stop();
    await sheet.unmount();
  }
});

// The sheet holds the catch-up for the finger while it is mounted, not from its module's import:
// unmounted, the hold is released and nothing listens to the finger any more.
test("the hold lasts while the component that asks for it is mounted", async () => {
  const finger = makeFinger();
  function Holder() {
    useClosedCatchUpWaitsFor(finger);
    return null;
  }
  let holder: ReactTestRenderer | undefined;
  await act(() => {
    holder = create(createElement(Holder));
  });
  const sheet = await mount(false);
  try {
    await act(() => sheet.song.set("b"));
    finger.set(true);
    await act(() => mock.timers.tick(CLOSED_CATCH_UP_MS * 2));
    assert.deepEqual(sheet.playerRenders, [], "held while a finger is down");
    assert.equal(finger.listenerCount(), 1);
    await act(() => holder!.unmount());
    assert.equal(finger.listenerCount(), 0, "released with the component");
    await act(() => sheet.song.set("c"));
    await act(() => mock.timers.tick(CLOSED_CATCH_UP_MS));
    assert.deepEqual(sheet.playerRenders, ["c"], "no longer held, with the finger still down");
  } finally {
    finger.set(false);
    await sheet.unmount();
  }
});
