import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";

// Now Playing's tap, close handle and drag releases start their spring on the UI thread, then JS
// follows with the same step, told the spring is already running (#1604). Worklets run here as
// plain functions, `scheduleOnRN` at once, and every spring waits for the test to end it.

type Spring = { readonly to: number; readonly done: ((finished?: boolean) => void) | undefined };
type Mark = { readonly mark: string; readonly id: number; readonly at?: number };
const state = { springs: [] as Spring[], marks: [] as Mark[], offset: 0 };
Object.assign(globalThis, {
  requestAnimationFrame: () => 0,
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
  "react-native-worklets": stub(`
    export const scheduleOnRN = (run, ...args) => run(...args);
    export const createSynchronizable = (value) => {
      let v = value;
      return { getDirty: () => v, getBlocking: () => v, setBlocking: (n) => { v = n; } };
    };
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
  // The press under the last tap has had its turn.
  sheet.pressFollowsUiTap();
});

test("a tap on the mini player starts the rise on the UI thread, and JS starts no second one", () => {
  const before = performance.now();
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
  assert.equal(sheet.pressFollowsUiTap(), true);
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
  assert.equal(sheet.pressFollowsUiTap(), false);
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
  sheet.tapCloseNowPlayingOnUi();
  assert.equal(lastSpring().to, 800, "it springs below the screen");
  assert.equal(marks("nowPlayingClose").length, 1, "the close is timed");
  assert.equal(marks("ui").at(-1)?.id, marks("nowPlayingClose")[0]?.id);
  assert.equal(sheet.pressFollowsUiTap(), true, "the chevron's press does nothing more");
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
  // Back closes from JS as before.
  sheet.closeNowPlaying(undefined, "Back");
  settle(lastSpring());
  assert.equal(sheet.isNowPlayingShown(), false);
});

test("a swipe up let go high springs open from the UI thread; one let go low falls back", () => {
  sheet.beginNowPlayingDragOnUi();
  sheet.beginNowPlayingDrag();
  sheet.endNowPlayingDragOnUi(-500, -100);
  assert.equal(state.springs.length, 1);
  assert.equal(lastSpring().to, 0, "it opens");
  settle(lastSpring());
  assert.equal(sheet.isNowPlayingShown(), true);
  sheet.closeNowPlaying();
  settle(lastSpring());

  sheet.beginNowPlayingDragOnUi();
  sheet.beginNowPlayingDrag();
  sheet.endNowPlayingDragOnUi(-50, 0);
  assert.equal(lastSpring().to, 800, "it falls back");
  settle(lastSpring());
  assert.equal(sheet.isNowPlayingShown(), false);
});

test("a release the UI thread hears before JS heard the drag begin still settles the sheet", () => {
  // JS is busy: the drag's begin reaches it only after the release.
  sheet.beginNowPlayingDragOnUi();
  sheet.endNowPlayingDragOnUi(-500, -1200);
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
