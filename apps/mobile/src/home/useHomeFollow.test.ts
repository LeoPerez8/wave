import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement, useLayoutEffect } from "react";
import { act, create } from "react-test-renderer";
import type { HomeFollowSnapshot } from "@wave/core";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const boundary = `data:text/javascript,${encodeURIComponent(`
  import { useSyncExternalStore } from ${JSON.stringify(import.meta.resolve("react"))};
  import * as Effect from ${JSON.stringify(import.meta.resolve("effect/Effect"))};
  import { createHomeFollowReader } from ${JSON.stringify(import.meta.resolve("./homeFollowReader.ts"))};
  import { sightAfterFrame } from ${JSON.stringify(import.meta.resolve("../lib/sight.ts"))};
  let visible = true;
  const listeners = new Set();
  export const sight = { visible: () => visible, subscribe: (f) => { listeners.add(f); return () => listeners.delete(f); } };
  export const show = (value) => { visible = value; for (const f of listeners) f(value); };
  export const useScreenSight = () => sight;
  // Frames run at once unless a test draws them by hand.
  let manual = false;
  let frame = 0;
  const due = new Map();
  export const drawFramesByHand = (value) => { manual = value; };
  export const drawFrame = () => { const running = [...due.values()]; due.clear(); for (const run of running) run(); };
  const drawn = sightAfterFrame(sight, {
    request: (run) => { if (!manual) { run(); return 0; } due.set(++frame, run); return frame; },
    cancel: (id) => { due.delete(id); },
  });
  export const useDrawnScreenSight = () => drawn;
  export const work = { reads: 0, checks: 0 };
  export const everyWhileInSight = () => () => {};
  export const useFollowedArtistsEnabled = () => true;
  export const useDontPlayExplicit = () => false;
  export const useYtMusicEnabled = () => false;
  export const currentFollowCountry = () => saved.country;
  export const followCountry = { useValue: () => {} };
  let states = [];
  const statesListeners = new Set();
  export const showStates = {
    set: (value) => { states = value; for (const f of statesListeners) f(); },
    useValue: () => useSyncExternalStore(
      (f) => { statesListeners.add(f); return () => statesListeners.delete(f); },
      () => states,
    ),
  };
  export let saved = { follows: [], releases: [], shows: [], country: "BR" };
  export const save = (value) => { saved = value; };
  export const keepSeenTickets = () => {};
  export let kept = { follows: [], releases: [], shows: [], country: "BR" };
  export const keep = (value) => { kept = value; };
  export const knownHomeFollow = { get: () => kept };
  let hidden = new Set();
  export const hide = (...ids) => { hidden = new Set(ids); };
  export const hiddenTickets = { get: () => hidden };
  export const readHomeFollowForVisit = createHomeFollowReader(async (admitted) => {
    if (admitted === "shows") return saved;
    work.reads++;
    if (work.fail) throw new Error("unavailable");
    const result = structuredClone(admitted ? { ...saved, follows: admitted.follows } : saved);
    if (!admitted) await work.pause;
    else await work.pauseRefresh;
    return result;
  });
  export const checkFollowReleases = () => Effect.sync(() => (work.checks++, false));
  export let calendar = async () => false;
  export const setCalendar = (read) => { calendar = read; };
  export const checkWeeklyShows = (pull) => calendar(pull);
  export const appLog = () => {};
  export const readHomeShows = () => readHomeFollowForVisit("shows");
  export const followsSaved = { subscribe: () => () => {} };
  export const LibraryStore = Effect.succeed({ listeningHistoryVersion: { subscribe: () => () => {} } });
  export const appRuntime = { runPromise: Effect.runPromise };
`)}`;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (
      specifier.startsWith("@/") ||
      [
        "./knownHomeFollow",
        "./followReleases",
        "./seenTickets",
        "./hiddenTickets",
        "./weeklyShows",
      ].includes(specifier)
    )
      return { url: boundary, shortCircuit: true };
    return next(specifier, context);
  },
});
const { HomeFollowProvider, useHomeFollow, useHomeFollowPresence, useOpeningTickets } =
  await import("./useHomeFollow.ts");
const io = await import(boundary);
hooks.deregister();

const savedTicket = {
  country: "BR",
  releases: [],
  follows: [{ key: "abba", name: "ABBA", level: "shows", followedAt: 1 }],
  shows: [
    {
      artistKey: "abba",
      id: "weekly:arena",
      startsAt: "2099-02-01",
      city: "Recife",
      venue: "Arena",
      country: "BR",
      ticketUrl: "https://example.org",
    },
  ],
};

test("pull admits saved weekly tickets even after a release read fails and the calendar is unchanged", async () => {
  const empty = { follows: [], shows: [], releases: [], country: "BR" };
  io.save(empty);
  const calls: boolean[] = [];
  io.setCalendar(async (pull = false) => {
    calls.push(pull);
    return false;
  });
  let current: ReturnType<typeof useHomeFollow> | undefined;
  function Cards() {
    const value = useHomeFollow();
    useLayoutEffect(() => {
      current = value;
    });
    return null;
  }
  let renderer: ReturnType<typeof create> | undefined;
  try {
    io.work.fail = true;
    await act(async () => {
      renderer = create(createElement(HomeFollowProvider, null, createElement(Cards)));
    });
    assert.equal(current!.showCards.length, 0);
    io.save(savedTicket);
    await act(async () => {
      current!.pullCalendar!();
    });
    assert.deepEqual(calls, [false, true]);
    assert.equal(current!.showCards[0]?.id, "weekly:arena");
    assert.equal(io.work.checks, 0);
  } finally {
    io.work.fail = false;
    io.setCalendar(async () => false);
    io.save(empty);
    act(() => renderer?.unmount());
  }
});

test("choosing states filters the tickets at once, with nothing read again", async () => {
  io.save({
    ...savedTicket,
    shows: [...savedTicket.shows, { ...savedTicket.shows[0]!, id: "weekly:rio", city: "Niterói" }],
  });
  let current: ReturnType<typeof useHomeFollow> | undefined;
  function Cards() {
    const value = useHomeFollow();
    useLayoutEffect(() => {
      current = value;
    });
    return null;
  }
  let renderer: ReturnType<typeof create> | undefined;
  const ids = () => current!.showCards.map((show) => show.id);
  try {
    await act(async () => {
      renderer = create(createElement(HomeFollowProvider, null, createElement(Cards)));
    });
    const { reads, checks } = io.work;
    assert.deepEqual(ids(), ["weekly:arena", "weekly:rio"]);
    act(() => io.showStates.set(["RJ"]));
    assert.deepEqual(ids(), ["weekly:rio"]);
    act(() => io.showStates.set(["AC"]));
    assert.deepEqual(ids(), []);
    act(() => io.showStates.set(["PE"]));
    assert.deepEqual(ids(), ["weekly:arena"]);
    assert.deepEqual([io.work.reads, io.work.checks], [reads, checks]);
  } finally {
    act(() => io.showStates.set([]));
    io.save({ follows: [], releases: [], shows: [], country: "BR" });
    act(() => renderer?.unmount());
  }
});

test("a pull during the opening read cannot be overwritten by its stale snapshot", async () => {
  const empty = { follows: [], shows: [], releases: [], country: "BR" };
  io.save(empty);
  const pause = Promise.withResolvers<void>();
  io.work.pause = pause.promise;
  let current: ReturnType<typeof useHomeFollow> | undefined;
  function Cards() {
    const value = useHomeFollow();
    useLayoutEffect(() => {
      current = value;
    });
    return null;
  }
  let renderer: ReturnType<typeof create> | undefined;
  try {
    await act(async () => {
      renderer = create(createElement(HomeFollowProvider, null, createElement(Cards)));
    });
    io.save(savedTicket);
    await act(async () => {
      current!.pullCalendar!();
    });
    await act(async () => {
      pause.resolve();
    });
    assert.equal(current!.showCards[0]?.id, "weekly:arena");
  } finally {
    pause.resolve();
    io.work.pause = undefined;
    io.save(empty);
    act(() => renderer?.unmount());
  }
});

test("a ticket-only pull preserves an earlier release hide still being read", async () => {
  const release = {
    key: "r",
    artistKey: "abba",
    releaseDate: "2026-01-01",
    libraryAlbumId: 1,
    videoIds: [],
    recordingKeys: [],
  };
  io.save({ ...savedTicket, releases: [release], shows: [] });
  const pause = Promise.withResolvers<void>();
  let current: ReturnType<typeof useHomeFollow> | undefined;
  function Cards() {
    const value = useHomeFollow();
    useLayoutEffect(() => {
      current = value;
    });
    return null;
  }
  let renderer: ReturnType<typeof create> | undefined;
  try {
    await act(async () => {
      renderer = create(createElement(HomeFollowProvider, null, createElement(Cards)));
    });
    assert.equal(current!.releaseCards.length, 1);
    io.work.pauseRefresh = pause.promise;
    io.save(savedTicket);
    await act(async () => {
      current!.refresh();
    });
    await act(async () => {
      current!.pullCalendar!();
    });
    await act(async () => {
      pause.resolve();
    });
    assert.equal(current!.releaseCards.length, 0);
    assert.equal(current!.showCards[0]?.id, "weekly:arena");
  } finally {
    pause.resolve();
    io.work.pauseRefresh = undefined;
    io.save({ follows: [], releases: [], shows: [], country: "BR" });
    act(() => renderer?.unmount());
  }
});

test("an empty Home admits new calendar tickets and their artists during the visit", async () => {
  const empty = { follows: [], releases: [], shows: [], country: "BR" };
  io.save(empty);
  const pending = Promise.withResolvers<boolean>();
  io.setCalendar(() => pending.promise);
  let current: ReturnType<typeof useHomeFollow> | undefined;
  function Cards() {
    const value = useHomeFollow();
    useLayoutEffect(() => {
      current = value;
    });
    return null;
  }
  let renderer: ReturnType<typeof create> | undefined;
  try {
    await act(async () => {
      renderer = create(createElement(HomeFollowProvider, null, createElement(Cards)));
    });
    assert.equal(current!.showCards.length, 0);
    // Switching tabs aborts the provider queue. The new visit joins the same calendar.
    await act(async () => {
      io.show(false);
    });
    await act(async () => {
      io.show(true);
    });
    const follow = { key: "abba", name: "ABBA", level: "shows", followedAt: 1 };
    const show = {
      artistKey: "abba",
      id: "weekly:arena",
      startsAt: "2099-02-01T20:00:00-03:00",
      city: "Recife",
      venue: "Arena",
      country: "BR",
      ticketUrl: "https://example.org",
    };
    const release = {
      key: "new",
      artistKey: "abba",
      releaseDate: "2026-01-01",
      libraryAlbumId: 1,
      videoIds: [],
      recordingKeys: [],
    };
    io.save({ ...empty, follows: [follow], shows: [show], releases: [release] });
    await act(async () => {
      pending.resolve(true);
    });
    assert.equal(current!.showCards[0]?.id, show.id);
    assert.equal(current!.follows[0]?.key, show.artistKey);
    assert.equal(current!.releaseCards.length, 0);
    await act(async () => {
      current!.refresh();
    });
    assert.equal(current!.showCards[0]?.id, show.id);
    assert.equal(current!.releaseCards.length, 0);
    await act(async () => {
      io.show(false);
    });
    await act(async () => {
      io.show(true);
    });
    assert.equal(current!.releaseCards[0]?.key, release.key);
  } finally {
    io.setCalendar(async () => false);
    io.save(empty);
    act(() => renderer?.unmount());
  }
});

test("a calendar update keeps the visit's provider tickets in date order and honors a concurrent hide", async () => {
  const base = {
    follows: [{ key: "abba", name: "ABBA", level: "shows", followedAt: 1 }],
    country: "BR",
  };
  const release = {
    key: "r",
    artistKey: "abba",
    releaseDate: "2026-01-01",
    libraryAlbumId: 1,
    videoIds: [],
    recordingKeys: [],
  };
  const artist = {
    artistKey: "abba",
    city: "Recife",
    venue: "Arena",
    country: "BR",
    ticketUrl: "https://example.org",
  };
  const first = { ...artist, id: "first", startsAt: "2099-02-01" };
  const last = { ...artist, id: "last", startsAt: "2099-02-04" };
  const weekly = { ...artist, id: "weekly:arena", startsAt: "2099-02-02" };
  const provider = { ...artist, id: "later", startsAt: "2099-02-03" };
  io.save({ ...base, releases: [release], shows: [first, last] });
  const pending = Promise.withResolvers<boolean>();
  io.setCalendar(() => pending.promise);
  let current: ReturnType<typeof useHomeFollow> | undefined;
  function Cards() {
    const value = useHomeFollow();
    useLayoutEffect(() => {
      current = value;
    });
    return null;
  }
  let renderer: ReturnType<typeof create> | undefined;
  const pause = Promise.withResolvers<void>();
  try {
    await act(async () => {
      renderer = create(createElement(HomeFollowProvider, null, createElement(Cards)));
    });
    assert.equal(current!.releaseCards.length, 1);
    const shows = [first, weekly, provider, last];
    io.save({ ...base, releases: [release], shows });
    io.work.pause = pause.promise;
    await act(async () => {
      pending.resolve(true);
    });
    io.save({ ...base, releases: [], shows });
    await act(async () => {
      current!.refresh();
      pause.resolve();
    });
    assert.deepEqual(
      current!.showCards.map((s) => s.id),
      ["first", "weekly:arena", "last"],
    );
    assert.equal(current!.releaseCards.length, 0);
  } finally {
    delete io.work.pause;
    io.setCalendar(async () => false);
    io.save({ follows: [], releases: [], shows: [], country: "BR" });
    act(() => renderer?.unmount());
  }
});

test("returning Home admits saved follows and country, while refreshes during a visit keep its follows", async () => {
  let current: ReturnType<typeof useHomeFollow> | undefined;
  let presenceRenders = 0;
  function Cards() {
    const value = useHomeFollow();
    useLayoutEffect(() => {
      current = value;
    });
    return null;
  }
  function OrdinarySection() {
    assert.equal(useHomeFollowPresence(), true);
    useLayoutEffect(() => {
      presenceRenders++;
    });
    return null;
  }
  let renderer: ReturnType<typeof create> | undefined;
  try {
    await act(async () => {
      renderer = create(
        createElement(
          HomeFollowProvider,
          null,
          createElement(Cards),
          createElement(OrdinarySection),
        ),
      );
    });
    const firstPresenceRenders = presenceRenders;
    const follow = {
      key: "abba",
      name: "ABBA",
      level: "shows" as const,
      followedAt: 1,
      deezerId: null,
      ytBrowseId: null,
    };
    const changed: HomeFollowSnapshot = {
      follows: [follow],
      releases: [],
      shows: [],
      country: "US",
    };
    io.save(changed);
    await act(async () => {
      current!.refresh();
    });
    assert.deepEqual(current!.follows, []);
    await act(async () => {
      io.show(false);
    });
    await act(async () => {
      io.show(true);
    });
    assert.deepEqual(current!.follows, [follow]);
    assert.equal(
      presenceRenders,
      firstPresenceRenders,
      "ordinary sections do not follow feed refreshes",
    );
    io.save({ ...changed, follows: [{ ...follow, level: "releases" }] });
    await act(async () => {
      io.show(false);
    });
    await act(async () => {
      io.show(true);
    });
    assert.equal((current!.follows as HomeFollowSnapshot["follows"])[0]?.level, "releases");
  } finally {
    act(() => renderer?.unmount());
  }
});

// Every Settings push and tab switch hides Home and shows it again: with
// nothing new to show, the follow cards aren't drawn again (#1439).
test("returning Home with nothing new doesn't draw the follow cards again", async () => {
  io.save({
    follows: [
      {
        key: "abba",
        name: "ABBA",
        level: "shows",
        followedAt: 1,
        deezerId: null,
        ytBrowseId: null,
      },
    ],
    releases: [],
    shows: [],
    country: "BR",
  });
  let renders = 0;
  function Cards() {
    renders++;
    useHomeFollow();
    return null;
  }
  let renderer: ReturnType<typeof create> | undefined;
  try {
    await act(async () => {
      renderer = create(createElement(HomeFollowProvider, null, createElement(Cards)));
    });
    await act(async () => {
      io.show(false);
    });
    await act(async () => {
      io.show(true);
    });
    const drawn = renders;
    await act(async () => {
      io.show(false);
    });
    await act(async () => {
      io.show(true);
    });
    assert.equal(renders, drawn);
  } finally {
    act(() => renderer?.unmount());
  }
});

// A return to Home draws its first frame before the follow cards' reads and release check start
// (#1554): they wait for it, and leaving before it starts none.
test("a return to Home reads the follows and checks releases only after its first frame", async () => {
  let renderer: ReturnType<typeof create> | undefined;
  function Cards() {
    useHomeFollow();
    return null;
  }
  try {
    await act(async () => {
      renderer = create(createElement(HomeFollowProvider, null, createElement(Cards)));
    });
    io.drawFramesByHand(true);
    await act(async () => {
      io.show(false);
    });
    const before = { ...io.work };
    await act(async () => {
      io.show(true);
    });
    assert.deepEqual(io.work, before, "nothing inside the switch");
    await act(async () => {
      io.drawFrame();
    });
    assert.deepEqual(io.work, before, "the first frame callback comes before its paint");
    await act(async () => {
      io.drawFrame();
    });
    assert.equal(io.work.reads, before.reads + 1, "read once its first frame is drawn");
    assert.equal(io.work.checks, before.checks + 1);

    const drawn = { ...io.work };
    await act(async () => {
      io.show(false);
    });
    await act(async () => {
      io.show(true);
    });
    await act(async () => {
      io.show(false);
    });
    await act(async () => {
      io.drawFrame();
      io.drawFrame();
    });
    assert.deepEqual(io.work, drawn, "Home left before its first frame starts nothing");
  } finally {
    io.drawFramesByHand(false);
    act(() => renderer?.unmount());
  }
});

test("the opening counts the kept tickets Home draws, and a later change never renders its reader", async () => {
  const empty = { follows: [], shows: [], releases: [], country: "BR" };
  const opened: number[] = [];
  function Opening() {
    opened.push(useOpeningTickets());
    return null;
  }
  const child = createElement(Opening);
  const open = async (kept: unknown, hidden: readonly string[] = []) => {
    opened.length = 0;
    io.keep(kept);
    io.hide(...hidden);
    let renderer!: ReturnType<typeof create>;
    await act(async () => {
      renderer = create(createElement(HomeFollowProvider, null, child));
    });
    await act(async () => renderer.unmount());
    return opened;
  };
  io.setCalendar(async () => false);
  try {
    io.save(savedTicket);
    assert.deepEqual(await open(empty), [0], "tickets read later leave the opening as it was");
    assert.deepEqual(await open(savedTicket), [1]);
    assert.deepEqual(await open(savedTicket, ["weekly:arena"]), [0], "a hidden one draws nothing");
  } finally {
    io.keep(empty);
    io.hide();
    io.save(empty);
  }
});
