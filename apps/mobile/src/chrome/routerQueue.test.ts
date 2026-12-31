import assert from "node:assert/strict";
import { test } from "node:test";
import { getStateFromPath } from "expo-router/build/fork/getStateFromPath";
import {
  RoutingQueueApiContext,
  RoutingQueueProvider,
  usePendingIntents,
} from "expo-router/build/global-state/routingQueueContext";
import { useIsNavigating } from "expo-router/build/global-state/useIsNavigating";
import { createElement, use } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

// `patches/expo-router@*.patch`: a navigation costs what it changes, not what is mounted (#3358).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

type Api = NonNullable<React.ContextType<typeof RoutingQueueApiContext>>;
const intent = (href: string) => ({ type: "NAVIGATE_TO_HREF", payload: { href } }) as never;

test("a queued navigation reaches the queue's readers and draws nothing else", async () => {
  const seen: number[] = [];
  const navigating: boolean[] = [];
  let others = 0;
  let api!: Api;
  let pending: ReturnType<typeof usePendingIntents> = [];
  const keep = (value: Api, queue: typeof pending) => {
    api = value;
    pending = queue;
    seen.push(queue.length);
  };
  function Drainer() {
    keep(use(RoutingQueueApiContext)!, usePendingIntents());
    return null;
  }
  function Pending() {
    navigating.push(useIsNavigating());
    return null;
  }
  function Screen() {
    others++;
    return null;
  }
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(
        RoutingQueueProvider,
        null,
        createElement(Drainer),
        createElement(Pending),
        createElement(Screen),
      ),
    );
  });
  try {
    // Two in one turn arrive together, and only what was handled leaves.
    await act(() => {
      api.enqueue(intent("/a"));
      api.enqueue(intent("/b"));
    });
    assert.deepEqual([seen.at(-1), navigating.at(-1)], [2, true]);
    await act(() => api.dequeue([intent("/none")]));
    assert.equal(seen.at(-1), 2);
    const [first, second] = pending;
    await act(() => api.dequeue([first!]));
    assert.deepEqual(pending, [second]);
    await act(() => api.dequeue([second!]));
    assert.deepEqual([seen.at(-1), navigating.at(-1)], [0, false]);
    assert.equal(others, 1);
  } finally {
    await act(() => renderer?.unmount());
  }
});

const screens = () => ({
  screens: {
    "(tabs)": {
      path: "(tabs)",
      screens: {
        "(home)": { path: "(home)", screens: { "album/[id]": "album/:id" } },
        "(search)": { path: "(search)", screens: { "album/[id]": "album/:id" } },
        songs: "songs",
      },
    },
    "library/[id]": "library/:id",
    "library/stats": "library/stats",
  },
});
const AT = [["(tabs)", "(home)"], ["(tabs)", "(search)"], ["library", "[id]"], []];

test("a path reads the same from a route table read once as from one read for it alone", () => {
  const kept = screens();
  for (const round of [1, 2])
    for (const path of ["/album/1", "/album/2?q=a", "/songs", "/library/stats", "/library/9", "/x"])
      for (const segments of AT)
        assert.deepEqual(
          getStateFromPath(path, kept as never, segments),
          getStateFromPath(path, screens() as never, segments),
          `${path} from /${segments.join("/")}, round ${round}`,
        );
});
