import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { act, create } from "react-test-renderer";

import { iconStubs, loadWithStubs, nativeStubs, stubModule } from "../perf/renderHarness.ts";

// Holding Now Playing's Play/Pause opens the playing song's menu (#1627) without the actions the
// slots hold, which sit under the finger (story 38d); the screen reader's
// Restart stays on the button and starts the song over.

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const core = JSON.stringify(import.meta.resolve("@wave/core"));

interface Scope {
  /** Each button's props, by icon. */
  buttons: Record<string, Record<string, unknown>>;
  /** Cover gestures (Settings › Touch and motion), which takes play/pause's hold. */
  coverGestures: boolean;
  calls: string[];
  holdPlayingActionsWithoutSlots?: () => void;
}
const SCOPE_KEY = "__waveTransportHold";
const scope = (): Scope => {
  const global = globalThis as unknown as Record<string, Scope | undefined>;
  return (global[SCOPE_KEY] ??= { buttons: {}, calls: [], coverGestures: false });
};
scope();
const shared = `globalThis.${SCOPE_KEY}`;

const [{ Transport }] = await loadWithStubs<[typeof import("./Transport.tsx")]>(
  [import.meta.resolve("./Transport.tsx")],
  {
    ...nativeStubs(),
    ...iconStubs({
      IconPlayerPauseFilled: "pause",
      IconPlayerPlayFilled: "play",
      IconPlayerTrackNextFilled: "next",
      IconPlayerTrackPrevFilled: "previous",
    }),
    "@/localisation/localisation": stubModule(`
      import { catalogueOf } from ${core};
      const localisation = { language: "en", strings: catalogueOf("en") };
      export const useLocalisation = () => localisation;
    `),
    "@/catalog/CatalogLine": stubModule(`export const CatalogLine = () => null;`),
    "@/catalog/grid": stubModule(`export const CELL = 8;`),
    "@/components/IconButton": stubModule(`
      export const IconButton = (props) => { ${shared}.buttons[props.icon] = props; return null; };
    `),
    "@/components/TextButton": stubModule(`export const TextButton = () => null;`),
    "@/playback/actions": stubModule(`
      export const skipToNext = async () => {}, skipToPrevious = async () => {};
      export const togglePlayPause = () => { ${shared}.calls.push("toggle"); };
    `),
    "@/playback/networkSignal": stubModule(`
      const shown = { signal: "online", backOnline: false };
      export const useNetworkSignal = () => shown;
    `),
    "@/playback/playDownloadedSongs": stubModule(`
      export const playDownloadedSongs = async () => {};
      export const usePlayDownloadedSongs = () => false;
    `),
    "@/playback/Player": stubModule(`
      const state = { playWhenReady: true };
      export const playbackState = { get: () => state, subscribe: () => () => {} };
    `),
    "@/playback/holdPlayingActions": stubModule(`
      export const holdPlayingActions = () => { ${shared}.calls.push("full card"); };
      export const holdPlayingActionsWithoutSlots = () => { ${shared}.calls.push("menu"); };
      ${shared}.holdPlayingActionsWithoutSlots = holdPlayingActionsWithoutSlots;
    `),
    "@/settings/coverGestures": stubModule(`
      export const useCoverGestures = () => ${shared}.coverGestures;
    `),
    "@/motion/useDimming": stubModule(`
      export const EDITING_OPACITY = .45;
      export const useDimming = () => ({});
    `),
    "./playerMorph": stubModule(`
      export const PLAYER_PLAY = 48, PLAYER_SKIP = 32;
      export const MorphingPart = ({ children }) => children;
      export const ArrivingPart = MorphingPart;
    `),
    "./HoldSkip": stubModule(`
      export const HoldSkipLabel = () => null;
      export const restartSong = () => { ${shared}.calls.push("restart"); };
      export const useHoldSkip = () => ({ label: null, press: {}, once: () => {} });
    `),
    "@/playback/PlayPauseGlyph": stubModule(`export const PlayPauseGlyph = () => null;`),
  },
);

test("holding Play/Pause opens the playing song's menu and doesn't restart it (#1627)", async () => {
  let renderer: ReturnType<typeof create> | undefined;
  await act(() => {
    renderer = create(createElement(Transport, { left: null, right: null, editing: false }));
  });
  try {
    const play = scope().buttons.pause!;
    assert.equal(
      play.onLongPress,
      scope().holdPlayingActionsWithoutSlots,
      "with the long-press haptic, the card without the slots' actions",
    );
    scope().calls.length = 0;
    (play.onLongPress as () => void)();
    assert.deepEqual(scope().calls, ["menu"], "no restart and no play/pause change");

    // The screen reader still has Restart on the button, which starts the song over.
    const actions = play.accessibilityActions as { name: string; label: string }[];
    assert.deepEqual(actions, [{ name: "restart", label: "Restart" }]);
    scope().calls.length = 0;
    (play.onAccessibilityAction as (event: unknown) => void)({
      nativeEvent: { actionName: "restart" },
    });
    assert.deepEqual(scope().calls, ["restart"]);
  } finally {
    await act(() => renderer?.unmount());
  }
});

test("with Cover gestures on, Play/Pause has no hold: the cover opens the menu (#2347)", async () => {
  scope().coverGestures = true;
  let renderer: ReturnType<typeof create> | undefined;
  await act(() => {
    renderer = create(createElement(Transport, { left: null, right: null, editing: false }));
  });
  try {
    const play = scope().buttons.pause!;
    assert.equal(play.onLongPress, undefined, "a hold is a tap: it plays or pauses on lift");
    const actions = play.accessibilityActions as { name: string; label: string }[];
    assert.deepEqual(actions, [{ name: "restart", label: "Restart" }]);
  } finally {
    scope().coverGestures = false;
    await act(() => renderer?.unmount());
  }
});

test("the transport is centred on a phone too narrow for it, its buttons nearer (#2750)", async () => {
  const phone = globalThis as unknown as { waveWindowWidth?: number };
  const gapAt = async (width: number) => {
    phone.waveWindowWidth = width;
    let renderer: ReturnType<typeof create> | undefined;
    await act(() => {
      renderer = create(createElement(Transport, { left: null, right: null, editing: false }));
    });
    const styles = renderer!.root
      .findAll((node) => {
        const style = (node.props as { style?: unknown }).style;
        return (Array.isArray(style) ? style.flat(Infinity) : [style]).some(
          (part) => typeof part === "object" && part !== null && "gap" in part,
        );
      })
      .map((node) => {
        const props = node.props as { className?: string; style?: unknown };
        const style = Array.isArray(props.style) ? props.style.flat(Infinity) : [props.style];
        const gap = style.find(
          (part) => typeof part === "object" && part !== null && "gap" in part,
        ) as { gap: number } | undefined;
        return { className: props.className, gap: gap?.gap };
      });
    await act(() => renderer?.unmount());
    const row = styles[0]!;
    assert.match(row.className ?? "", /justify-center/);
    return row.gap!;
  };
  try {
    for (const width of [360, 384, 412]) assert.equal(await gapAt(width), 24, `${width} dp`);
    // Two slots of 48 dp, two buttons of 56 dp and Play's 72 dp, in the window.
    const gap = await gapAt(309);
    assert.ok(gap > 0 && 2 * 48 + 2 * 56 + 72 + 2 * gap <= 309, `${gap}`);
  } finally {
    delete phone.waveWindowWidth;
  }
});
