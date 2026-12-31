import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, Profiler } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

import {
  countingReanimated,
  resetTimedAnimations,
  timedAnimations,
  iconStubs,
  loadWithStubs,
  nativeStubs,
  stubModule,
} from "../perf/renderHarness.ts";

// A song row's box and its length's cell grow with the font size (#2637).

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const [
  { SongRow },
  { createSongListModel },
  { RowInsetContext },
  { FixedRankLabels },
  { CHECK_ROOM },
] = await loadWithStubs<
  [
    typeof import("./SongRow.tsx"),
    typeof import("./songListModel.ts"),
    typeof import("./rowInset.ts"),
    typeof import("./FixedRankLabels.tsx"),
    typeof import("../selection/checkClock.ts"),
  ]
>(
  [
    import.meta.resolve("./SongRow.tsx"),
    import.meta.resolve("./songListModel.ts"),
    import.meta.resolve("./rowInset.ts"),
    import.meta.resolve("./FixedRankLabels.tsx"),
    import.meta.resolve("../selection/checkClock.ts"),
  ],
  {
    ...nativeStubs(),
    "react-native-reanimated": stubModule(
      `export * from "${countingReanimated}"; export { default } from "${countingReanimated}"; export const useReducedMotion = () => !!globalThis.waveReduced;`,
    ),
    ...iconStubs({
      IconCircle: "i",
      IconCircleArrowDownFilled: "i",
      IconCircleCheckFilled: "i",
      IconCloudDownload: "i",
      IconFileOff: "i",
      IconStarFilled: "i",
    }),
    "@/localisation/localisation": stubModule(
      `export const useLocalisation = () => ({ language: "en", strings: { library: {}, playbackText: {} } });`,
    ),
    "@/motion/Press": stubModule(`
        import { createElement } from ${JSON.stringify(import.meta.resolve("react"))};
        export const Press = ({ children, className, style }) =>
          createElement("view", { className, style }, children);
      `),
    "@/theme/useThemeColor": stubModule(`export const useThemeColor = (names) => names;`),
    "@/catalog/MemberCircle": stubModule(
      `export const MemberCircle = () => null, MEMBER_CIRCLE_ROW = 24;`,
    ),
    "@/catalog/Artwork": stubModule(`export const Artwork = () => null;`),
    "@/catalog/WavyUnderline": stubModule(
      `export const WavyUnderline = () => null, usePlayingTitleStyle = () => ({});`,
    ),
    "@/catalog/SwipeableRow": stubModule(
      `export const NO_SWIPE = {}, SwipeableRow = ({ children }) => children, swipeAccessibility = () => ({});`,
    ),
  },
);

const song = {
  kind: "history",
  id: "song",
  title: "Song",
  artist: "Artist",
  durationMs: 249_000,
  artwork: undefined,
} as never;

const flat = (style: unknown): Record<string, unknown> =>
  Object.assign({}, ...[style].flat(9).filter(Boolean));

test("a song row grows with the text, and its length's cell until it moves under the title", () => {
  const phone = globalThis as { waveFontScale?: number };
  const shown = createSongListModel().row(song, {}, "song");
  try {
    for (const [scale, height, width] of [
      [1, 56, 40],
      [1.15, 63, 46],
      [1.3, 70, undefined],
      [2, 100, undefined],
    ] as const) {
      phone.waveFontScale = scale;
      let tree: ReactTestRenderer | undefined;
      act(() => {
        tree = create(createElement(SongRow, { ...shown, onPress: () => {} }));
      });
      const heights = tree!.root.findAll((node) => flat(node.props.style).height === height);
      assert.ok(heights.length > 0, `the row is ${height} dp tall at ${scale}`);
      const length = tree!.root.find(
        (node) => (node.type as unknown) === "text" && node.props.children === "4:09",
      );
      assert.equal(flat(length.props.style).width, width);
      act(() => tree?.unmount());
    }
  } finally {
    delete phone.waveFontScale;
  }
});

const phone = globalThis as { waveFontScale?: number; waveWindowWidth?: number };
const rendered = (
  state: object,
  {
    scale = 1,
    title = "Song",
    props = {},
    width = 400,
    inset = 0,
  }: { scale?: number; title?: string; props?: object; width?: number; inset?: number },
  read: (root: ReactTestRenderer["root"]) => void,
) => {
  phone.waveFontScale = scale;
  phone.waveWindowWidth = width;
  const shown = createSongListModel().row({ ...(song as object), title } as never, state, "song");
  let tree: ReactTestRenderer | undefined;
  try {
    act(() => {
      tree = create(
        createElement(
          RowInsetContext,
          { value: inset },
          createElement(SongRow, { ...shown, ...props, onPress: () => {} }),
        ),
      );
    });
    read(tree!.root);
  } finally {
    act(() => tree?.unmount());
    delete phone.waveFontScale;
    delete phone.waveWindowWidth;
  }
};
type Node = ReactTestRenderer["root"];
const textNode = (root: Node, text: string): Node =>
  root.find((node) => (node.type as unknown) === "text" && node.props.children === text);
/** The nearest drawn view around [node]. */
const viewOf = (node: Node): Node => {
  let at = node.parent!;
  while ((at.type as unknown) !== "view") at = at.parent!;
  return at;
};
const elements = (root: Node): number => root.findAll(() => true).length;

test("a row without a star mounts nothing for it, and the length stays the row's last (#2741)", () => {
  let plain = 0;
  let cells: unknown[] = [];
  const cellsOf = (root: Node) => viewOf(textNode(root, "4:09")).children;
  rendered({}, {}, (root) => {
    plain = elements(root);
    cells = [...cellsOf(root)];
  });
  rendered({ starred: true }, {}, (root) => {
    // The star alone is new: no cell around it.
    assert.equal(elements(root), plain + 1);
    assert.equal(cellsOf(root).length, cells.length + 1);
  });
});

test("from 1.3 times the text, the length ends the second line, selecting or not (#2741)", () => {
  for (const state of [{}, { starred: true }, { selection: "unchecked" }])
    for (const [scale, together] of [
      [1.15, false],
      // Android's 1.3, a 32-bit float.
      [Math.fround(1.3), true],
      [1.5, true],
      [2, true],
    ] as const)
      rendered(state, { scale }, (root) => {
        const line = viewOf(textNode(root, "Artist"));
        assert.equal(viewOf(textNode(root, "4:09")) === line, together, `${scale}`);
      });
});

test("a note with no room for its first letters is left out, for the name (#2741)", () => {
  const title = "Comfortably Awake (Live In Lisbon)";
  const texts = (root: Node) =>
    root
      .findAll((node) => (node.type as unknown) === "text")
      .map((node) => String(node.props.children));
  rendered({}, { title }, (root) => assert.ok(texts(root).includes(" (Live In Lisbon)")));
  // Both hands full: a grip, an adder and the check, at the largest text.
  const props = { accessory: createElement("i"), addedByInitial: "M" };
  rendered({ selection: "unchecked" }, { title, scale: 2, props }, (root) =>
    assert.ok(texts(root).includes("Comfortably Awake…")),
  );
});

test("a short note that fits shows, but for a list whose rows end short of the margin (#2741)", () => {
  const drawn = (state: object, options: object): string[] => {
    let texts: string[] = [];
    rendered(state, { title: "Angel (Live)", ...options }, (root) => {
      texts = root
        .findAll((node) => (node.type as unknown) === "text")
        .map((node) => String(node.props.children));
    });
    return texts;
  };
  const selecting = { selection: "unchecked" };
  for (const [state, options] of [
    [selecting, { width: 360, scale: 2 }],
    [selecting, { width: 360, scale: 1.8 }],
    [selecting, { width: 320, scale: 1.5 }],
    [{}, { width: 360, scale: 2, props: { explicit: true } }],
  ] as const)
    assert.ok(drawn(state, options).includes(" (Live)"), JSON.stringify([state, options]));
  // Beside an A–Z spine there is no room for it.
  assert.ok(drawn(selecting, { width: 360, scale: 2, inset: 48 }).includes("Angel…"));
  // Up Next's two cells, then a grip that says it takes one.
  const accessory = createElement("i");
  const at = { width: 360, scale: 2 };
  assert.ok(drawn(selecting, { ...at, props: { accessory } }).includes("Angel…"));
  assert.ok(drawn({}, { ...at, props: { accessory, accessoryWidth: 32 } }).includes(" (Live)"));
});

test("at large text the length ends its line beside an adder too, in its own cell (#2741)", () => {
  const props = { addedByInitial: "M" };
  rendered({}, { scale: 2, props }, (root) => {
    const length = textNode(root, "4:09");
    assert.equal(viewOf(length), viewOf(textNode(root, "Artist")));
    assert.equal(viewOf(length).children.at(-1), length.parent);
    assert.equal(flat(length.props.style).width, 80);
  });
});

test("a row's title is Subheadline and its second line Footnote, compact or not (#2850)", () => {
  for (const props of [{}, { compact: true }])
    rendered({}, { props }, (root) => {
      assert.match(String(textNode(root, "Song").props.className), /text-subheadline/);
      assert.match(String(textNode(root, "Artist").props.className), /text-footnote/);
    });
});

/** What Android 15 draws 0 to 30 sp at, at font scale 2.0, by its own curve. */
const AT_2 = [
  0, 2, 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 25, 26, 27, 28, 29, 30, 32, 34, 34.5, 35, 35.5, 36,
  36.33, 36.67, 37, 37.33, 37.67, 38,
];

test("a short name's note follows it by its own space where Android enlarges it by less (#2750)", () => {
  const drawing = globalThis as { waveDrawnTextSizes?: readonly number[] };
  drawing.waveDrawnTextSizes = AT_2;
  try {
    rendered({}, { scale: 2, title: "Short (Live)" }, (root) => {
      const { minWidth } = flat(textNode(root, "Short").props.style) as { minWidth: number };
      // "Short" is 2.579 em wide in Inter Medium: 69.6 dp at the 27 dp Subheadline draws at.
      assert.ok(minWidth <= 69.6 && minWidth > 60, `${minWidth}`);
    });
  } finally {
    delete drawing.waveDrawnTextSizes;
  }
});

test("a title's name keeps its floor and the note gives way by its length (#2741)", () => {
  const styles = (title: string, name: string, note: string) => {
    let found: Record<string, unknown>[] = [];
    rendered({}, { scale: 2, title }, (root) => {
      found = [name, note].map((text) => flat(textNode(root, text).props.style));
    });
    return found as [Record<string, number>, Record<string, number>];
  };
  const [name, short] = styles("Comfortably Awake (Live)", "Comfortably Awake", " (Live)");
  assert.equal(name.minWidth, 2.8 * 15 * 2);
  assert.ok(name.flexShrink! > short.flexShrink! * 100);
  const [whole, long] = styles(
    "Comfortably Awake (Live In Lisbon)",
    "Comfortably Awake",
    " (Live In Lisbon)",
  );
  assert.ok(long.flexShrink! > whole.flexShrink! * 100);
  assert.ok(long.minWidth! > 0);
});

/** [row]'s states drawn in one tree, laid out in sight, and what a change of them animates. */
const changing = (run: (update: (props: object) => number, root: () => Node) => void) => {
  const shown = createSongListModel().row(song, {}, "song");
  const row = (props: object) => createElement(SongRow, { ...shown, ...props, onPress: () => {} });
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(row({}), {
      createNodeMock: () => ({
        measureInWindow: (done: (...args: number[]) => void) => done(12, 50, 24, 24),
      }),
    });
  });
  try {
    run(
      (props) => {
        resetTimedAnimations();
        act(() => tree.update(row(props)));
        return timedAnimations();
      },
      () => tree.root,
    );
  } finally {
    act(() => tree.unmount());
  }
};
const BAR = "bg-accent";
const bars = (root: Node) =>
  root.findAll((node) => typeof node.type === "string" && node.props.className === BAR);

test("a download's bar opens and closes with it, still through its ticks (#3311)", () => {
  changing((update, root) => {
    assert.equal(update({ progress: 0.4 }), 1, "the bar opens");
    assert.equal(update({ progress: 0.8 }), 0, "a tick only widens it");
    assert.equal(flat(bars(root())[0]!.props.style).width, "80%");
    assert.equal(update({ progress: null, downloadedMark: "secondLine" }), 2, "bar out, mark in");
    assert.equal(flat(bars(root())[0]!.props.style).width, "80%", "it leaves as it last was");
  });
});

test("a row's star, title and marks animate on a change, never for the next song (#3311)", (t) => {
  // How much of a title cut short was in sight is a matter of time, not of the machine's speed.
  let now = 1000;
  t.mock.method(performance, "now", () => now);
  const phone = globalThis as { waveReduced?: boolean };
  changing((update) => {
    assert.equal(update({ starred: true }), 1);
    assert.equal(update({ starred: false }), 1);
    assert.equal(update({ playing: true }), 1, "the title turns to the playing one");
    now += 60;
    assert.equal(update({ dimmed: true }), 2, "cut short, both titles it was drawing fade off");
    assert.equal(update({ rowKey: "next", starred: true, playing: true, progress: 0.5 }), 0);
  });
  phone.waveReduced = true;
  try {
    changing((update, root) => {
      assert.equal(update({ starred: true, playing: true, progress: 0.5 }), 0);
      update({ progress: null });
      assert.equal(bars(root()).length, 0, "Remove animations leaves nothing on its way out");
    });
  } finally {
    delete phone.waveReduced;
  }
});

test("only the cell that showed an unavailable entry reveals its matching recording", () => {
  const shown = createSongListModel().row(song, {}, "same");
  const row = (rowKey: string, missing: boolean) =>
    createElement(SongRow, {
      ...shown,
      rowKey,
      recycleType: missing ? "unavailableEntry" : "ytSong",
      dimmed: missing,
      onPress: () => {},
    });
  let tree!: ReactTestRenderer;
  act(() => {
    tree = create(row("same", true));
  });
  const arrivals = () =>
    tree.root.findAll(
      (node) => typeof node.type === "string" && typeof node.props.entering === "function",
    );
  try {
    assert.equal(arrivals().length, 0);
    act(() => tree.update(row("same", false)));
    assert.equal(arrivals().length, 1);
    act(() => tree.update(row("same", true)));
    act(() => tree.update(row("other", false)));
    assert.equal(arrivals().length, 0);
  } finally {
    act(() => tree.unmount());
  }
});

test("a swipeable song keeps its duration and makes room for checks only on visible mode changes", () => {
  const screen = globalThis as { waveReduced?: boolean; waveFontScale?: number };
  const props = createSongListModel().row(song, {}, "song");
  const row = (selecting: boolean, checked = false, rowKey = "song") =>
    createElement(SongRow, {
      ...props,
      rowKey,
      selecting,
      checked,
      title: "Comfortably Awake (Live In Lisbon)",
      onPress: () => {},
      onSwipe: () => {},
      swipeLeft: "addToQueue",
    });
  let tree!: ReactTestRenderer;
  for (const reduced of [false, true]) {
    screen.waveReduced = reduced;
    screen.waveFontScale = 2;
    resetTimedAnimations();
    act(() => {
      tree = create(row(false));
    });
    try {
      const length = textNode(tree.root, "4:09");
      assert.equal(timedAnimations(), 0);
      act(() => tree.update(row(true)));
      assert.equal(textNode(tree.root, "4:09") === length, true);
      assert.equal(timedAnimations(), reduced ? 0 : 2, "the clock's two values");
      act(() => tree.update(row(true, true)));
      assert.equal(timedAnimations(), reduced ? 0 : 3, "the check itself fades");
      act(() => tree.update(row(false)));
      assert.equal(textNode(tree.root, "4:09") === length, true);
      assert.equal(timedAnimations(), reduced ? 0 : 5);
      act(() => tree.update(row(false, false, "new")));
      assert.equal(timedAnimations(), reduced ? 0 : 5, "another row in the cell starts nothing");
    } finally {
      act(() => tree.unmount());
      delete screen.waveReduced;
      delete screen.waveFontScale;
    }
  }
});

/** What decides where the number [rank] stands: the line's box, and how far aside its view is. */
const rankPlace = (root: Node, rank: number) => {
  const cell = viewOf(textNode(root, rank as never));
  const mover = viewOf(cell);
  let line = mover;
  while (flat(line.props.style)["height"] === undefined) line = viewOf(line);
  const { height, gap } = flat(line.props.style);
  const [aside] = (flat(mover.props.style)["transform"] ?? [{ translateX: 0 }]) as [
    { translateX: number | { get: () => number } },
  ];
  const x = aside.translateX;
  return {
    line: { height, gap },
    aside: typeof x === "number" ? x : x.get(),
  };
};

test("a ranking's fixed numbers stand where its rows' own do, and move with the check", () => {
  const ranked = { leading: { kind: "rankedCover", number: 2 } };
  const labels = (selecting: boolean) =>
    createElement(FixedRankLabels, { count: 2, checkable: () => selecting });
  const row = (selecting: boolean) => {
    const state = { ...ranked, ...(selecting ? { selection: "unchecked" } : {}) };
    const shown = createSongListModel().row(song, state as never, "song");
    assert.equal(shown.selecting, selecting);
    return createElement(SongRow, { ...shown, onPress: () => {} });
  };
  try {
    for (const scale of [1, 1.3, 2]) {
      phone.waveFontScale = scale;
      const [own, fixed] = [row, labels].map((of) => {
        let tree!: ReactTestRenderer;
        act(() => void (tree = create(of(false))));
        const rest = rankPlace(tree.root, 2);
        act(() => tree.update(of(true)));
        const opening = rankPlace(tree.root, 2);
        act(() => tree.unmount());
        act(() => void (tree = create(of(true))));
        const selecting = rankPlace(tree.root, 2);
        act(() => tree.unmount());
        return { rest, opening, selecting };
      });
      assert.deepEqual(fixed, own, `at ${scale}`);
      assert.deepEqual(
        [own!.rest, own!.selecting].map(({ aside }) => aside),
        [0, CHECK_ROOM],
      );
    }
  } finally {
    delete phone.waveFontScale;
  }
});

test("entering and leaving selection each render the rows in sight twice: as it starts and as it lands (#3358)", (t) => {
  /** The UI thread has drawn the checks' move to its end. */
  const checksLand = () =>
    (globalThis as { __waveTimingDone?: (finished: boolean) => void }).__waveTimingDone?.(true);
  // The checks' clock is the whole app's: what the tests above started ends first.
  act(checksLand);
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const props = createSongListModel().row(song, {}, "song");
  let commits = 0;
  const list = (selecting: boolean) =>
    createElement(
      Profiler,
      { id: "list", onRender: () => commits++ },
      Array.from({ length: 12 }, (_, row) =>
        createElement(SongRow, {
          ...props,
          key: row,
          rowKey: `song:${row}`,
          selecting,
          checked: false,
          onPress: () => {},
        }),
      ),
    );
  /** What of the rows' views a value moves. */
  const animated = () => {
    const moved = (value: unknown): boolean =>
      typeof (value as { get?: unknown } | null)?.get === "function" ||
      (Array.isArray(value) && value.some((part) => Object.values(part as object).some(moved)));
    const styles = tree.root
      .findAll((node) => (node.type as unknown) === "view")
      .flatMap((node) => [node.props.style].flat(9) as (object | undefined)[]);
    const names = styles.flatMap((style) => Object.entries(style ?? {}));
    return [...new Set(names.filter(([, value]) => moved(value)).map(([name]) => name))].sort();
  };
  let tree!: ReactTestRenderer;
  act(() => void (tree = create(list(false))));
  try {
    for (const selecting of [true, false]) {
      commits = 0;
      act(() => tree.update(list(selecting)));
      assert.equal(commits, 1, "the render that starts it");
      assert.deepEqual(animated(), ["opacity", "transform"], "and nothing that lays out again");
      act(() => t.mock.timers.tick(5_000));
      assert.equal(commits, 1, "nothing renders while it moves");
      act(checksLand);
      assert.equal(commits, 2, "every row lands in one");
      act(() => t.mock.timers.tick(5_000));
      assert.equal(commits, 2);
    }
  } finally {
    act(() => tree.unmount());
  }
});
