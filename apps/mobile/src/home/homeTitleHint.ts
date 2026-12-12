import {
  HOME_SIGHT_START,
  HOME_TITLE_FLOW,
  homeInSight,
  homeSight,
  homeTitleHint,
  readHomeTitleHint,
  storedHomeTitleHint,
  type HomeShownVia,
  type HomeSightEvent,
  type HomeSightState,
  type HomeTitleHintState,
  type TabBarTab,
} from "@wave/core";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { Easing, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import type { WaveFlow } from "@/components/WaveMark";
import { persistedSetting, sameFields } from "@/lib/persistedSetting";

/**
 * Home's title hint (#1998): the waves before Home's title flow once on the
 * first three opens on Home, until a press on the title opens a card (Core's
 * `homeTitleHint`). Kept on the phone only: it never syncs.
 */
const hint = persistedSetting<HomeTitleHintState>({
  key: "home.titleHint",
  read: readHomeTitleHint,
  write: storedHomeTitleHint,
  equals: sameFields,
});

/** What Core follows to tell an open on Home from a switch back to it. */
let sight: HomeSightState = HOME_SIGHT_START;

/** Home's ears: each time Home shows and how, and each time it leaves sight. */
interface HomeSightListener {
  readonly shown: (via: HomeShownVia) => void;
  readonly left: () => void;
}

/** An open on Home that came before Home listened, handed to it when it does. */
let waiting: HomeShownVia | null = null;
let listener: HomeSightListener | null = null;

const follow = (event: HomeSightEvent): void => {
  const before = homeInSight(sight);
  const { state, shown } = homeSight(sight, event);
  sight = state;
  if (before && !homeInSight(sight)) {
    waiting = null;
    listener?.left();
  }
  if (shown === null) return;
  if (listener !== null) listener.shown(shown);
  else if (shown !== "tab") waiting = shown;
};

AppState.addEventListener("change", (state) => {
  if (state === "background") follow({ type: "background", at: Date.now() });
  else if (state === "active") follow({ type: "active", at: Date.now() });
});

/**
 * The tabs layout reports each tab it shows (null: a screen pushed over the
 * tabs); Core's `homeSight` tells an open on Home from a switch back to it.
 */
export const followTabForHomeTitleHint = (tab: TabBarTab | null): void =>
  follow({ type: "tab", tab });

/**
 * Tells [listener] each time Home shows and how (at once with an open that
 * came before), and each time it leaves sight (another tab, a pushed screen,
 * the background); gives the function that stops it. One listener: Home's.
 */
const onHomeSight = (heard: HomeSightListener): (() => void) => {
  listener = heard;
  const before = waiting;
  waiting = null;
  if (before !== null) heard.shown(before);
  return () => {
    if (listener === heard) listener = null;
  };
};

/** Whether Home showing [via] would play the waves' flow now (Core's `homeTitleHint`). */
const wouldPlay = (via: HomeShownVia, animationsRemoved: boolean): boolean =>
  homeTitleHint(hint.get(), { type: "homeShown", via, animationsRemoved }).play;

/** Whether Home showing [via] plays the waves' flow (Core's `homeTitleHint`); keeps the count. */
const askHomeTitleHint = (via: HomeShownVia, animationsRemoved: boolean): boolean => {
  const { play, state } = homeTitleHint(hint.get(), {
    type: "homeShown",
    via,
    animationsRemoved,
  });
  hint.set(state);
  return play;
};

/** A tap or a long press on Home's title opened its card: the hint ends for good. */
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

/** Where Home's waves are: still, waiting out the delay before a flow, or flowing. */
type FlowStage = "still" | "soon" | "flowing";

/**
 * Home's waves' flow (`WaveMark`'s `flow`), run on the UI thread; undefined
 * while they stand still. An open on Home that Core would play waits
 * `HOME_TITLE_FLOW.delayMs` (the waves' frames are drawn meanwhile), then
 * asks Core, which counts the play, only if Home is still in sight, no flow
 * runs and the canvas holds no frame; leaving Home's sight calls it off.
 * Animations removed is the system's reduced-motion setting.
 */
export const useHomeTitleFlow = (): WaveFlow | undefined => {
  const animationsRemoved = useReducedMotion();
  const phase = useSharedValue(0);
  const [stage, setStage] = useState<FlowStage>("still");
  const flowing = useRef(false);
  const holding = useSyncExternalStore(heldStore.subscribe, heldStore.get);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const callOff = (): void => {
      if (timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      setStage((now) => (now === "soon" ? "still" : now));
    };
    const stop = onHomeSight({
      shown: (via) => {
        if (timer !== undefined || flowing.current || !wouldPlay(via, animationsRemoved)) return;
        setStage("soon");
        timer = setTimeout(() => {
          timer = undefined;
          const start =
            held === null &&
            homeInSight(sight) &&
            !flowing.current &&
            askHomeTitleHint(via, animationsRemoved);
          flowing.current = start;
          setStage(start ? "flowing" : "still");
        }, HOME_TITLE_FLOW.delayMs);
      },
      left: callOff,
    });
    return () => {
      stop();
      callOff();
    };
  }, [animationsRemoved]);

  useEffect(() => {
    if (stage !== "flowing") return;
    // Every end, finished or cut short (a held frame, any later write), brings the still logo back.
    const done = (): void => {
      flowing.current = false;
      setStage("still");
    };
    phase.set(0);
    phase.set(
      withTiming(
        1,
        { duration: HOME_TITLE_FLOW.durationMs, easing: Easing.bezier(...HOME_TITLE_FLOW.pace) },
        () => scheduleOnRN(done),
      ),
    );
  }, [stage, phase]);

  useEffect(() => {
    if (holding !== null) phase.set(holding);
  }, [holding, phase]);

  const running = stage === "flowing" || holding !== null;
  const soon = stage === "soon";
  return useMemo(() => (running || soon ? { phase, running } : undefined), [running, soon, phase]);
};
