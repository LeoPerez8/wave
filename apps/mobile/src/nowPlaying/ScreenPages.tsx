import { makeExternalStore } from "@wave/client/externalStore";
import { useLocalisation } from "@/localisation/localisation";
import {
  coldQueueSwipeLine,
  NOW_PLAYING_OPENS_ON,
  relatedTimingKind,
  settleRelatedRise,
  settleScreenSwipe,
  settleSheet,
  stepNowPlayingScreens,
  type NowPlayingPage,
  type NowPlayingScreen,
  type NowPlayingScreensEvent,
  SPRINGS,
  fullRadius,
} from "@wave/core";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useSyncExternalStore,
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
} from "react";
import { View, useWindowDimensions, type StyleProp, type ViewStyle } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { CELL, grid } from "@/catalog/grid";
import { BackExclusion } from "@/native/BackExclusion";
import { NativeVisibilitySurface } from "@/native/NativeVisibilitySurface";
import { heldTouchFree } from "@/motion/heldTouchFree";
import { UI_TAP_FACE, useUiTap } from "./uiTap";
import { createPageTurn, createRelatedMotion } from "./pageTurn";
import { screenTurned } from "./panelsTurned";
import { useIsSelecting } from "@/selection/selection";
import { beginTiming, timingFingerLifted, timingUiStarted } from "@/lib/timing";
import { appLog } from "@/log/appLog";
import { handleSwipeSlop } from "@/motion/handleHold";
import { MotionPresence } from "@/motion/MotionPresence";
import { Press } from "@/motion/Press";
import { useThemeColor } from "@/theme/useThemeColor";

import {
  isNowPlayingShown,
  takeNowPlayingLayoutEditRequest,
  onNowPlayingShownChange,
} from "./sheet";

/**
 * Now Playing's screens: the player and the Queue side by side, one swipe
 * apart, and Related, a panel that rises over them (`RelatedPanel`). Core
 * decides which screen shows after each event and whether the player's slots
 * are being edited (`stepNowPlayingScreens`), and
 * where a released swipe settles (`settleScreenSwipe`); this moves the pages
 * and the panel there.
 */

/** Sideways travel before a swipe takes over from a tap, in dp. */
const SWIPE_SLOP = CELL * 1.5;

/** The page's right end that Up Next's drag handles take: the side margin and the handle's cell. */
const HANDLES = grid.margin + grid.upNextCell;

export type ScreenPages = {
  /** The screen that shows, or the one a turn is heading to. */
  readonly screen: NowPlayingScreen;
  /** Edit mode: the player's slots are being edited, and no screen turns or rises. */
  readonly editing: boolean;
  /** The page in the pages' place: the one Related covers while it shows. */
  readonly page: NowPlayingPage;
  /** A swipe or its settle is under way: both pages are in sight. */
  readonly turning: boolean;
  /** Where the pages are: 0 on the player, 1 on the Queue. */
  readonly position: SharedValue<number>;
  readonly turn: ReturnType<typeof createPageTurn>;
  readonly prepared: boolean;
  /** Where Related's panel is: 0 below the screen, 1 risen over the pages. */
  readonly panel: ReturnType<typeof createRelatedMotion>;
  /** The panel is rising, leaving or under a finger: the page under it is in sight. */
  readonly relatedMoving: boolean;
  /**
   * The screen is Related, as of the last event: a finger on the panel moves
   * it only while this holds, so a screen that leaves mid-drag takes the panel.
   */
  readonly relatedHere: SharedValue<boolean>;
  /** Takes the screens through [event]; true when Now Playing itself should close. */
  readonly send: (event: NowPlayingScreensEvent) => boolean;
  /**
   * A cold swipe from the page of [from] ended (dp, dp/s; negative is left). It began at [beganAt]
   * and the finger lifted at [liftedAt], on the UI thread's `performance.now()`.
   */
  readonly swipeEnded: (
    id: number,
    from: NowPlayingPage,
    translationX: number,
    velocityX: number,
    beganAt: number,
    liftedAt: number,
  ) => void;
  /** A drag down on Related's header started, and ended (dp down, dp/s). */
  readonly relatedDragBegan: (id: number) => void;
  readonly relatedDragEnded: (id: number, translationY: number, velocityY: number) => void;
  /** A drag up on the player, which raises Related, started, and ended (dp, dp/s; negative is up). */
  readonly relatedRiseBegan: (id: number) => void;
  readonly relatedRiseEnded: (id: number, translationY: number, velocityY: number) => void;
};

/**
 * Now Playing's screens, the pages' position and the Related panel's. With
 * reduce motion (Remove animations) on, a page or the panel shows or leaves at
 * once, with no slide.
 */
export const useScreenPages = (prepared: boolean): ScreenPages => {
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  const [latest] = useState(() => makeExternalStore(NOW_PLAYING_OPENS_ON));
  const screens = useSyncExternalStore(latest.subscribe, latest.get);
  const [turning, setTurning] = useState(false);
  const [page, setPage] = useState<NowPlayingPage>("player");
  const [relatedMoving, setRelatedMoving] = useState(false);

  const relatedHere = useSharedValue(false);
  // What the handlers step from: the screens as of the last event, ahead of the render.
  const followTurn = useCallback(
    (to: NowPlayingPage, at: number) => {
      if (!isNowPlayingShown() || latest.get().editing || latest.get().screen === "related") return;
      if (to === "queue" && latest.get().screen !== "queue") {
        const timed = beginTiming("queue", "Queue");
        timingUiStarted(timed, at);
        timingFingerLifted(timed, at);
      }
      const next = stepNowPlayingScreens(latest.get(), { type: "swipe", to }).screens;
      screenTurned(latest.get().screen, next.screen);
      latest.set(next);
      setPage(to);
      setTurning(false);
    },
    [latest],
  );
  const [turn] = useState(() => createPageTurn(followTurn));
  const { position } = turn;

  // A cold Queue only exists after its first commit. Keep the player in place
  // until then, including when reduced motion skips the spring entirely.
  const pendingQueue = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    if (page !== "queue") return;
    const pending = pendingQueue.current;
    pendingQueue.current = null;
    pending?.();
  }, [page]);

  const finishTurn = useCallback(
    (id: number) => {
      if (turn.revision.getDirty() === id) setTurning(false);
    },
    [turn],
  );
  const turnTo = useCallback(
    (screen: NowPlayingPage, velocity: number, slide: boolean) => {
      const id = turn.begin();
      pendingQueue.current = null;
      setPage(screen);
      const present = () => {
        if (turn.revision.getDirty() !== id) return;
        turn.target.set(screen);
        const to = screen === "queue" ? 1 : 0;
        if (!slide) {
          position.set(to);
          setTurning(false);
          return;
        }
        setTurning(true);
        position.set(
          withSpring(to, { ...SPRINGS.settle, velocity }, (finished) => {
            if (finished === true) scheduleOnRN(finishTurn, id);
          }),
        );
      };
      if (screen === "queue" && page !== "queue" && !prepared) pendingQueue.current = present;
      else present();
    },
    [position, turn, page, prepared, finishTurn],
  );

  // The panel came to rest. Risen, it covers the pages, so they turn to the
  // player out of sight: Related always returns there.
  const [panel] = useState(() =>
    createRelatedMotion((risen) => {
      setRelatedMoving(false);
      if (risen && latest.get().screen === "related") {
        turn.begin();
        turn.target.set("player");
        position.set(0);
        setPage("player");
        setTurning(false);
      }
    }),
  );
  const movePanel = useCallback(
    (risen: boolean, velocity: number, slide: boolean) => {
      setRelatedMoving(slide);
      panel.move(risen, velocity, slide);
    },
    [panel],
  );
  useLayoutEffect(() => {
    panel.setReady(relatedMoving);
  }, [panel, relatedMoving]);
  useLayoutEffect(
    () => () => {
      panel.begin();
      turn.begin();
    },
    [panel, turn],
  );

  const send = useCallback(
    (event: NowPlayingScreensEvent, velocity = 0): boolean => {
      const before = latest.get();
      const step = stepNowPlayingScreens(before, event);
      // Back on the player closes the sheet without changing either page.
      if (step.close) return true;
      // Asked for with Now Playing closed, Related rises with the sheet: Now Playing open's tap.
      const timed = isNowPlayingShown() ? relatedTimingKind(before, event) : null;
      if (timed !== null) beginTiming(timed, timed === "relatedOpen" ? "Related" : "player");
      screenTurned(before.screen, step.screens.screen);
      latest.set(step.screens);
      const { screen } = step.screens;
      // Ahead of the panel's own move, so a finger still on it stops moving it.
      relatedHere.set(screen === "related");
      if (screen === "related") {
        // Asked for with Now Playing closed, the sheet rises already on it. A released
        // rise carries its speed, so a flick up keeps moving into the open panel.
        if (before.screen !== "related") {
          turn.begin();
          pendingQueue.current = null;
          movePanel(true, velocity, !still && isNowPlayingShown());
        }
      } else if (before.screen === "related") {
        // The pages are covered until the panel moves, so they turn at once.
        turnTo(screen, 0, false);
        movePanel(false, velocity, !still && event.type !== "closed");
      } else if (
        event.type === "closed" ||
        event.type === "edit" ||
        event.type === "ytMusicOff" ||
        event.type === "swipe" ||
        event.type === "headerTap" ||
        screen !== before.screen ||
        event.type === "show"
      ) {
        // A rise can still be under a finger before Related owns the screen.
        movePanel(false, 0, false);
        turnTo(screen, velocity, !still && event.type !== "closed" && screen !== before.screen);
      }
      return false;
    },
    [turnTo, movePanel, still, relatedHere, latest, turn],
  );

  useEffect(
    () =>
      onNowPlayingShownChange((shown) => {
        if (shown && takeNowPlayingLayoutEditRequest()) send({ type: "edit" });
      }),
    [send],
  );

  const swipeEnded = useCallback(
    (
      id: number,
      from: NowPlayingPage,
      translationX: number,
      velocityX: number,
      beganAt: number,
      liftedAt: number,
    ) => {
      const heardMs = performance.now() - liftedAt;
      const log = (outcome: "opened" | "stayed" | "superseded") => {
        if (from !== "player") return;
        const swipedMs = liftedAt - beganAt;
        appLog("info", "WaveTiming", coldQueueSwipeLine({ swipedMs, heardMs, outcome }));
      };
      if (turn.revision.getDirty() !== id || !isNowPlayingShown()) {
        log("superseded");
        return;
      }
      // A cold swipe has not moved either page. Cancelling it needs no
      // spring, mount or screen change.
      const to = width > 0 ? settleScreenSwipe({ from, translationX, velocityX, width }) : from;
      if (to === from) {
        setTurning(false);
        log("stayed");
        return;
      }
      // Most ways into the Queue are a swipe: its open is timed like the button's.
      if (to === "queue" && latest.get().screen !== "queue")
        timingFingerLifted(beginTiming("queue", "Queue"), liftedAt);
      // The pages move against the finger: a drag left raises the position.
      send({ type: "swipe", to }, width > 0 ? -velocityX / width : 0);
      log("opened");
    },
    [send, width, latest, turn],
  );

  const relatedDragBegan = useCallback(
    (id: number) => {
      if (!panel.current(id)) return;
      if (latest.get().screen === "related") setRelatedMoving(true);
    },
    [latest, panel],
  );

  const relatedDragEnded = useCallback(
    (id: number, translationY: number, velocityY: number) => {
      if (!panel.current(id)) return;
      // The screen left Related under the finger (Back, the queue ending, YT Music
      // off): the panel goes the rest of the way and rests, wherever the drag left it.
      if (latest.get().screen !== "related") {
        movePanel(false, 0, !still && isNowPlayingShown());
        return;
      }
      // The panel leaves by the travel and speed that dismiss the sheet.
      const drag = { from: "open", offset: translationY, velocity: velocityY, height } as const;
      // The panel's position falls as the finger goes down.
      if (settleSheet(drag) === "closed")
        send({ type: "dragDown" }, height > 0 ? -velocityY / height : 0);
      else movePanel(true, 0, !still);
    },
    [send, movePanel, height, still, latest, panel],
  );

  // Related's panel is drawn and under the finger from the drag's start.
  const relatedRiseBegan = useCallback(
    (id: number) => {
      if (panel.current(id)) setRelatedMoving(true);
    },
    [panel],
  );

  const relatedRiseEnded = useCallback(
    (id: number, translationY: number, velocityY: number) => {
      if (!panel.current(id)) return;
      // The panel rises by the travel and speed that open the sheet (Core's
      // `settleRelatedRise`), unless the player left under the finger (Now Playing closed).
      const rise =
        latest.get().screen === "player" && isNowPlayingShown()
          ? settleRelatedRise({ translationY, velocityY, height })
          : "closed";
      // The panel's position rises as the finger goes up, either way it settles.
      const velocity = height > 0 ? -velocityY / height : 0;
      if (rise === "open") send({ type: "show", screen: "related" }, velocity);
      else movePanel(false, velocity, !still && isNowPlayingShown());
    },
    [send, movePanel, height, still, latest, panel],
  );

  return useMemo(
    () => ({
      screen: screens.screen,
      editing: screens.editing,
      page,
      turning,
      position,
      turn,
      prepared,
      panel,
      relatedMoving,
      relatedHere,
      send,
      swipeEnded,
      relatedDragBegan,
      relatedDragEnded,
      relatedRiseBegan,
      relatedRiseEnded,
    }),
    [
      screens.screen,
      screens.editing,
      page,
      turning,
      position,
      turn,
      prepared,
      panel,
      relatedMoving,
      relatedHere,
      send,
      swipeEnded,
      relatedDragBegan,
      relatedDragEnded,
      relatedRiseBegan,
      relatedRiseEnded,
    ],
  );
};

const PAGE = { marginHorizontal: -grid.margin, paddingHorizontal: grid.margin } as const;
const PLAYER_PAGE = { ...PAGE, flex: 1 } as const;
const QUEUE_PAGE = {
  ...PAGE,
  position: "absolute",
  left: 0,
  right: 0,
  top: 0,
  bottom: 0,
} as const;

/**
 * One of Now Playing's pages, as wide as the screen. A sideways drag on it
 * toward the other page turns to it, following the finger: left on the
 * player, right on the Queue. The scrubber claims its touch first and keeps
 * it; the Queue's swipe can't begin on Up Next's handles; and a drag up or down
 * belongs to the page's lists and the sheet, or on the player a drag up to
 * Related ([rise], which its `RelatedRiseArea`s take). Away from the screen, or
 * under Related, it takes no touches and screen readers skip it.
 */
export function ScreenPage({
  screen,
  pages,
  swipes = true,
  rise,
  children,
}: {
  screen: NowPlayingPage;
  pages: ScreenPages;
  /** Whether a drag here turns the page (not with nothing playing). */
  swipes?: boolean;
  /** The player's drag up, which its `RelatedRiseArea`s take. */
  rise?: RelatedRise;
  children: ReactNode;
}) {
  const { width } = useWindowDimensions();
  const still = useReducedMotion();
  // A long-pressed finger slides onto its menu's entries; it doesn't turn the page.
  const { position, swipeEnded, prepared, turn } = pages;
  const { begin, revision, release, target } = turn;
  const gesture = useSharedValue(0);
  const warm = useSharedValue(false);
  const selecting = useIsSelecting("nowPlaying");
  const start = useSharedValue(0);
  const began = useSharedValue(0);
  const player = screen === "player";
  const pan = usePanGesture({
    enabled: swipes && !selecting ? heldTouchFree : false,
    // A handle's pan fails on an early move, so a swipe from one would turn the page.
    hitSlop: handleSwipeSlop(player ? 0 : HANDLES),
    // Only a drag toward the other page claims the touch.
    activeOffsetX: player ? [-SWIPE_SLOP, 1_000_000] : [-1_000_000, SWIPE_SLOP],
    failOffsetY: [-SWIPE_SLOP * 2, SWIPE_SLOP * 2],
    onActivate: () => {
      "worklet";
      start.set(position.get());
      gesture.set(begin());
      warm.set(prepared);
      if (!prepared) began.set(performance.now());
    },
    onUpdate: (event) => {
      "worklet";
      if (!warm.get() || gesture.get() !== revision.getDirty() || still || width <= 0) return;
      position.set(Math.min(1, Math.max(0, start.get() - event.translationX / width)));
    },
    onDeactivate: (event) => {
      "worklet";
      // A touch taken away settles back where it started.
      const released = !event.canceled;
      if (warm.get()) {
        release(
          gesture.get(),
          screen,
          released ? event.translationX : 0,
          released ? event.velocityX : 0,
          width,
          still,
        );
        return;
      }
      scheduleOnRN(
        swipeEnded,
        gesture.get(),
        screen,
        released ? event.translationX : 0,
        released ? event.velocityX : 0,
        began.get(),
        performance.now(),
      );
    },
  });
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: ((player ? 0 : 1) - position.get()) * width }],
  }));
  return (
    <GestureDetector gesture={pan}>
      <NativeVisibilitySurface
        style={[player ? PLAYER_PAGE : QUEUE_PAGE, style]}
        target={target}
        page={screen}
        value={position}
        boundary={player ? 1 : 0}
        relation={player ? "below" : "above"}
      >
        {rise === undefined ? (
          children
        ) : (
          <RelatedRiseContext.Provider value={rise}>{children}</RelatedRiseContext.Provider>
        )}
      </NativeVisibilitySurface>
    </GestureDetector>
  );
}

/** What the player's drag up needs: whether it is on, and the panel it raises. */
export type RelatedRise = Pick<ScreenPages, "panel" | "relatedRiseBegan" | "relatedRiseEnded"> & {
  /** On the player, out of edit mode, with YouTube Music on (Core's `nowPlayingRelatedSwipeEnabled`). */
  readonly enabled: boolean;
};

/** The player's drag up, for its parts (`RelatedRiseArea`); the player's `ScreenPage` gives it. */
const RelatedRiseContext = createContext<RelatedRise | null>(null);

/**
 * Part of the player that raises Related on a drag up: the cover, the title,
 * the controls, Lyrics' header, the Queue's mark. Related's panel follows the
 * finger, and on release Core decides whether it opens (`relatedRiseEnded`).
 * The Lyrics body is left out, so a drag up there scrolls the lyrics. A
 * control that claims its touch first (the scrubber) keeps it; a button's tap
 * still presses it. Each direction has one owner: up raises Related, down
 * drags the sheet (`DismissArea`) and sideways turns the page (`ScreenPage`).
 * Outside the player's page it is a plain view.
 */
export function RelatedRiseArea({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const rise = useContext(RelatedRiseContext);
  if (rise === null) return <View style={style}>{children}</View>;
  return (
    <RelatedRisePan rise={rise} style={style}>
      {children}
    </RelatedRisePan>
  );
}

function RelatedRisePan({
  rise,
  children,
  style,
}: {
  rise: RelatedRise;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { height } = useWindowDimensions();
  const still = useReducedMotion();
  // A long-pressed finger slides onto its menu's entries; it doesn't raise Related.
  const {
    enabled,
    panel: { begin, drag, endDrag },
    relatedRiseBegan,
    relatedRiseEnded,
  } = rise;
  const finger = useSharedValue(0);
  const pan = usePanGesture({
    enabled: enabled ? heldTouchFree : false,
    // Only a drag up claims the touch; down or sideways belongs to the sheet and the pages.
    activeOffsetY: [-SWIPE_SLOP, 1_000_000],
    failOffsetY: [-1_000_000, SWIPE_SLOP],
    failOffsetX: [-SWIPE_SLOP * 2, SWIPE_SLOP * 2],
    onActivate: () => {
      "worklet";
      finger.set(begin());
      scheduleOnRN(relatedRiseBegan, finger.get());
    },
    onUpdate: (event) => {
      "worklet";
      if (still || height <= 0) return;
      drag(finger.get(), -event.translationY / height);
    },
    onDeactivate: (event) => {
      "worklet";
      // A touch taken away settles back where it started.
      const released = !event.canceled;
      endDrag(finger.get());
      scheduleOnRN(
        relatedRiseEnded,
        finger.get(),
        released ? event.translationY : 0,
        released ? event.velocityY : 0,
      );
    },
  });
  return (
    <GestureDetector gesture={pan}>
      <View style={style}>{children}</View>
    </GestureDetector>
  );
}

/** The mark's bar, and the touch target around it. */
const MARK = { width: CELL / 2, height: CELL * 7 } as const;
const MARK_TARGET = { width: grid.margin + CELL, height: CELL * 9 } as const;
/** On the player's right edge, a little above the middle. */
const MARK_PLACE = { position: "absolute", right: 0, top: "44%" } as const;

/**
 * A small bar on the player's right edge: the Queue is one swipe away. Screen
 * readers hear it as a button named Queue, which opens it. A drag up from it
 * raises Related, as from the rest of the player.
 */
export function QueueEdgeMark({
  onPress,
  tapQueue,
  shown = true,
  front,
}: {
  /** False while the slots are edited. */
  shown?: boolean;
  /** The player is the screen that shows: a drag from the mark is its own, not Android's Back. */
  front: boolean;
  onPress: (event: import("react-native").GestureResponderEvent) => void;
  tapQueue: (() => void) | undefined;
}) {
  const tap = useUiTap({
    enabled: tapQueue ? heldTouchFree : false,
    longPressMs: Number.POSITIVE_INFINITY,
    slop: SWIPE_SLOP,
    onTap:
      tapQueue ??
      (() => {
        "worklet";
      }),
  });
  const { strings } = useLocalisation();
  const tertiary = useThemeColor("tertiary");
  return (
    <MotionPresence shown={shown} fades style={MARK_PLACE}>
      <RelatedRiseArea style={MARK_TARGET}>
        {front && <BackExclusion />}
        <GestureDetector gesture={tap}>
          <Press
            {...UI_TAP_FACE}
            accessibilityRole="button"
            accessibilityLabel={strings.playbackText.queue}
            onPress={onPress}
            haptic="selection"
            depth={0}
            className="items-end justify-center"
            style={MARK_TARGET}
          >
            <View
              style={[
                MARK,
                {
                  backgroundColor: tertiary,
                  borderTopLeftRadius: fullRadius(MARK.width, MARK.height),
                  borderBottomLeftRadius: fullRadius(MARK.width, MARK.height),
                },
              ]}
            />
          </Press>
        </GestureDetector>
      </RelatedRiseArea>
    </MotionPresence>
  );
}
