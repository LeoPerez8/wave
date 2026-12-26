import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useLayoutEffect } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, stubImports } from "../perf/renderHarness.ts";

/** #2924: a card waiting for its read knows that Now Playing turned to another panel meanwhile. */
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const pagesUrl = import.meta.resolve("./ScreenPages.tsx");
const [{ useScreenPages }, { panelsSoFar, useNowPlayingView }] = await loadWithStubs<
  [typeof import("./ScreenPages.tsx"), typeof import("./panelsTurned.ts")]
>(
  [pagesUrl, import.meta.resolve("./panelsTurned.ts")],
  stubImports([pagesUrl], /^(@wave\/core|@wave\/client\/externalStore|react|\.\/panelsTurned)$/, {
    "react-native": { useWindowDimensions: "() => ({ width: 400, height: 800 })" },
    "react-native-reanimated": { useReducedMotion: "() => true" },
    "./sheet": {
      isNowPlayingShown: "() => true",
      onNowPlayingShownChange: "() => () => {}",
    },
    "./pageTurn": { createPageTurn: "follow => ((globalThis.__swipedTo = follow), any)" },
  }),
);

test("a turn to the Queue, Related or Lyrics counts as it's asked for, and staying put doesn't", async () => {
  const panels = {} as {
    pages: ReturnType<typeof useScreenPages>;
    turnView: ReturnType<typeof useNowPlayingView>[1];
  };
  const Panels = () => {
    const pages = useScreenPages(true);
    const [, turnView] = useNowPlayingView();
    useLayoutEffect(() => void Object.assign(panels, { pages, turnView }));
    return null;
  };
  await act(() => void create(createElement(Panels)));
  const { __swipedTo } = globalThis as unknown as {
    __swipedTo: (page: "player" | "queue", at: number) => void;
  };
  const turned = async (turn: () => void) => {
    let counted = 0;
    await act(() => {
      const before = panelsSoFar();
      turn();
      // Before anything renders.
      counted = panelsSoFar() - before;
    });
    return counted;
  };
  const show = (screen: "player" | "queue" | "related") => () =>
    void panels.pages.send({ type: "show", screen });
  assert.equal(await turned(show("queue")), 1);
  assert.equal(await turned(show("queue")), 0);
  assert.equal(await turned(show("related")), 1);
  assert.equal(await turned(show("player")), 1);
  assert.equal(await turned(() => __swipedTo("queue", 0)), 1);
  assert.equal(await turned(() => panels.turnView("player")), 0);
  assert.equal(await turned(() => panels.turnView("lyrics")), 1);
  assert.equal(await turned(() => panels.turnView("lyrics")), 0);
});
