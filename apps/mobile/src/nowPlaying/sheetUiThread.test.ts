import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";
import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";

// Now Playing's tap, close handle and drag releases start their spring on the UI thread, then JS
// follows with the same step, told the spring is already running (#1604). Worklets run here as
// plain functions, `scheduleOnRN` at once, and every spring waits for the test to end it.

type Spring = { readonly to: number; readonly done: ((finished?: boolean) => void) | undefined };
type Mark = { readonly mark: string; readonly id: number; readonly at?: number };
const state = {
  springs: [] as Spring[],
  marks: [] as Mark[],
  offset: 0,
  frames: [] as (() => void)[],
  // When set, each queue holds work until the test lets that thread run.
  ui: null as (() => void)[] | null,
  queue: null as (() => void)[] | null,
};
Object.assign(globalThis, {
  IS_REACT_ACT_ENVIRONMENT: true,
  requestAnimationFrame: (run: () => void) => state.frames.push(run),
  __sheetUi: state,
});

const stub = (source: string): string => `data:text/javascript,${encodeURIComponent(source)}`;
const t = "globalThis.__sheetUi";
const stubs: Record<string, string> = {
  "@/lib/timing": stub(`
    const mark = (name, id, at) => ${t}.marks.push({ mark: name, id, at });
    let next = 0;
    export const beginTiming = (kind) => { const id = ++next; mark(kind, id); return id; };
    export const activeTiming = () => null;
    export const dismissTiming = () => {};
    export const noteTimingLinkClose = () => {};
    export const timingLinkNavigated = () => {};
    export const setTimingSurface = () => {};
    export const timingTransitionEnd = (id) => mark("end", id);
    export const timingResponse = (id) => mark("response", id);
    export const timingDispatched = () => mark("dispatch", 0);
    export const timingUiStarted = (id, at) => mark("ui", id, at);
    export const timingSurfaceCommitted = (id) => mark("committed", id);
  `),
  "react-native": stub(`export const Dimensions = { get: () => ({ height: 800, width: 400 }) };`),
  "react-native-reanimated": stub(`
    export const makeMutable = (value) => {
      let v = value;
      return { get: () => v, set: (n) => { v = n; } };
    };
    // A spring is assigned as its target; the test ends it through its callback.
    export const withSpring = (to, config, done) => {
      ${t}.springs.push({ to, done });
      return to;
    };
  `),
  "./carryVelocity": stub(`export const carryVelocity = (spring) => spring;`),
  "react-native-worklets": stub(`
    export const scheduleOnUI = (run, ...args) => {
      if (${t}.ui === null) run(...args);
      else ${t}.ui.push(() => run(...args));
    };
    export const scheduleOnRN = (run, ...args) => {
      if (${t}.queue === null) run(...args);
      else ${t}.queue.push(() => run(...args));
    };
    export const createSynchronizable = (value) => {
      let v = value;
      return { getDirty: () => v, getBlocking: () => v, setBlocking: (n) => { v = n; } };
    };
  `),
  // The long-press menus' claim on the touch, kept as Core's createMenuTouchOwnership keeps it.
  "@/motion/heldTouch": stub(`
    let owner = { revision: 0, held: false };
    export const menuTouchOwnership = {
      get: () => owner,
      claim: () => { owner = { revision: owner.revision + 1, held: true }; },
      release: () => { owner = { ...owner, held: false }; },
      allows: (revision) => !owner.held && owner.revision === revision,
    };
    ${t}.ownership = menuTouchOwnership;
  `),
  "@/overlay/overlay": stub(`export const dismissAllOverlays = () => {};`),
  "@/perf/perf": stub(`export const perfMark = () => {};`),
};
const hooks = registerHooks({
  resolve(specifier, context, next) {
    const url = stubs[specifier];
    if (url !== undefined) return { url, shortCircuit: true };
    if (specifier === "./linkClose") return next("./linkClose.ts", context);
    if (specifier === "@wave/client/externalStore")
      return next(
        new URL("../../../../packages/client/src/externalStore.ts", import.meta.url).href,
        context,
      );
    return next(specifier, context);
  },
});
const sheet = await import("./sheet.ts");
const menuTouchOwnership = (
  state as unknown as {
    ownership: {
      get: () => { revision: number; held: boolean };
      claim: () => void;
      release: () => void;
    };
  }
).ownership;
const { createPageTurn, createRelatedMotion } = await import("./pageTurn.ts");
hooks.deregister();

const lastSpring = (): Spring => {
  const spring = state.springs.at(-1);
  assert.ok(spring !== undefined, "a spring started");
  return spring;
};
const settle = (spring: Spring, finished = true): void => spring.done?.(finished);
const marks = (name: string): Mark[] => state.marks.filter((entry) => entry.mark === name);

beforeEach(() => {
  // Each test starts from a closed sheet with nothing timed yet.
  if (sheet.isNowPlayingShown()) {
    sheet.closeNowPlaying();
    settle(lastSpring());
  }
  assert.equal(sheet.isNowPlayingShown(), false);
  state.springs.length = 0;
  state.marks.length = 0;
  state.ui = null;
  state.queue = null;
  state.frames.length = 0;
  menuTouchOwnership.release();
  // Taps whose presses never came are an earlier touch's: a later press drops them.
  sheet.pressFollowsUiTap("miniPlayer", performance.now() + 1000);
  sheet.pressFollowsUiTap("closeHandle", performance.now() + 1000);
});

/** Runs what the UI thread scheduled on JS meanwhile, the first [count] of it or all. */
const flush = (count = Number.POSITIVE_INFINITY): void => {
  const queued = state.queue ?? [];
  for (let ran = 0; ran < count && queued.length > 0; ran++) queued.shift()?.();
};

test("a tap on the mini player starts the rise on the UI thread, and JS starts no second one", () => {
  const before = performance.now();
  const lift = before;
  sheet.tapOpenNowPlayingOnUi();
  assert.equal(state.springs.length, 1, "one spring, the UI thread's");
  assert.equal(lastSpring().to, 0, "it rises to open");
  assert.equal(sheet.isNowPlayingShown(), true, "JS followed it");
  // The open is timed, its first frame counted from the UI thread's start.
  const [open] = marks("nowPlayingOpen");
  assert.ok(open !== undefined);
  const [ui] = marks("ui");
  assert.equal(ui?.id, open.id);
  assert.ok(ui.at !== undefined && ui.at >= before);
  assert.equal(marks("dispatch").length, 1, "the spring's start is the open's dispatch");
  // The press under the tap hears its lift after: it does nothing.
  assert.equal(sheet.pressFollowsUiTap("miniPlayer", lift), true);
  assert.equal(state.springs.length, 1);
  // The UI thread's spring ending ends the open.
  settle(lastSpring());
  assert.deepEqual(
    marks("end").map((entry) => entry.id),
    [open.id],
  );
});

test("JS hearing the press before the UI thread's start doesn't open the sheet twice", () => {
  // A screen reader's activation: no tap on the UI thread, so the press opens the sheet itself.
  assert.equal(sheet.pressFollowsUiTap("miniPlayer", Number.NaN), false);
  sheet.openNowPlaying();
  assert.equal(state.springs.length, 1);
  // A tap now finds the sheet opening on the UI thread's copy too: nothing more starts.
  sheet.tapOpenNowPlayingOnUi();
  assert.equal(state.springs.length, 1);
  assert.equal(marks("nowPlayingOpen").length, 1);
});

test("the close handle's tap closes from the UI thread, and the sheet hides when its spring ends", () => {
  sheet.openNowPlaying();
  settle(lastSpring());
  let hidden = 0;
  const stop = sheet.onNowPlayingHidden(() => hidden++);
  const lift = performance.now();
  sheet.tapCloseNowPlayingOnUi();
  assert.equal(lastSpring().to, 800, "it springs below the screen");
  assert.equal(marks("nowPlayingClose").length, 1, "the close is timed");
  assert.equal(marks("ui").at(-1)?.id, marks("nowPlayingClose")[0]?.id);
  assert.equal(
    sheet.pressFollowsUiTap("closeHandle", lift),
    true,
    "the chevron's press does nothing more",
  );
  assert.equal(hidden, 0);
  settle(lastSpring());
  assert.equal(hidden, 1);
  assert.equal(sheet.isNowPlayingShown(), false);
  stop();
});

test("a tap on the mini player while the sheet leaves turns it around, and the old spring's end is ignored", () => {
  sheet.openNowPlaying();
  settle(lastSpring());
  sheet.tapCloseNowPlayingOnUi();
  const closing = lastSpring();
  sheet.tapOpenNowPlayingOnUi();
  const reopening = lastSpring();
  assert.notEqual(reopening, closing);
  assert.equal(reopening.to, 0);
  // The closing spring was taken over by the reopening one.
  settle(closing, false);
  assert.equal(sheet.isNowPlayingShown(), true);
  settle(reopening);
  assert.equal(sheet.isNowPlayingShown(), true);
  // Back also starts a closing spring.
  sheet.closeNowPlaying(undefined, "Back");
  settle(lastSpring());
  assert.equal(sheet.isNowPlayingShown(), false);
});

test("what left the closing player hears it open again half way, and not what it does after", () => {
  sheet.openNowPlaying();
  settle(lastSpring());
  let openings = 0;
  const stop = sheet.onNowPlayingOpening(() => openings++);
  sheet.tapCloseNowPlayingOnUi();
  assert.equal(openings, 0);
  sheet.tapOpenNowPlayingOnUi();
  assert.equal(openings, 1);
  settle(lastSpring());
  assert.equal(openings, 1);
  stop();
});

for (const [path, close] of [
  ["native back", sheet.backOnUi],
  ["chevron", sheet.tapCloseNowPlayingOnUi],
  ["swipe", () => sheet.releaseNowPlayingOnUi(300, 200)],
  ["Back", () => sheet.closeNowPlaying(undefined, "Back")],
] as const) {
  test(`${path} starts on the UI thread without rendering the sheet or waking covered screens`, () => {
    sheet.openNowPlaying();
    settle(lastSpring());
    while (state.frames.length > 0) state.frames.shift()?.();
    let renders = 0;
    function Sheet() {
      sheet.useNowPlayingShown();
      sheet.useNowPlayingSettled();
      renders++;
      return null;
    }
    const changes: boolean[] = [];
    const stop = sheet.onNowPlayingShownChange((shown) => changes.push(shown));
    let renderer: ReactTestRenderer | undefined;
    try {
      act(() => {
        renderer = create(createElement(Sheet));
      });
      state.queue = [];
      act(close);
      assert.equal(lastSpring().to, 800);
      assert.equal(
        sheet.sheetOffset.get(),
        800,
        "the sheet's UI-thread position changed while JS was busy",
      );
      assert.equal(state.queue.length, 1, "JS follows the spring's start");
      act(() => flush());
      const [timing] = marks("nowPlayingClose");
      assert.ok(timing);
      assert.equal(marks("ui").at(-1)?.id, timing.id);
      assert.equal(renders, 1, "no close-start commit");
      assert.deepEqual(changes, []);
      act(() => {
        settle(lastSpring());
        flush();
      });
      assert.deepEqual(changes, [false]);
      assert.equal(renders, 2, "only the hidden sheet commits");
    } finally {
      state.queue = null;
      stop();
      act(() => renderer?.unmount());
    }
  });
}

test("a swipe up let go high springs open from the UI thread; one let go low falls back", () => {
  sheet.beginNowPlayingDragOnUi();
  sheet.beginNowPlayingDrag();
  sheet.endNowPlayingDragOnUi(-500, -100, menuTouchOwnership.get().revision);
  assert.equal(state.springs.length, 1);
  assert.equal(lastSpring().to, 0, "it opens");
  settle(lastSpring());
  assert.equal(sheet.isNowPlayingShown(), true);
  sheet.closeNowPlaying();
  settle(lastSpring());

  sheet.beginNowPlayingDragOnUi();
  sheet.beginNowPlayingDrag();
  sheet.endNowPlayingDragOnUi(-50, 0, menuTouchOwnership.get().revision);
  assert.equal(lastSpring().to, 800, "it falls back");
  settle(lastSpring());
  assert.equal(sheet.isNowPlayingShown(), false);
});

test("a release the UI thread hears before JS heard the drag begin still settles the sheet", () => {
  // JS is busy: the drag's begin reaches it only after the release.
  sheet.beginNowPlayingDragOnUi();
  sheet.endNowPlayingDragOnUi(-500, -1200, menuTouchOwnership.get().revision);
  assert.equal(sheet.isNowPlayingShown(), true, "the running spring wins over JS's hidden phase");
  sheet.beginNowPlayingDrag();
  assert.equal(state.springs.length, 1, "the late begin starts nothing");
  settle(lastSpring());
  assert.equal(sheet.isNowPlayingShown(), true);
});

test("a drag down on the open sheet let go far enough dismisses it from the UI thread", () => {
  sheet.openNowPlaying();
  settle(lastSpring());
  sheet.releaseNowPlayingOnUi(300, 200);
  assert.equal(lastSpring().to, 800);
  settle(lastSpring());
  assert.equal(sheet.isNowPlayingShown(), false);
  // A short one springs back.
  sheet.openNowPlaying();
  settle(lastSpring());
  sheet.releaseNowPlayingOnUi(40, 0);
  assert.equal(lastSpring().to, 0);
  settle(lastSpring());
  assert.equal(sheet.isNowPlayingShown(), true);
});

test("a late end of an earlier spring doesn't overwrite the phase the UI thread set for a newer one", () => {
  sheet.openNowPlaying();
  settle(lastSpring());
  sheet.closeNowPlaying(undefined, "Back");
  const closing = lastSpring();
  // JS is busy: the close's end waits, and a tap turns the sheet around on the UI thread.
  state.queue = [];
  settle(closing);
  sheet.tapOpenNowPlayingOnUi();
  assert.equal(state.springs.length, 3, "the UI thread springs it back open");
  // JS hears the close's end first: the sheet left its sight, as far as JS knew.
  flush(1);
  // A second tap before JS follows the first: the sheet is opening on the UI thread, nothing starts.
  sheet.tapOpenNowPlayingOnUi();
  assert.equal(state.springs.length, 3, "no second rise from below the screen");
  flush();
  state.queue = null;
  assert.equal(sheet.isNowPlayingShown(), true);
  settle(lastSpring());
  assert.equal(sheet.isNowPlayingShown(), true);
});

test("a swipe up a long-press menu owned on JS falls back, however far the UI thread moved it", () => {
  const revision = menuTouchOwnership.get().revision;
  const start = sheet.beginNowPlayingDragOnUi() ?? undefined;
  // The menu claimed the touch before JS heard the drag begin.
  menuTouchOwnership.claim();
  sheet.sheetOffset.set(300);
  sheet.beginNowPlayingDrag(revision, start);
  assert.equal(lastSpring().to, 800, "the sheet springs back below the screen");
  // The release the UI thread hears after starts nothing: the drag is over there too.
  sheet.endNowPlayingDragOnUi(-500, -1200, revision);
  assert.equal(state.springs.length, 1);
  settle(lastSpring());
  assert.equal(sheet.isNowPlayingShown(), false);
});

test("a swipe up begun as a close ends keeps the finger: JS hearing that end late doesn't hide it", () => {
  const revision = menuTouchOwnership.get().revision;
  sheet.openNowPlaying();
  settle(lastSpring());
  sheet.closeNowPlaying(undefined, "Back");
  // JS is busy as the close's spring ends and the next swipe up begins.
  state.queue = [];
  settle(lastSpring());
  const start = sheet.beginNowPlayingDragOnUi() ?? undefined;
  flush(1);
  assert.equal(sheet.isNowPlayingShown(), false, "JS hears the close's end first");
  sheet.endNowPlayingDragOnUi(-500, -1200, revision);
  assert.equal(lastSpring().to, 0, "the release opens it");
  sheet.beginNowPlayingDrag(revision, start);
  flush();
  state.queue = null;
  assert.equal(sheet.isNowPlayingShown(), true);
  settle(lastSpring());
  assert.equal(sheet.isNowPlayingShown(), true);
});

test("a window that grows under a closing sheet takes it to the new bottom, with no strip left", () => {
  sheet.openNowPlaying();
  settle(lastSpring());
  sheet.closeNowPlaying();
  const old = lastSpring();
  sheet.sheetOffset.set(400);
  sheet.resizeNowPlaying(1000);
  try {
    assert.equal(lastSpring().to, 1000, "it springs to where the window ends now");
    settle(old, false);
    assert.equal(sheet.isNowPlayingShown(), true);
    settle(lastSpring());
    assert.equal(sheet.isNowPlayingShown(), false);
    assert.equal(sheet.sheetOffset.get(), 1000);
    sheet.resizeNowPlaying(700);
    assert.equal(sheet.sheetOffset.get(), 700, "closed, it waits just below");
  } finally {
    sheet.resizeNowPlaying(800);
  }
});

test("a swipe up whose release JS hears after a menu claimed the touch falls back, not open", () => {
  const revision = menuTouchOwnership.get().revision;
  sheet.beginNowPlayingDragOnUi();
  sheet.beginNowPlayingDrag(revision);
  // The UI thread's copy of the claim lags: it starts the open spring at the release.
  state.queue = [];
  menuTouchOwnership.claim();
  sheet.endNowPlayingDragOnUi(-500, -1200, revision);
  const opening = lastSpring();
  assert.equal(opening.to, 0);
  flush();
  state.queue = null;
  assert.equal(lastSpring().to, 800, "JS refuses the release and springs the sheet back");
  settle(opening, false);
  settle(lastSpring());
  assert.equal(sheet.isNowPlayingShown(), false);
});

test("a tap on the close handle isn't the mini player's: each surface answers its own presses", () => {
  sheet.openNowPlaying();
  settle(lastSpring());
  const lift = performance.now();
  sheet.tapCloseNowPlayingOnUi();
  assert.equal(sheet.pressFollowsUiTap("miniPlayer", lift), false);
  assert.equal(sheet.pressFollowsUiTap("closeHandle", lift), true);
  settle(lastSpring());
});

test("two quick UI taps JS hears late: both presses do nothing", () => {
  const first = performance.now();
  sheet.tapOpenNowPlayingOnUi();
  const second = performance.now();
  sheet.tapOpenNowPlayingOnUi();
  assert.equal(sheet.pressFollowsUiTap("miniPlayer", first), true);
  assert.equal(sheet.pressFollowsUiTap("miniPlayer", second), true);
  settle(lastSpring());
});

test("a UI tap whose press never ran swallows neither a screen reader's activation nor a later press", () => {
  sheet.tapOpenNowPlayingOnUi();
  settle(lastSpring());
  // The activation has no touch: it runs.
  assert.equal(sheet.pressFollowsUiTap("miniPlayer", Number.NaN), false);
  // A later touch's press, with no UI tap of its own, runs too.
  assert.equal(sheet.pressFollowsUiTap("miniPlayer", performance.now() + 500), false);
});

test("warm Queue, Back and a stale swipe release reconcile once after JS resumes", () => {
  const seen: string[] = [];
  const turn = createPageTurn((page) => seen.push(page));
  state.queue = [];
  turn.move("queue", false);
  assert.equal(turn.position.get(), 1);
  assert.equal(turn.target.get(), "queue");
  const swipe = turn.begin();
  assert.equal(turn.back(true), "player");
  turn.release(swipe, "queue", -250, -1000, 400, false);
  assert.equal(turn.position.get(), 0);
  assert.equal(turn.target.get(), "player");
  assert.deepEqual(seen, []);
  flush();
  assert.deepEqual(seen, ["player"]);
  state.queue = null;
});

test("Back during a partial drag restores the player before closing, a reverse flick cancels", () => {
  const turn = createPageTurn(() => {});
  const drag = turn.begin();
  turn.position.set(0.7);
  assert.equal(turn.back(true), "player");
  turn.release(drag, "player", -280, -900, 400, true);
  assert.equal(turn.position.get(), 0);
  turn.release(turn.begin(), "player", -280, 900, 400, true);
  assert.equal(turn.target.get(), "player");
  assert.equal(turn.back(true), "close");
});

test("Related ignores an opening completion queued before a reversal and an old finger after reopen", () => {
  const rested: boolean[] = [];
  const panel = createRelatedMotion((open) => rested.push(open));
  state.queue = [];
  panel.setReady(true);
  panel.move(true, 0, true);
  settle(lastSpring());
  const finger = panel.begin();
  panel.move(false, 0, true);
  settle(lastSpring());
  panel.move(true, 0, false);
  panel.drag(finger, 0.25);
  flush();
  assert.equal(panel.position.get(), 1);
  assert.deepEqual(rested, [true]);
  state.queue = null;
});

test("Related cannot reveal a hidden player or start an abandoned slide on a later commit", () => {
  const panel = createRelatedMotion(() => {});
  panel.move(true, 0, false);
  const finger = panel.begin();
  panel.drag(finger, 0.3);
  assert.equal(panel.position.get(), 1);
  panel.move(false, 0, true);
  assert.equal(panel.position.get(), 1);
  panel.move(true, 0, false);
  panel.setReady(true);
  assert.equal(panel.position.get(), 1);
  panel.drag(panel.begin(), 0.3);
  assert.equal(panel.position.get(), 0.3);
  panel.setReady(false);
  panel.move(false, 0, true);
  assert.equal(panel.position.get(), 0.3);
  panel.setReady(true);
  assert.equal(panel.position.get(), 0);
});

for (const open of [false, true]) {
  test(`Related catches up to a held ${open ? "closing" : "opening"} drag when both surfaces commit`, () => {
    const panel = createRelatedMotion(() => {});
    panel.move(open, 0, false);
    const finger = panel.begin();
    panel.drag(finger, open ? 0.8 : 0.2);
    panel.drag(finger, 0.5);
    assert.equal(panel.position.get(), open ? 1 : 0);
    panel.setReady(true);
    assert.equal(panel.position.get(), 0.5);
    assert.equal(state.springs.length, 0);
  });
}

test("Related drops a released or cancelled drag before JS receives the end event", () => {
  const panel = createRelatedMotion(() => {});
  const first = panel.begin();
  panel.drag(first, 0.4);
  panel.endDrag(first);
  panel.setReady(true);
  assert.equal(panel.position.get(), 0);
  panel.setReady(false);
  const second = panel.begin();
  panel.drag(second, 0.7);
  panel.endDrag(first);
  panel.setReady(true);
  assert.equal(panel.position.get(), 0.7);
});

test("A delayed Related commit cannot rewind a live drag or move a new finger", () => {
  const panel = createRelatedMotion(() => {});
  const ui: (() => void)[] = [];
  state.ui = ui;
  const first = panel.begin();
  panel.drag(first, 0.3);
  panel.setReady(true);
  panel.drag(first, 0.6);
  ui.shift()!();
  assert.equal(panel.position.get(), 0.6);

  panel.setReady(false);
  panel.drag(first, 0.7);
  panel.setReady(true);
  panel.begin();
  ui.shift()!();
  assert.equal(panel.position.get(), 0.6);
});
