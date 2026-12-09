import {
  HOME_TITLE_FLOW,
  homeTitleHint,
  readHomeTitleHint,
  storedHomeTitleHint,
  type HomeTitleHintEvent,
  type HomeTitleHintState,
  type TabBarTab,
} from "@wave/core";
import { useEffect, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import {
  Easing,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { persistedSetting, sameFields } from "@/lib/persistedSetting";

/**
 * Home's title hint (#1998): the waves before Home's title flow once on the
 * first three opens on Home, until Home's menu is opened (Core's
 * `homeTitleHint`). Kept on the phone only: it never syncs.
 */
const hint = persistedSetting<HomeTitleHintState>({
  key: "home.titleHint",
  read: readHomeTitleHint,
  write: storedHomeTitleHint,
  equals: sameFields,
});

type HomeShownVia = Extract<HomeTitleHintEvent, { type: "homeShown" }>["via"];

/** The tab showing (null: a screen pushed over the tabs); undefined until the first one shows. */
let shownTab: TabBarTab | null | undefined;
/** Wave went to the background since it last showed: coming back is a new open. */
let leftForeground = false;
/** An open on Home that came before Home listened, handed to it when it does. */
let waiting: HomeShownVia | null = null;
let listener: ((via: HomeShownVia) => void) | null = null;

const homeShown = (via: HomeShownVia): void => {
  if (listener !== null) listener(via);
  else if (via !== "tab") waiting = via;
};

AppState.addEventListener("change", (state) => {
  if (state === "background") leftForeground = true;
  else if (state === "active" && leftForeground) {
    leftForeground = false;
    if (shownTab === "index") homeShown("resume");
  }
});

/**
 * The tabs layout reports each tab it shows (null: a screen pushed over the
 * tabs): Home shown first is the app's open on it; Home shown later is a
 * switch back to it, which doesn't count.
 */
export const followTabForHomeTitleHint = (tab: TabBarTab | null): void => {
  if (tab === shownTab) return;
  const first = shownTab === undefined;
  shownTab = tab;
  if (tab === "index") homeShown(first ? "launch" : "tab");
};

/**
 * Calls [onShown] each time Home shows and how (an open, cold or back from
 * the background, or a switch back to it), at once with an open that came
 * before; gives the function that stops it. One listener: Home's.
 */
export const onHomeShown = (onShown: (via: HomeShownVia) => void): (() => void) => {
  listener = onShown;
  const before = waiting;
  waiting = null;
  if (before !== null) onShown(before);
  return () => {
    if (listener === onShown) listener = null;
  };
};

/** Whether Home showing [via] plays the waves' flow (Core's `homeTitleHint`); keeps the count. */
export const askHomeTitleHint = (via: HomeShownVia, animationsRemoved: boolean): boolean => {
  const { play, state } = homeTitleHint(hint.get(), {
    type: "homeShown",
    via,
    animationsRemoved,
  });
  hint.set(state);
  return play;
};

/** Home's menu opened, by a tap or a long press on its title: the hint ends for good. */
export const homeTitleMenuOpened = (): void =>
  hint.set(homeTitleHint(hint.get(), { type: "menuOpened" }).state);

/** A frame of the flow the canvas holds still for its screenshots; null: none. */
let held: number | null = null;
const heldListeners = new Set<() => void>();
const heldStore = {
  get: (): number | null => held,
  subscribe: (onChange: () => void): (() => void) => {
    heldListeners.add(onChange);
    return () => heldListeners.delete(onChange);
  },
};

/** The canvas only: holds the waves at [phase] of a flow (0..1), or lets them go (null). */
export const holdHomeTitleFlow = (phase: number | null): void => {
  held = phase;
  for (const onChange of heldListeners) onChange();
};

/**
 * Home's waves' phase while they flow (`WaveMark`'s `phase`), run on the UI
 * thread; undefined while they stand still. Home showing asks Core once per
 * open; a flow starts `HOME_TITLE_FLOW.delayMs` after. Animations removed is
 * the system's reduced-motion setting.
 */
export const useHomeTitleFlow = (): SharedValue<number> | undefined => {
  const animationsRemoved = useReducedMotion();
  const phase = useSharedValue(0);
  const [flowing, setFlowing] = useState(false);
  const holding = useSyncExternalStore(heldStore.subscribe, heldStore.get);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = onHomeShown((via) => {
      if (!askHomeTitleHint(via, animationsRemoved)) return;
      clearTimeout(timer);
      timer = setTimeout(() => setFlowing(true), HOME_TITLE_FLOW.delayMs);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [animationsRemoved]);

  useEffect(() => {
    if (!flowing) return;
    const done = (): void => setFlowing(false);
    phase.set(0);
    phase.set(
      withTiming(
        1,
        { duration: HOME_TITLE_FLOW.durationMs, easing: Easing.bezier(...HOME_TITLE_FLOW.pace) },
        (finished) => {
          if (finished === true) scheduleOnRN(done);
        },
      ),
    );
  }, [flowing, phase]);

  useEffect(() => {
    if (holding !== null) phase.set(holding);
  }, [holding, phase]);

  return flowing || holding !== null ? phase : undefined;
};
