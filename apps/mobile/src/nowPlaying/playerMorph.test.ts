import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { createElement, Fragment } from "react";
import { act, create } from "react-test-renderer";

import { loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";
import { easedTo, onUi, threadedReanimated } from "../perf/uiThreadStub.ts";
import { windowRelativePillTop } from "./playerMorphGeometry.ts";

// The mini player's and the player's parts as Reanimated keeps them: a property a style stops
// returning would stay as it was (#3265), so each style is read frame by frame over the last one.

type Style = Record<string, unknown>;
const HEIGHT = 800;
const state = { offset: HEIGHT, reduced: false, shown: false };
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true, playerMorphTest: { state, HEIGHT } });
const t = "globalThis.playerMorphTest";

const [morph] = await loadWithStubs<[typeof import("./playerMorph.tsx")]>(
  [import.meta.resolve("./playerMorph.tsx")],
  {
    ...nativeStubs(),
    "react-native": stubModule(`
      export const View = "view", StyleSheet = { absoluteFill: {} };
      export const Dimensions = { get: () => ({ fontScale: 1 }) };
      export const useWindowDimensions = () => ({ width: 400, height: ${t}.HEIGHT });
    `),
    "@/native/drawnTextSizes": stubModule("export const drawnTextSizes = (scale) => [0, scale];"),
    "react-native-reanimated": threadedReanimated,
    "@/motion/motionDuration": stubModule(`
      export const useReducedMotion = () => ${t}.state.reduced;
      export const motionDuration = (ms) => ms, timingConfig = (duration) => ({ duration });
    `),
    "@/theme/useThemeColor": stubModule("export const useThemeColor = () => 'white';"),
    "@/playback/miniPlayerShape": stubModule(
      `export const ART_RADIUS = 20, MINI_BUTTON = 48, MINI_PLAY = 24;`,
    ),
    "./sheet": stubModule(`
      export const nowPlayingTravel = () => ${t}.HEIGHT;
      export const sheetHeight = { get: () => ${t}.HEIGHT };
      export const sheetOffset = { get: () => ${t}.state.offset };
      export const isNowPlayingShown = () => ${t}.state.shown;
    `),
  },
);

const TABS = { x: 24, y: 650, width: 352, height: 56 };
const LIBRARY = { ...TABS, y: 720 };
const tabs = {};
const library = {};
const ref = (x: number, y: number, width: number, height: number) => ({
  current: {
    measureLayout: (_: unknown, then: (...rect: number[]) => void) => then(x, y, width, height),
  } as never,
});
const travel = (dy: number, still: boolean): number => onUi(() => morph.sheetTravel(dy, still));
const part = (name: Parameters<typeof morph.useMiniPartStyle>[0]) => {
  const read = morph.useMiniPartStyle(name) as unknown as () => Style;
  let drawn: Style = {};
  return (offset: number): Style => {
    state.offset = offset;
    drawn = { ...drawn, ...onUi(read) };
    return drawn;
  };
};
/** What [use] returns in a component, for the hooks that read a context. */
const inComponent = <T>(use: () => T): T => {
  let got: { readonly value: T } | undefined;
  act(
    () =>
      void create(
        createElement(() => {
          got = { value: use() };
          return null;
        }),
      ),
  );
  assert.ok(got);
  return got.value;
};
const container = (offset: number) => {
  state.offset = offset;
  let drawn: Record<"top" | "bottom" | "content", Style> | undefined;
  function Container() {
    const { top, bottom, content } = morph.useMorphContainer() as unknown as Record<
      "top" | "bottom" | "content",
      () => Style
    >;
    drawn = { top: onUi(top), bottom: onUi(bottom), content: onUi(content) };
    return null;
  }
  act(() => void create(createElement(Container)));
  assert.ok(drawn);
  return drawn;
};

beforeEach(() => {
  Object.assign(state, { offset: HEIGHT, reduced: false, shown: false });
  easedTo().length = 0;
  morph.placeMiniPlayer(tabs, TABS);
  morph.measureMiniPart("credits", ref(64, 6, 180, 44), ref(0, 0, 0, 0));
});

test("a finger's travel carries the container's top edge with it, on either mini player", () => {
  assert.equal(travel(-TABS.y, false), -HEIGHT);
  morph.placeMiniPlayer(library, LIBRARY);
  assert.equal(travel(-LIBRARY.y, false), -HEIGHT);
  assert.equal(travel(-100, true), -100, "a plain sheet moves with the finger");
});

test("the opening starts at the mini player's window position through intermediate frames", () => {
  const windowTop = windowRelativePillTop(HEIGHT, 72, 56);
  morph.placeMiniPlayer(tabs, { ...TABS, y: windowTop });
  state.offset = HEIGHT / 2;
  const frame = container(HEIGHT / 2);
  const transform = frame.top["transform"] as {
    translateX?: number;
    translateY?: number;
    scale?: number;
  }[];
  assert.ok(Math.abs(transform[0]!.translateX!) < 0.001);
  assert.equal(transform[1]!.translateY, 312);
  assert.equal(transform[2]!.scale, 0.94);
});

test("the mini player of the screen in sight counts, however the two hear of the change", () => {
  morph.placeMiniPlayer(library, LIBRARY);
  // The tabs' leaves after the Library's came: it isn't the one that counts any more.
  morph.placeMiniPlayer(tabs, null);
  assert.equal(travel(-LIBRARY.y, false), -HEIGHT);
  // Coming back lays nothing out again: its place is told again.
  morph.placeMiniPlayer(library, null);
  morph.placeMiniPlayer(tabs, TABS);
  assert.equal(travel(-TABS.y, false), -HEIGHT);
  // With none in sight the player comes from below the window.
  morph.placeMiniPlayer(tabs, null);
  assert.equal(travel(-HEIGHT, false), -HEIGHT);
});

test("a link that closes onto another screen moves the pill there instead of jumping", () => {
  assert.deepEqual(easedTo(), []);
  state.shown = true;
  morph.placeMiniPlayer(library, LIBRARY);
  assert.deepEqual(easedTo(), [LIBRARY.y]);
});

test("the mini player's copies show only while the container moves, and leave nothing behind", () => {
  const title = part("title");
  assert.equal(title(HEIGHT)["opacity"], 0, "closed, the mini player draws its own");
  assert.equal(title(HEIGHT - 8)["opacity"], 1);
  assert.equal(title(0)["opacity"], 0, "open, the player draws its own");
  assert.deepEqual(title(0)["transform"], [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }]);
  assert.equal(morph.miniContentsOpacity(HEIGHT - 8, HEIGHT, false), 0);
  assert.equal(morph.miniContentsOpacity(HEIGHT, HEIGHT, false), 1);
});

test("with animations removed the player is a plain sheet and the mini player keeps its contents", () => {
  state.reduced = true;
  const { top, bottom, content } = container(300);
  assert.deepEqual(top["transform"], [{ translateX: 0 }, { translateY: 300 }, { scale: 1 }]);
  assert.equal(top["borderRadius"], 0);
  assert.deepEqual(bottom["transform"], [{ translateY: 0 }]);
  assert.deepEqual(content["transform"], [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }]);
  assert.equal(part("title")(300)["opacity"], 0);
  assert.equal(morph.miniContentsOpacity(300, HEIGHT, true), 1);
});

test("closed, the whole player waits just below the window; open, nothing moves it", () => {
  const shut = container(HEIGHT);
  assert.deepEqual(shut.top["transform"], [
    { translateX: 0 },
    { translateY: HEIGHT },
    { scale: 1 },
  ]);
  const open = container(0);
  assert.deepEqual(open.top["transform"], [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }]);
  assert.equal(open.top["borderRadius"], 0);
});

test("before any mini player is laid out the player is a plain sheet, drawn whole all the way", () => {
  morph.placeMiniPlayer(tabs, { x: 0, y: 0, width: 0, height: 0 });
  assert.equal(container(300).top["borderRadius"], 0);
  assert.equal(part("title")(300)["opacity"], 0, "no copy of a mini player that isn't there");
  let tree: ReturnType<typeof create> | undefined;
  act(() => {
    tree = create(createElement(morph.ArrivingPart, { when: "foot" }));
  });
  const [, fade] = tree!.root.findByType("view" as never).props["style"] as [unknown, () => Style];
  const arriving = onUi(fade);
  assert.equal(arriving["opacity"], 1);
});

test("a pill that moves and comes back before the UI thread hears of it is where it last was", () => {
  onUi(() => {});
  morph.placeMiniPlayer(tabs, { ...TABS, height: 80 });
  morph.placeMiniPlayer(tabs, TABS);
  assert.equal(
    container(HEIGHT - 1).top["borderRadius"],
    container(HEIGHT - 1).bottom["borderRadius"],
  );
  const radius = Number(container(HEIGHT - 1).top["borderRadius"]);
  assert.ok(Math.abs(radius * (TABS.width / 400) - TABS.height / 2) < 1, `${radius}`);
});

test("every part travels from the first open, laid out in one pass (#3282)", async () => {
  morph.measureMiniPart("art", ref(8, 6, 44, 44), ref(0, 0, 0, 0));
  morph.measureMiniPart("transport", ref(256, 4, 96, 48), ref(0, 0, 0, 0));
  const parts = ["cover", "title", "artist", "play", "next", "previous", "left", "right"] as const;
  const places = parts.map((name, at) => ref(20 + at * 30, 100 + at * 60, 48, 48));
  morph.playerContent({} as never);
  let made = 0;
  let tree: ReturnType<typeof create> | undefined;
  act(() => {
    tree = create(
      createElement(
        Fragment,
        null,
        parts.map((name) => createElement(morph.MorphingPart, { key: name, part: name })),
      ),
      { createNodeMock: () => places[made++]!.current },
    );
  });
  const views = tree!.root.findAllByType("view" as never);
  for (const view of views) (view.props["onLayout"] as (event: object) => void)({});
  await Promise.resolve();
  state.offset = HEIGHT / 2;
  const still = views.flatMap((view, at) => {
    const [, moving] = view.props["style"] as [unknown, () => Style];
    const [x, y] = onUi(moving)["transform"] as [Style, Style];
    return x["translateX"] === 0 && y["translateY"] === 0 ? [parts[at]] : [];
  });
  assert.deepEqual(still, [], "these have no target");
});

/** The style of the view [element] draws, read on the UI thread at [offset]. */
const styleOf = (element: Parameters<typeof create>[0]) => {
  let tree: ReturnType<typeof create> | undefined;
  act(() => {
    tree = create(element, { createNodeMock: () => ref(0, 100, 300, 48).current });
  });
  const [, read] = tree!.root.findByType("view" as never).props["style"] as [unknown, () => Style];
  return (offset: number): Style => {
    state.offset = offset;
    return onUi(read);
  };
};

test("right after Next, the copies stand in until the player draws their song (#3283)", () => {
  morph.measureMiniPart("art", ref(8, 6, 44, 44), ref(0, 0, 0, 0));
  const songs = { copies: "b", player: "a" };
  function Songs() {
    morph.useSongDrawn("copies", songs.copies);
    morph.useSongDrawn("player", songs.player);
    return null;
  }
  let drawn: ReturnType<typeof create> | undefined;
  act(() => {
    drawn = create(createElement(Songs));
  });
  const own = styleOf(createElement(morph.MorphingPart, { part: "cover" }));
  const album = styleOf(createElement(morph.ArrivingPart, { when: "album" }));
  const copy = part("cover");
  for (const offset of [HEIGHT * 0.7, HEIGHT * 0.2, 0]) {
    assert.equal(own(offset)["opacity"], 0, `the player's at ${offset}`);
    assert.equal(copy(offset)["opacity"], 1, `the copy at ${offset}`);
    assert.equal(album(offset)["opacity"], 0, `the album line at ${offset}`);
  }
  assert.equal(copy(HEIGHT)["opacity"], 0, "closed, the mini player draws its own");
  songs.player = "b";
  act(() => drawn!.update(createElement(Songs)));
  assert.equal(own(HEIGHT * 0.7)["opacity"], 1);
  assert.equal(copy(HEIGHT * 0.2)["opacity"], 0);
  // Behind the Queue the player's view is gone, and says nothing of its song.
  songs.player = "a";
  act(() => drawn!.update(createElement(Songs)));
  act(() => drawn!.unmount());
  assert.equal(own(HEIGHT * 0.7)["opacity"], 1);
});

test("the copy stands in for the player's cover until it has a picture, never once it is up (#3358)", () => {
  morph.measureMiniPart("art", ref(8, 6, 44, 44), ref(0, 0, 0, 0));
  let cover: string | null = "a";
  let loaded = (): void => {};
  function Cover() {
    loaded = morph.useCoverDrawn(cover);
    return null;
  }
  let drawn: ReturnType<typeof create> | undefined;
  act(() => {
    drawn = create(createElement(Cover));
  });
  const own = styleOf(createElement(morph.MorphingPart, { part: "cover" }));
  const title = styleOf(createElement(morph.MorphingPart, { part: "title" }));
  const copy = part("cover");
  const both = (offset: number) => [own(offset)["opacity"], copy(offset)["opacity"]];
  assert.deepEqual(both(HEIGHT * 0.2), [0, 1], "nothing loaded yet");
  assert.equal(title(HEIGHT * 0.2)["opacity"], 1, "the lines don't wait");
  assert.deepEqual(both(0), [1, 0], "up, the player shows its own whatever came of it");
  assert.deepEqual(both(HEIGHT), [1, 0], "closed too");
  loaded();
  assert.deepEqual(both(HEIGHT * 0.2), [1, 0]);
  cover = "b";
  act(() => drawn!.update(createElement(Cover)));
  assert.deepEqual(both(HEIGHT * 0.2), [0, 1], "another cover waits again");
  cover = null;
  act(() => drawn!.update(createElement(Cover)));
  assert.deepEqual(both(HEIGHT * 0.2), [1, 0], "with none there is nothing to wait for");
  cover = "c";
  act(() => drawn!.update(createElement(Cover)));
  act(() => drawn!.unmount());
  assert.deepEqual(both(HEIGHT * 0.2), [1, 0], "the player's gone");
});

test("the scrubber shows only once the album line is off it, and whole when open (#3283)", async () => {
  const scrubber = styleOf(createElement(morph.ArrivingPart, { when: "scrubber" }));
  const foot = styleOf(createElement(morph.ArrivingPart, { when: "foot" }));
  assert.ok(Number(foot(HEIGHT * 0.2)["opacity"]) > 0.2, "the slots are on their way");
  assert.equal(scrubber(HEIGHT * 0.2)["opacity"], 0);
  assert.equal(scrubber(0)["opacity"], 1);
  // Over Lyrics no line crosses it.
  act(
    () =>
      void create(
        createElement(() => {
          morph.usePlayerDraws(false, true);
          return null;
        }),
      ),
  );
  assert.equal(scrubber(HEIGHT * 0.2)["opacity"], foot(HEIGHT * 0.2)["opacity"]);
  act(
    () =>
      void create(
        createElement(() => {
          morph.usePlayerDraws(true, true);
          return null;
        }),
      ),
  );
});

test("the two covers draw one corner all the way, on the approved line (#3298)", async () => {
  const SIDE = 340;
  morph.measureMiniPart("art", ref(8, 6, 44, 44), ref(0, 0, 0, 0));
  morph.playerContent({} as never);
  let tree: ReturnType<typeof create> | undefined;
  act(() => {
    tree = create(createElement(morph.MorphingPart, { part: "cover" }), {
      createNodeMock: () => ref(30, 100, SIDE, SIDE).current,
    });
  });
  const view = tree!.root.findByType("view" as never);
  (view.props["onLayout"] as (event: object) => void)({});
  await Promise.resolve();
  const [, own] = view.props["style"] as [unknown, () => Style];
  const copy = part("cover");
  const ownCorner = inComponent(() => morph.useCoverCorner(SIDE)) as unknown as () => Style;
  const copyCorner = morph.useMiniCoverCorner() as unknown as () => Style;
  const drawn = (style: Style, corner: Style): number =>
    Number(corner["borderRadius"]) * (style["transform"] as { scale?: number }[])[2]!.scale!;
  const steps = Array.from({ length: 99 }, (_, at) => (at + 1) / 100);
  for (const progress of [...steps, ...steps.toReversed()]) {
    const copied = drawn(copy(HEIGHT * (1 - progress)), onUi(copyCorner));
    const approved = 20 + (15 - 20) * progress;
    assert.ok(Math.abs(drawn(onUi(own), onUi(ownCorner)) - approved) < 0.01);
    assert.ok(Math.abs(copied - approved) < 0.01, `${copied}, not ${approved}, at ${progress}`);
  }
});

test("over Lyrics the mini player's cover leaves with the corner it has there (#3298)", () => {
  morph.measureMiniPart("art", ref(8, 6, 44, 44), ref(0, 0, 0, 0));
  const draw = (credits: boolean) =>
    act(
      () =>
        void create(
          createElement(() => {
            morph.usePlayerDraws(credits, true);
            return null;
          }),
        ),
    );
  draw(false);
  state.offset = HEIGHT * 0.9;
  const corner = morph.useMiniCoverCorner() as unknown as () => Style;
  assert.equal(onUi(corner)["borderRadius"], 20);
  draw(true);
});

/** The player's three parts, the header's and the player's credits, laid out, with the pages [turned] so far. */
const pages = async (cover: boolean, step = 1, waitingForRoot = false) => {
  const turned = { at: 0, get: () => turned.at };
  const parts = ["cover", "title", "artist"] as const;
  const PLAYER = [ref(20, 100, 336, 336), ref(20, 450, 200, 26), ref(20, 480, 100, 22)];
  const HEADER = ref(20, 60, 56, 56);
  const places = [...PLAYER, HEADER];
  let made = 0;
  let tree: ReturnType<typeof create> | undefined;
  morph.playerContent(waitingForRoot ? null : ({} as never));
  const Turns = () => {
    morph.useTurnsToQueue(cover);
    return null;
  };
  act(() => {
    tree = create(
      createElement(
        morph.PagesTurned,
        { value: turned as never },
        createElement(Turns),
        parts.map((name) =>
          createElement(morph.MorphingPart, {
            key: name,
            part: name,
            step: name === "cover" ? ({ get: () => step } as never) : undefined,
          }),
        ),
        parts.map((name) => createElement(morph.TurnedPart, { key: `queue-${name}`, part: name })),
        createElement(morph.ArrivingPart, { when: "credits" }),
      ),
      { createNodeMock: () => places[made++]!.current },
    );
  });
  const views = tree!.root.findAllByType("view" as never);
  for (const view of views) (view.props["onLayout"] as ((event: object) => void) | undefined)?.({});
  await Promise.resolve();
  state.offset = 0;
  const styles = views.map((view) => (view.props["style"] as [unknown, () => Style])[1]);
  return {
    at: (value: number) => {
      turned.at = value;
      return styles.map((read) => onUi(read));
    },
    leave: () => act(() => tree!.unmount()),
  };
};
const REST = [{ translateX: 0 }, { translateY: 0 }, { scale: 1 }];

test("a turn under way picks up the covers when their measurement root arrives (#3369)", async () => {
  const { at, leave } = await pages(true, 1, true);
  try {
    assert.deepEqual(at(0.5)[0]!["transform"], REST);
    morph.playerContent({} as never);
    await Promise.resolve();
    const half = at(0.5);
    assert.equal(half[3]!["opacity"], 0);
    assert.notDeepEqual(half[0]!["transform"], REST);
  } finally {
    leave();
  }
});

test("the old cover leaving after a song change keeps the new one's Queue journey (#3369)", async () => {
  // CoverSwap keeps the outgoing artwork mounted until the new one has settled.
  const Outgoing = () => {
    morph.useTurnsToQueue(true);
    return null;
  };
  let old!: ReturnType<typeof create>;
  act(() => {
    old = create(createElement(Outgoing));
  });
  const { at, leave } = await pages(true, 0.92);
  try {
    const halfway = at(0.5);
    assert.equal(halfway[3]!["opacity"], 0);
    act(() => old.unmount());
    for (const turn of [0.5, 0.25, 0, 0.5, 1, 0.5]) {
      const styles = at(turn);
      if (turn === 0.5) assert.deepEqual(styles, halfway);
      if (turn === 1) assert.equal(styles[0]!["opacity"], 0);
    }
  } finally {
    leave();
  }
});

test("the cover goes to the Queue's header under the finger, one showing", async () => {
  const { at, leave } = await pages(true);
  assert.deepEqual(
    at(0).map(({ opacity }) => opacity),
    [1, 1, 1, 1, 1, 1, 1],
  );
  assert.deepEqual(at(0)[0]!["transform"], REST);
  const half = at(0.5);
  assert.deepEqual(
    half.map(({ opacity }) => opacity),
    [1, 0, 0, 0, 0, 0, 0],
  );
  // The page is half a window to the left by then: the cover stands midway on the screen.
  const [x, y, scale] = half[0]!["transform"] as [Style, Style, Style];
  assert.equal(Number(x["translateX"]) - 200, (48 - 188) / 2);
  assert.equal(y["translateY"], (88 - 268) / 2);
  assert.ok(Math.abs(Number(scale["scale"]) - 196 / 336) < 1e-9);
  // The same place whichever way it goes, and a drag that stops holds it there.
  at(0.8);
  assert.deepEqual(at(0.5), half);
  assert.deepEqual(
    at(1).map(({ opacity }) => opacity),
    [0, 0, 0, 1, 1, 1, 0],
  );
  leave();
});

test("the header's own cover takes over in the same place, one always whole (#3358)", async () => {
  const { at, leave } = await pages(true);
  // Where each is drawn on the screen, its page sliding under it: middle across, middle down, side.
  const drawn = (style: Style, [x, y, side]: number[], page: number) => {
    const [dx, dy, by] = style["transform"] as [Style, Style, Style];
    return [
      x! + page + Number(dx["translateX"]),
      y! + Number(dy["translateY"]),
      side! * Number(by["scale"]),
    ];
  };
  for (let step = 1; step < 100; step += 1) {
    const turned = step / 100;
    const styles = at(turned);
    const own = drawn(styles[0]!, [188, 268, 336], -turned * 400);
    const header = drawn(styles[3]!, [48, 88, 56], (1 - turned) * 400);
    own.forEach((value, n) => assert.ok(Math.abs(value - header[n]!) < 1e-6, `at ${turned}`));
    assert.equal(Math.max(Number(styles[0]!["opacity"]), Number(styles[3]!["opacity"])), 1);
  }
  assert.deepEqual(at(1)[3]!["transform"], REST);
  leave();
});

test("the words never travel: the player's fade out early, the header's in where they stay (#3358)", async () => {
  const { at, leave } = await pages(true);
  let before = 1;
  for (let step = 1; step <= 100; step += 1) {
    const turned = step / 100;
    const [cover, title, artist, , headTitle, headArtist, credits] = at(turned) as Style[];
    assert.deepEqual(title!["transform"], REST);
    // The star, the chevron and the album line go with the title.
    for (const other of [artist, credits]) assert.equal(other!["opacity"], title!["opacity"]);
    assert.ok(Number(title!["opacity"]) <= before);
    before = Number(title!["opacity"]);
    // Its page is still that far to the right: on the screen the header's title stands still.
    const [{ translateX }] = headTitle!["transform"] as [{ translateX: number }];
    assert.ok(Math.abs(translateX + (1 - turned) * 400) < 1e-9);
    assert.deepEqual(headArtist, headTitle);
    const shows = Number(headTitle!["opacity"]);
    assert.ok(shows === 0 || Number(title!["opacity"]) === 0, `two titles at ${turned}`);
    // The cover's right edge has passed the header's words before any of them shows.
    const [x, , by] = cover!["transform"] as [Style, Style, Style];
    const right = 188 - turned * 400 + Number(x["translateX"]) + 168 * Number(by["scale"]);
    assert.ok(shows === 0 || right <= 88, `the cover reaches ${right} at ${turned}`);
  }
  assert.equal(at(0.3)[1]!["opacity"], 0);
  assert.deepEqual(at(1)[4], { opacity: 1, transform: REST });
  leave();
});

test("a paused cover arrives as large as the header's", async () => {
  const { at, leave } = await pages(true, 0.9);
  const [, , scale] = at(0.99999)[0]!["transform"] as [Style, Style, Style];
  assert.ok(Math.abs(Number(scale["scale"]) * 0.9 * 336 - 56) < 0.01);
  leave();
});

test("under a party's code, or with animations removed, each page keeps its own parts", async () => {
  const code = await pages(false);
  const styles = code.at(0.5);
  for (const style of styles) assert.equal(style["opacity"], 1);
  for (const style of styles.slice(0, 6)) assert.deepEqual(style["transform"], REST);
  code.leave();
  state.reduced = true;
  const still = await pages(true);
  for (const style of still.at(0.5)) assert.equal(style["opacity"], 1);
  assert.deepEqual(still.at(0.5)[0]!["transform"], REST);
  still.leave();
});

test("the album line is where the credits have dropped to, and rests when the player is open", () => {
  const rest = { left: 24, top: 560, right: 106, bottom: 582 };
  const now = morph.partNow("album", rest);
  const at = (offset: number) => {
    state.offset = offset;
    return onUi(now);
  };
  assert.deepEqual(at(0), rest);
  const half = at(HEIGHT / 2);
  const closed = at(HEIGHT);
  assert.ok(rest.top < half.top && half.top < closed.top, "it goes down with the sheet");
  assert.equal(half.bottom - half.top, 22);
  assert.deepEqual([half.left, half.right], [24, 106]);
});

test("the cover, once closed, is the mini player's", () => {
  morph.measureMiniPart("art", ref(8, 6, 44, 44), ref(0, 0, 0, 0));
  const read = morph.partNow("cover", { left: 0, top: 0, right: 1, bottom: 1 });
  state.offset = 0;
  assert.deepEqual(onUi(read), { left: 0, top: 0, right: 1, bottom: 1 });
});
