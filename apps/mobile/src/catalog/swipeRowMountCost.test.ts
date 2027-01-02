import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, Profiler } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  animationCounts,
  loadWithStubs,
  nativeStubs,
  resetAnimationCounts,
  stubModule,
} from "../perf/renderHarness.ts";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [{ SwipeableRow, ClearRowsContext, swipeAccessibility }] = await loadWithStubs<
  [typeof import("./SwipeableRow.tsx")]
>([import.meta.resolve("./SwipeableRow.tsx")], {
  ...nativeStubs(),
  "react-native-gesture-handler": stubModule(`
      export const usePanGesture = config => (globalThis.__wavePan = config);
      export const GestureDetector = ({ children }) => children;
    `),
  "expo-haptics": stubModule(`
      export const impactAsync = async () => { globalThis.__waveTicks = (globalThis.__waveTicks ?? 0) + 1; };
      export const ImpactFeedbackStyle = { Light: "light" };
    `),
  "react-native-worklets": stubModule(`export const scheduleOnRN = (fn, ...args) => fn(...args);`),
  "@/playback/actionIcons": stubModule(`
      export const ACTION_ICONS = new Proxy({}, { get: () => "ActionIcon" });
    `),
});

type RowProps = Parameters<typeof SwipeableRow>[0];

const ROWS = 150;
const side = (label: string) => ({
  action: "queue" as never,
  label,
  accessibilityLabel: label,
  leaves: false,
  run: () => {},
});
const swipe = { right: side("Add to Queue"), left: side("Remove") };

const list = () =>
  createElement(
    "view",
    null,
    Array.from({ length: ROWS }, (_, i) =>
      createElement(
        SwipeableRow,
        { key: i, swipe } as unknown as RowProps,
        createElement("text", null, `Song ${i}`),
      ),
    ),
  );

const rowViews = (renderer: ReactTestRenderer) =>
  renderer.root.findAll(
    (node) => node.type === "view" && typeof node.props.onLayout === "function",
  );
const labels = (renderer: ReactTestRenderer) =>
  renderer.root.findAll((node) => node.type === "text" && node.props.numberOfLines === 1);
const icons = (renderer: ReactTestRenderer) =>
  renderer.root.findAll((node) => (node.type as unknown) === "ActionIcon");

test(`mounting ${ROWS} swipeable rows draws only a fill behind each until one is touched`, async () => {
  resetAnimationCounts();
  let renderer: ReactTestRenderer | undefined;
  const started = performance.now();
  await act(() => {
    renderer = create(list());
  });
  const mountMs = performance.now() - started;
  const atMount = { ...animationCounts() };
  console.log(
    `[1423] ${ROWS} swipeable rows: ${atMount.sharedValues} shared values, ${atMount.animatedStyles} animated styles, ${labels(renderer!).length} uncovered labels, ${icons(renderer!).length} icons, mount ${mountMs.toFixed(1)} ms`,
  );
  try {
    assert.equal(labels(renderer!).length, 0, "no row draws its swipe labels before a touch");
    assert.equal(
      icons(renderer!).length,
      0,
      "no row draws its swipe icons, unseen behind it, before a touch (#2624)",
    );
    assert.ok(
      rowViews(renderer!).every((row) => row.props.className === "bg-fill"),
      "every row is filled behind, so a swipe never slides over blank",
    );
    assert.deepEqual(atMount, { sharedValues: ROWS * 2, animatedStyles: ROWS });
    await act(() => rowViews(renderer!)[7]!.props.onTouchStart?.({ nativeEvent: {} }));
    assert.deepEqual(
      labels(renderer!).map((node) => node.props.children),
      ["Add to Queue", "Release", "Remove", "Release"],
      "the touched row is ready to swipe both ways",
    );
    assert.equal(animationCounts().animatedStyles, ROWS + 8);
    assert.equal(icons(renderer!).length, 4, "the touched row alone draws its icons");
    assert.equal(
      rowViews(renderer!)[7]!.props.className,
      undefined,
      "the touched row's edges replace its fill",
    );
  } finally {
    await act(() => renderer?.unmount());
  }
});

// Fabric flattens a View that holds no listener and nothing native of its own into its parent.
// The row's View loses its touch listener at the touch that uncovers it, and flattening it then
// would move the gesture detector to another parent mid-touch: Gesture Handler cancels the swipe
// and the row's press takes the touch as a tap (#2346).
test("a row keeps its own native view across the touch that uncovers it", async () => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(
        SwipeableRow,
        { swipe } as unknown as RowProps,
        createElement("text", null, "x"),
      ),
    );
  });
  try {
    assert.equal(rowViews(renderer!)[0]!.props.collapsable, false, "before the touch");
    await act(() => rowViews(renderer!)[0]!.props.onTouchStart?.({ nativeEvent: {} }));
    assert.equal(rowViews(renderer!)[0]!.props.onTouchStart, undefined, "the touch uncovered it");
    assert.equal(rowViews(renderer!)[0]!.props.collapsable, false, "after the touch");
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a finger's swipe is drawn in full from its first frame (#3358)", async () => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(
        SwipeableRow,
        { swipe } as unknown as RowProps,
        createElement("text", null, "x"),
      ),
    );
  });
  try {
    await act(() => rowViews(renderer!)[0]!.props.onTouchStart?.({ nativeEvent: {} }));
    const { __wavePan: pan } = globalThis as unknown as {
      __wavePan: { onUpdate: (event: { translationX: number }) => void };
    };
    pan.onUpdate({ translationX: 0.2 });
    const shown = renderer!.root
      .findAll((node) => node.type === "view" && node.props.className === "absolute inset-0")
      .map((node) => node.props.style.opacity);
    assert.deepEqual(shown, [1, 0], "the side uncovered, and not the other");
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a demo swipe draws what it uncovers", async () => {
  let renderer: ReactTestRenderer | undefined;
  const row = (demo: number) =>
    createElement(
      SwipeableRow,
      { swipe, sample: true, demo } as unknown as RowProps,
      createElement("text", null, "x"),
    );
  await act(() => {
    renderer = create(row(0));
  });
  try {
    assert.equal(labels(renderer!).length, 0);
    assert.equal(icons(renderer!).length, 0);
    await act(() => renderer!.update(row(1)));
    assert.equal(labels(renderer!).length, 4);
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a clear row draws its edges at mount, since a backdrop would show through it", async () => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(
        ClearRowsContext,
        { value: true },
        createElement(
          SwipeableRow,
          { swipe } as unknown as RowProps,
          createElement("text", null, "x"),
        ),
      ),
    );
  });
  try {
    assert.equal(labels(renderer!).length, 2);
  } finally {
    await act(() => renderer?.unmount());
  }
});

interface PanConfig {
  readonly onActivate?: () => void;
  readonly onUpdate: (event: { translationX: number }) => void;
  readonly onDeactivate: (event: {
    translationX: number;
    velocityX: number;
    canceled: boolean;
  }) => void;
}
const scope = globalThis as unknown as {
  __wavePan?: PanConfig;
  __waveTicks?: number;
  __waveSpringDone?: (finished: boolean) => void;
  __waveTimingDone?: (finished: boolean) => void;
};

test("a swipe ticks once each time it arms, and again after it backs off and arms again", async () => {
  let renderer: ReactTestRenderer | undefined;
  await act(() => {
    renderer = create(
      createElement(
        SwipeableRow,
        { swipe } as unknown as RowProps,
        createElement("text", null, "x"),
      ),
    );
  });
  try {
    await act(() =>
      rowViews(renderer!)[0]!.props.onLayout({ nativeEvent: { layout: { width: 300 } } }),
    );
    const pan = scope.__wavePan!;
    scope.__waveTicks = 0;
    for (const x of [20, 60, 90]) pan.onUpdate({ translationX: x });
    assert.equal(scope.__waveTicks, 0, "no tick before a third of the row");
    for (const x of [120, 160, 200]) pan.onUpdate({ translationX: x });
    assert.equal(scope.__waveTicks, 1, "one tick as it arms, none while it stays armed");
    pan.onUpdate({ translationX: 50 });
    pan.onUpdate({ translationX: 140 });
    assert.equal(scope.__waveTicks, 2, "backing off and arming again ticks again");
    pan.onUpdate({ translationX: -150 });
    assert.equal(scope.__waveTicks, 3, "arming the other side ticks");
    pan.onDeactivate({ translationX: 0, velocityX: 0, canceled: true });
    pan.onUpdate({ translationX: 130 });
    assert.equal(scope.__waveTicks, 4, "a new swipe arms afresh");
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a swipe's ring comes with the touch, and nothing renders from its start to its rest (#3358)", async () => {
  let renderer: ReactTestRenderer | undefined;
  let commits = 0;
  await act(() => {
    renderer = create(
      createElement(
        Profiler,
        { id: "row", onRender: () => commits++ },
        createElement(
          SwipeableRow,
          { swipe } as unknown as RowProps,
          createElement("text", null, "x"),
        ),
      ),
    );
  });
  const rings = () => renderer!.root.findAll((node) => (node.type as unknown) === "Svg").length;
  try {
    assert.equal(rings(), 0, "a row at rest draws none");
    await act(() => {
      rowViews(renderer!)[0]!.props.onLayout({ nativeEvent: { layout: { width: 300 } } });
      rowViews(renderer!)[0]!.props.onTouchStart({ nativeEvent: {} });
    });
    assert.equal(rings(), 2);
    commits = 0;
    await act(() => {
      const pan = scope.__wavePan!;
      pan.onActivate?.();
      for (const x of [20, 90, 140, 60]) pan.onUpdate({ translationX: x });
      pan.onDeactivate({ translationX: 60, velocityX: 0, canceled: false });
      scope.__waveSpringDone?.(true);
    });
    assert.equal(commits, 0);
  } finally {
    await act(() => renderer?.unmount());
  }
});

// Lists recycle their rows: the view a removed play slid out of shows another one next (#2673).
test("a row that slid out to leave is back in place once another takes its view", async () => {
  let renderer: ReactTestRenderer | undefined;
  const leaving = { right: null, left: { ...side("Remove"), leaves: true } };
  const row = (rowKey: string) =>
    createElement(
      SwipeableRow,
      { swipe: leaving, rowKey } as unknown as RowProps,
      createElement("text", null, rowKey),
    );
  // The content is the last view to hold a style: its transform, read afresh, is where it stands.
  const place = () =>
    renderer!.root
      .findAll((node) => node.type === "view" && node.props.style?.transform !== undefined)
      .at(-1)!.props.style.transform[0].translateX;
  await act(() => {
    renderer = create(row("play:1"));
  });
  try {
    await act(() =>
      rowViews(renderer!)[0]!.props.onLayout({ nativeEvent: { layout: { width: 300 } } }),
    );
    await act(() =>
      scope.__wavePan!.onDeactivate({ translationX: -200, velocityX: 0, canceled: false }),
    );
    await act(() => renderer!.update(row("play:1")));
    assert.equal(place(), -300, "it stays out until its play leaves the list");
    await act(() => renderer!.update(row("play:2")));
    assert.equal(place(), 0);
  } finally {
    await act(() => renderer?.unmount());
  }
});

// A row's slot can be reused after a swipe that did not slide it out (#2364).
test("a recycled row starts in place after a swipe left its offset on the slot", async () => {
  let renderer: ReactTestRenderer | undefined;
  const row = (rowKey: string) =>
    createElement(
      SwipeableRow,
      { swipe, rowKey } as unknown as RowProps,
      createElement("text", null, rowKey),
    );
  const place = () =>
    renderer!.root
      .findAll((node) => node.type === "view" && node.props.style?.transform !== undefined)
      .at(-1)!.props.style.transform[0].translateX;
  await act(() => {
    renderer = create(row("song:1"));
  });
  try {
    await act(() =>
      rowViews(renderer!)[0]!.props.onLayout({ nativeEvent: { layout: { width: 300 } } }),
    );
    await act(() => scope.__wavePan!.onUpdate({ translationX: -200 }));
    assert.equal(place(), -200, "the row follows the swipe before the slot is reused");
    await act(() => renderer!.update(row("song:2")));
    assert.equal(place(), 0, "the reused slot starts unswiped for the next song");
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("a row that couldn't leave slides back, and one that did stays out", async () => {
  for (const left of [true, false]) {
    let renderer: ReactTestRenderer | undefined;
    const leaving = {
      right: null,
      left: { ...side("Remove"), leaves: true, run: async () => left },
    };
    const place = () =>
      renderer!.root
        .findAll((node) => node.type === "view" && node.props.style?.transform !== undefined)
        .at(-1)!.props.style.transform[0].translateX;
    const row = () =>
      createElement(
        SwipeableRow,
        { swipe: leaving, rowKey: "play:1" } as unknown as RowProps,
        createElement("text", null, "x"),
      );
    await act(() => {
      renderer = create(row());
    });
    try {
      await act(() =>
        rowViews(renderer!)[0]!.props.onLayout({ nativeEvent: { layout: { width: 300 } } }),
      );
      await act(() =>
        scope.__wavePan!.onDeactivate({ translationX: -200, velocityX: 0, canceled: false }),
      );
      assert.equal(place(), -300);
      await act(async () => scope.__waveTimingDone!(true));
      await act(() => renderer!.update(row()));
      assert.equal(place(), left ? -300 : 0);
    } finally {
      await act(() => renderer?.unmount());
    }
  }
});

test("TalkBack is offered an action both sides run once", () => {
  const remove = { ...side("Remove from History"), action: "removeFromHistory" as never };
  const ran: string[] = [];
  const both = swipeAccessibility(
    { right: { ...remove, run: () => void ran.push("removed") }, left: remove },
    undefined,
    undefined,
  );
  assert.deepEqual(
    both.accessibilityActions.map(({ label }) => label),
    ["Remove from History"],
  );
  const [{ name: actionName }] = both.accessibilityActions as [{ name: string }];
  both.onAccessibilityAction({ nativeEvent: { actionName } } as never);
  assert.deepEqual(ran, ["removed"]);
  assert.equal(
    swipeAccessibility({ right: side("Queue"), left: remove }, undefined, undefined)
      .accessibilityActions.length,
    2,
  );
  assert.equal(
    swipeAccessibility({ right: null, left: remove }, undefined, undefined).accessibilityActions
      .length,
    1,
  );
});
