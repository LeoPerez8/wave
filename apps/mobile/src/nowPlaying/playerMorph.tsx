import {
  drawnTextSize,
  ICON,
  MOTION_MS,
  largeCoverRadius,
  RADIUS,
  type OverlayRect,
} from "@wave/core";
import { makeExternalStore } from "@wave/client/externalStore";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type ComponentProps,
  type ElementRef,
  type ReactNode,
  type RefObject,
  useState,
} from "react";
import {
  Dimensions,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type ViewStyle,
} from "react-native";
import Animated, {
  makeMutable,
  useAnimatedStyle,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { BODY_SIZE, TITLE3_SIZE } from "@/components/textVariants";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { drawnTextSizes } from "@/native/drawnTextSizes";
import { ART_RADIUS, MINI_BUTTON, MINI_PLAY } from "@/playback/miniPlayerShape";

import { useThemeColor } from "@/theme/useThemeColor";

import {
  AT_REST,
  containerMoves,
  coverCorner,
  creditsDrop,
  DIMMED,
  FADES,
  footDrop,
  HAIRLINE,
  headerTurnMove,
  lineCut,
  morphContainer,
  morphProgress,
  moveTo,
  placePart,
  scrubberFade,
  stretch,
  TURN_FADES,
  turnedAt,
  turnMove,
  type ContainerMoves,
  type Move,
  type MorphPart,
  type Rect,
  type SharedPart,
  type Spot,
  type Spots,
} from "./playerMorphGeometry";
import { SCRUBBER_AIR } from "./scrubberAir";
import { isNowPlayingShown, nowPlayingTravel, sheetHeight, sheetOffset } from "./sheet";

/**
 * The mini player becoming Now Playing (#3267), driven by the sheet's own offset on the UI
 * thread (`playerMorphGeometry.ts` has the path). There is one path for every open and close.
 * With no mini player in sight, as in Settings, the same container grows out of the bottom edge.
 *
 * Reanimated keeps the last value of a property a style stops returning (#3265), so every style
 * here returns all of its properties in every frame.
 */

/** Where the mini player in sight is, its top apart: that moves when the screen under it changes. */
const pill = makeMutable<Rect>({ x: 0, y: 0, width: 0, height: 0 });
/** As JS last set it: a shared value reads as it was until the UI thread hears of it (#3282). */
let pillSet: Rect | undefined;
const pillTop = makeMutable(0);

/** The mini player's parts inside its pill, the same on every screen that has one. */
export type MiniParts = {
  readonly art: Rect;
  readonly credits: Rect;
  readonly transport: Rect;
};
const miniParts = makeExternalStore<Partial<MiniParts>>({});

const miniSpots = makeMutable<Spots>({});
const playerSpots = makeMutable<Spots>({});
/** The same, as JS gathers it: each part joins the ones before it. */
let playerSpotsSet: Spots = {};
/** The corner the player's cover rests at. */
const coverRadius = makeMutable<number>(ART_RADIUS);

/** The player's cover has left for the album's page (`albumDeparture.tsx`), its lines with it. */
const coverOff = makeMutable(false);
export const carryCoverOff = (off: boolean): void => coverOff.set(off);

/** Whether the open screen draws the shared lines and cover, and the controls. */
const playerDraws = makeMutable({ credits: true, controls: true });

/**
 * How far the pages are turned, 0 on the player and 1 on the Queue. The cover goes from the
 * player's place to the Queue's header with it (#3309), under the finger too, where a flight's
 * clock and its copy's first frame would trail it. The words stay on their pages and fade.
 */
export const PagesTurned = createContext<SharedValue<number>>(makeMutable(0));
type TurningPart = "cover" | "title" | "artist";
const queueCover = makeMutable<Spot | undefined>(undefined);
let queueCoverSet: Spot | undefined;
/**
 * Whether the player draws the cover it gives the Queue's header. Not behind Lyrics, nor under a
 * party's code: each page then keeps its own parts, words too, and slides with them.
 */
const turning = makeMutable(false);
// CoverSwap keeps the outgoing artwork alive until its successor has settled. Only the latest
// artwork can give up the turn when it leaves.
let turningOwner: object | null = null;

/** Tells the pages' turn whether the player draws its [cover]. */
export function useTurnsToQueue(cover: boolean): void {
  useLayoutEffect(() => {
    const artwork = {};
    turningOwner = artwork;
    turning.set(cover);
    return () => {
      if (turningOwner !== artwork) return;
      turningOwner = null;
      turning.set(false);
    };
  }, [cover]);
}

/** The space between the album line and what the scrubber draws, in the open player. */
const scrubberRoom = makeMutable(0);

/**
 * Whether the player draws the song the mini player's copies draw. Closed, it catches up only
 * once playback is quiet (`closedFollow.ts`), so right after Next it still has the last song's
 * cover and lines: the copies stand in for them until it has the new ones (#3283).
 */
const sameSong = makeMutable(true);
const drawnSongs: { copies?: string | undefined; player?: string | undefined } = {};
let sameSongSet = true;
const songDrawn = (by: "copies" | "player", song: string | undefined): void => {
  drawnSongs[by] = song;
  const { copies, player } = drawnSongs;
  // One of them away (the player's behind the Queue) has nothing to hold back.
  const same = copies === undefined || player === undefined || copies === player;
  if (same === sameSongSet) return;
  sameSongSet = same;
  sameSong.set(same);
};
/** Tells the motion which [song] the copies, or the player's cover and lines, now draw. */
export function useSongDrawn(by: "copies" | "player", song: string | undefined): void {
  useLayoutEffect(() => {
    songDrawn(by, song);
    return () => songDrawn(by, undefined);
  }, [by, song]);
}

/**
 * Whether the player's cover has a picture to show. Opening can mount it anew, and it is an empty
 * square until one loads: on the way up the mini player's copy stands in for it (#3358).
 */
const coverDrawn = makeMutable(true);
/** Tells the motion which [cover] the player shows (null: none to load); call what it returns once a picture of it is in. */
export function useCoverDrawn(cover: string | null): () => void {
  const loaded = useRef<string | null>(null);
  useLayoutEffect(() => coverDrawn.set(cover === null || loaded.current === cover), [cover]);
  // One that leaves has nothing to hold back.
  useLayoutEffect(() => () => coverDrawn.set(true), []);
  return () => {
    loaded.current = cover;
    coverDrawn.set(true);
  };
}

/**
 * All the motion reads. A style that names this object follows every value in it: Reanimated
 * looks for shared values inside the plain objects a style's own worklet names, not inside the
 * functions it calls, so each style passes it on.
 */
const MOTION = {
  sheetOffset,
  sheetHeight,
  pill,
  pillTop,
  miniSpots,
  playerSpots,
  coverRadius,
  playerDraws,
  coverOff,
  scrubberRoom,
  sameSong,
  coverDrawn,
  queueCover,
  turning,
};

const sameRect = (a: Rect | undefined, b: Rect): boolean =>
  a !== undefined && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

const centre = (x: number, y: number, size: number): Spot => ({
  x,
  y,
  size,
  centreX: x,
  centreY: y,
});

/** How large Previous and the side slots start, and a slot's size, which is only compared. */
const SIDES_FROM = 0.75;
const SLOT_SIZE = 1;

/** How large [sp] is on this phone: large text enlarges a title by less than a row (#2750). */
const drawnSize = (sp: number): number =>
  drawnTextSize(drawnTextSizes(Dimensions.get("window").fontScale), sp);

const spotsOfMini = ({ art, credits, transport }: Partial<MiniParts>): Spots => {
  const middle = (rect: Rect) => rect.y + rect.height / 2;
  // Its two lines are the same height, one on the other.
  const line = (rect: Rect, at: number): Spot => ({
    x: rect.x,
    y: rect.y + rect.height * at,
    size: drawnSize(BODY_SIZE),
    centreX: rect.x + rect.width / 2,
    centreY: rect.y + rect.height * at,
    top: rect.y + rect.height * (at - 0.25),
  });
  // Previous and the side slots come out of the pill in line with its two buttons.
  const beside = (rect: Rect, button: number, size: number): Spot =>
    centre(rect.x + MINI_BUTTON * (button + 0.5), middle(rect), size * SIDES_FROM);
  return {
    ...(art && { cover: centre(art.x + art.width / 2, middle(art), art.width) }),
    ...(credits && { title: line(credits, 0.25), artist: line(credits, 0.75) }),
    ...(transport && {
      play: centre(transport.x + MINI_BUTTON / 2, middle(transport), MINI_PLAY),
      next: centre(transport.x + MINI_BUTTON * 1.5, middle(transport), ICON.button.size),
      left: beside(transport, -2, SLOT_SIZE),
      previous: beside(transport, -1, PLAYER_SKIP),
      right: beside(transport, 2, SLOT_SIZE),
    }),
  };
};

/** The mini player whose pill counts: the one on the focused screen. */
let owner: object | null = null;

/**
 * Tells the motion where the pill of the mini player [of] is, or that it left (null). A screen
 * without one keeps the last pill's size, just below the window. While Now Playing is on screen
 * (a link closing it onto another screen) the pill moves there instead of jumping.
 */
export const placeMiniPlayer = (of: object, rect: Rect | null): void => {
  if (rect === null && owner !== of) return;
  owner = rect === null ? null : of;
  if (rect !== null && !sameRect(pillSet, rect)) {
    pillSet = rect;
    pill.set(rect);
  }
  const top = rect === null ? nowPlayingTravel() : rect.y;
  pillTop.set(
    isNowPlayingShown() ? withTiming(top, timingConfig(motionDuration(MOTION_MS.tabSwitch))) : top,
  );
};

/** The window changed height: a pill out of sight stays out of it. */
const keepPillBelow = (height: number): void => {
  if (owner === null) pillTop.set(height);
};

/** Measures [part] inside [root] as it is laid out, whatever transforms are running. */
const measure = (
  view: ElementRef<typeof View> | null,
  root: ElementRef<typeof View> | null,
  then: (rect: Rect) => void,
): void => {
  if (view === null || root === null) return;
  view.measureLayout(root, (x, y, width, height) => {
    // Hidden behind Lyrics or a screen, a view may be laid out empty: its last place stands.
    if (width > 0 && height > 0) then({ x, y, width, height });
  });
};

/** Measures one of the mini player's parts inside its [pillView]. */
export const measureMiniPart = (
  part: keyof MiniParts,
  view: RefObject<ElementRef<typeof View> | null>,
  pillView: RefObject<ElementRef<typeof View> | null>,
): void =>
  measure(view.current, pillView.current, (rect) => {
    const parts = miniParts.get();
    if (sameRect(parts[part], rect)) return;
    const next = { ...parts, [part]: rect };
    miniParts.set(next);
    miniSpots.set(spotsOfMini(next));
  });

let playerRoot: ElementRef<typeof View> | null = null;
/** What is measured in the player: its parts, and the two that must not cross. */
type Measured = MorphPart | "album" | "scrubber" | "queue-cover";
const playerViews = new Map<Measured, RefObject<ElementRef<typeof View> | null>>();
/** The album line's bottom, and the top of what the scrubber draws. */
const edges = { album: 0, scrubber: 0 };
let measuring = false;

const sameSpot = (a: Spot | undefined, b: Spot): boolean =>
  a !== undefined &&
  a.x === b.x &&
  a.y === b.y &&
  a.size === b.size &&
  a.centreX === b.centreX &&
  a.centreY === b.centreY &&
  a.top === b.top;

const spotOfPlayer = (part: MorphPart, rect: Rect): Spot => {
  const centreX = rect.x + rect.width / 2;
  const centreY = rect.y + rect.height / 2;
  switch (part) {
    case "cover": {
      // The largest square at the bottom of its box (`NowPlayingArtwork`).
      const size = Math.min(rect.width, rect.height);
      return { x: centreX, y: rect.y + rect.height - size / 2, size, centreX, centreY };
    }
    case "title":
    case "artist":
      return {
        x: rect.x,
        y: centreY,
        size: drawnSize(part === "title" ? TITLE3_SIZE : BODY_SIZE),
        centreX,
        centreY,
        top: rect.y,
      };
    case "play":
      return centre(centreX, centreY, PLAYER_PLAY);
    case "next":
    case "previous":
      return centre(centreX, centreY, PLAYER_SKIP);
    case "left":
    case "right":
      return centre(centreX, centreY, SLOT_SIZE);
  }
};

/**
 * Measures every part again once the layouts under way are in: one that kept its size can still
 * have been moved by another, which only its own layout event wouldn't tell.
 */
const measurePlayer = (): void => {
  if (measuring) return;
  measuring = true;
  queueMicrotask(() => {
    measuring = false;
    for (const [part, view] of playerViews)
      measure(view.current, playerRoot, (rect) => {
        if (part === "album" || part === "scrubber") {
          edges[part] = part === "album" ? rect.y + rect.height : rect.y;
          scrubberRoom.set(edges.scrubber + SCRUBBER_AIR - edges.album);
          return;
        }
        if (part === "queue-cover") {
          const spot = centre(rect.x + rect.width / 2, rect.y + rect.height / 2, rect.width);
          if (sameSpot(queueCoverSet, spot)) return;
          queueCoverSet = spot;
          queueCover.set(spot);
          return;
        }
        const spot = spotOfPlayer(part, rect);
        if (sameSpot(playerSpotsSet[part], spot)) return;
        // Told whole each time: the last write is the one that stands, and on the web each
        // measure answers in a turn of its own.
        playerSpotsSet = { ...playerSpotsSet, [part]: spot };
        playerSpots.set(playerSpotsSet);
        if (part === "cover") coverRadius.set(largeCoverRadius(spot.size));
      });
  });
};

/** Measures the view this returns the props of, as [part] of the player, when it is laid out. */
function useMeasured(part: Measured | undefined, onLayout: ViewProps["onLayout"]) {
  const view = useRef<ElementRef<typeof View>>(null);
  useLayoutEffect(() => {
    if (part === undefined) return;
    playerViews.set(part, view);
    return () => {
      if (playerViews.get(part) === view) playerViews.delete(part);
    };
  }, [part]);
  if (part === undefined) return { onLayout };
  return {
    ref: view,
    collapsable: false,
    onLayout: (event: LayoutChangeEvent) => {
      measurePlayer();
      if (typeof onLayout === "function") onLayout(event);
    },
  };
}

/** The player's Play and Pause glyph, and its Next's and Previous's. */
export const PLAYER_PLAY = 48;
export const PLAYER_SKIP = 32;

/** The view the player's parts are measured in: the content, as large as the window. */
export const playerContent = (view: ElementRef<typeof View> | null): void => {
  playerRoot = view;
  // A part laid out before its root was attached won't get another layout event for that.
  if (view !== null && playerViews.size > 0) measurePlayer();
};

/** Tells the motion which shared parts the open screen draws: Lyrics has only the controls. */
export function usePlayerDraws(credits: boolean, controls: boolean): void {
  useLayoutEffect(() => playerDraws.set({ credits, controls }), [credits, controls]);
}

const transformOf = ({ translateX, translateY, scale }: Move) => {
  "worklet";
  return [{ translateX }, { translateY }, { scale }];
};

/** The container's moves now. [still]: animations are removed. */
const containerNow = (motion: typeof MOTION, width: number, still: boolean): ContainerMoves => {
  "worklet";
  const offset = motion.sheetOffset.get();
  const height = motion.sheetHeight.get();
  const from = motion.pill.get();
  const progress = morphProgress(offset, height);
  // Closed, the whole player waits below the window, drawn. With animations removed, and until
  // a mini player has been laid out, it is a plain sheet.
  if (still || progress <= 0 || from.width <= 0)
    return {
      top: { translateX: 0, translateY: Math.max(0, offset), scale: 1 },
      bottomY: 0,
      radius: RADIUS.none,
      content: AT_REST,
    };
  return containerMoves(
    morphContainer(progress, { ...from, y: motion.pillTop.get() }, width, height),
    width,
    height,
  );
};

/** The container's two clips and the content inside them. */
export function useMorphContainer() {
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  useEffect(() => keepPillBelow(height), [height]);
  const top = useAnimatedStyle(() => {
    const now = containerNow(MOTION, width, still);
    return { transform: transformOf(now.top), borderRadius: now.radius };
  });
  const bottom = useAnimatedStyle(() => {
    const now = containerNow(MOTION, width, still);
    return { transform: [{ translateY: now.bottomY }], borderRadius: now.radius };
  });
  const content = useAnimatedStyle(() => ({
    transform: transformOf(containerNow(MOTION, width, still).content),
  }));
  return { top, bottom, content };
}

/** How far the sheet goes for a finger's [dy]: the container's top edge stays under it. */
export const sheetTravel = (dy: number, still: boolean): number => {
  "worklet";
  const top = pillTop.get();
  return still || top <= 0 ? dy : (dy * sheetHeight.get()) / top;
};

/**
 * The progress the fades follow: 1 (all there) out of sight too, so the player is drawn ready,
 * and on a sheet that doesn't grow: animations removed ([still]), or no mini player laid out yet.
 */
const drawnProgress = (motion: typeof MOTION, still: boolean): number => {
  "worklet";
  const progress = morphProgress(motion.sheetOffset.get(), motion.sheetHeight.get());
  return still || motion.pill.get().width <= 0 || progress <= 0 ? 1 : progress;
};

/** The pill where it is now. */
const pillBox = (motion: typeof MOTION): Rect => {
  "worklet";
  return { ...motion.pill.get(), y: motion.pillTop.get() };
};

/** Where a shared [part] is at [progress]; undefined when an end was never laid out. */
const placeNow = (motion: typeof MOTION, part: MorphPart, progress: number) => {
  "worklet";
  return placePart(
    part,
    progress,
    pillBox(motion),
    motion.miniSpots.get(),
    motion.playerSpots.get(),
  );
};

/**
 * Whether [part] waits for the player to draw the copies' song, or the cover for its picture until
 * the sheet is up. A plain sheet has no copies.
 */
const heldBack = (motion: typeof MOTION, part: MorphPart, still: boolean): boolean => {
  "worklet";
  const progress = morphProgress(motion.sheetOffset.get(), motion.sheetHeight.get());
  if (still || motion.pill.get().width <= 0 || progress <= 0) return false;
  if (part === "cover" && !motion.coverDrawn.get() && progress < 1) return true;
  return !motion.sameSong.get() && (part === "cover" || part === "title" || part === "artist");
};

/**
 * Where the player's [part], which rests at [rest] in the window, is at each moment of the sheet's
 * way: down to the mini player's own once closed. A worklet, for a copy that takes over from it.
 */
export const partNow =
  (part: TurningPart | "album", rest: OverlayRect): (() => OverlayRect) =>
  () => {
    "worklet";
    const progress = morphProgress(MOTION.sheetOffset.get(), MOTION.sheetHeight.get());
    if (progress >= 1 || MOTION.pill.get().width <= 0) return rest;
    const mini = MOTION.miniSpots.get();
    const player = MOTION.playerSpots.get();
    const start = mini.title?.top;
    const end = player.title?.top;
    if (part === "album") {
      if (start === undefined || end === undefined) return rest;
      const drop = creditsDrop(progress, MOTION.pillTop.get() + start, end);
      return { ...rest, top: rest.top + drop, bottom: rest.bottom + drop };
    }
    const place = placeNow(MOTION, part, progress);
    const from = mini[part];
    const to = player[part];
    if (place === undefined || from === undefined || to === undefined) return rest;
    const { translateX, translateY, scale } = moveTo(
      to,
      place,
      (place.scale * from.size) / to.size,
    );
    const across = (x: number) => to.centreX + translateX + (x - to.centreX) * scale;
    const down = (y: number) => to.centreY + translateY + (y - to.centreY) * scale;
    return {
      left: across(rest.left),
      top: down(rest.top),
      right: across(rest.right),
      bottom: down(rest.bottom),
    };
  };

/** When the player's own [part] comes in: over the mini player's copy, or alone. */
const fadeOf = (part: MorphPart): readonly [number, number] => {
  "worklet";
  if (part === "title" || part === "artist") return FADES.lines;
  if (part === "cover" || part === "play" || part === "next") return FADES.glyphs;
  return FADES.sides;
};

/** The cover's two places while the turning pages carry it; undefined when it slides with its page. */
const coverEnds = (motion: typeof MOTION, still: boolean) => {
  "worklet";
  const from = motion.playerSpots.get().cover;
  const to = motion.queueCover.get();
  if (!motion.turning.get() || still || from === undefined || to === undefined) return undefined;
  return { from, to };
};

/** How much of the player's words, and of what stands beside them, shows with the pages [turned]. */
const wordsLeft = (motion: typeof MOTION, turned: number, still: boolean): number => {
  "worklet";
  if (coverEnds(motion, still) === undefined) return 1;
  return 1 - stretch(turned, TURN_FADES.playerWords[0], TURN_FADES.playerWords[1]);
};

/**
 * The Queue's header's own [part]. The cover goes the player's cover's way, unseen under it, and
 * takes over near the end; the words fade in where they stay on the screen (#3358).
 */
export function TurnedPart({
  part,
  style,
  onLayout,
  ...props
}: ViewProps & { readonly part: TurningPart }) {
  const still = useReducedMotion();
  const turned = useContext(PagesTurned);
  const measured = useMeasured(part === "cover" ? "queue-cover" : undefined, onLayout);
  const { width } = useWindowDimensions();
  const moving = useAnimatedStyle(() => {
    const at = turned.get();
    const ends = at > 0 && at < 1 ? coverEnds(MOTION, still) : undefined;
    if (ends === undefined) return { opacity: 1, transform: transformOf(AT_REST) };
    const fade = part === "cover" ? TURN_FADES.headerCover : TURN_FADES.headerWords;
    return {
      opacity: stretch(at, fade[0], fade[1]),
      transform: transformOf(
        part === "cover"
          ? headerTurnMove(at, width, ends.from, ends.to)
          : { ...AT_REST, translateX: (at - 1) * width },
      ),
    };
  });
  return <Animated.View {...props} {...measured} style={[style, moving]} />;
}

/** The player's own copy of a part: on its way to its place, and taking over in it. */
function usePartStyle(part: MorphPart, step: SharedValue<number> | undefined) {
  const still = useReducedMotion();
  const { width } = useWindowDimensions();
  const pages = useContext(PagesTurned);
  return useAnimatedStyle(() => {
    const progress = drawnProgress(MOTION, still);
    if (heldBack(MOTION, part, still)) return { opacity: 0, transform: transformOf(AT_REST) };
    if (progress >= 1) {
      const turned = pages.get();
      if (part === "title" || part === "artist")
        return { opacity: wordsLeft(MOTION, turned, still), transform: transformOf(AT_REST) };
      const ends = part === "cover" && turned > 0 ? coverEnds(MOTION, still) : undefined;
      if (ends === undefined) return { opacity: 1, transform: transformOf(AT_REST) };
      // A paused cover, stepped back inside, comes to the header's whole size on the way.
      const size = ends.to.size / (step === undefined ? 1 : step.get());
      return {
        opacity: 1 - stretch(turned, TURN_FADES.playerCover[0], TURN_FADES.playerCover[1]),
        transform: transformOf(turnMove(turned, width, ends.from, { ...ends.to, size })),
      };
    }
    const place = placeNow(MOTION, part, progress);
    const start = miniSpots.get()[part];
    const end = playerSpots.get()[part];
    // Never laid out at one end: it comes in where it belongs.
    if (place === undefined || start === undefined || end === undefined)
      return {
        opacity: stretch(progress, FADES.sides[0], FADES.sides[1]),
        transform: transformOf(AT_REST),
      };
    const fade = fadeOf(part);
    return {
      opacity: stretch(progress, fade[0], fade[1]),
      transform: transformOf(moveTo(end, place, (place.scale * start.size) / end.size)),
    };
  });
}

/** The mini player's copy of a shared part, drawn at its place in the pill, going the same way. */
export function useMiniPartStyle(part: SharedPart) {
  const still = useReducedMotion();
  return useAnimatedStyle(() => {
    const progress = drawnProgress(MOTION, still);
    const draws = playerDraws.get();
    const start = miniSpots.get()[part];
    const alone = heldBack(MOTION, part, still);
    if ((progress >= 1 && !alone) || start === undefined)
      return { opacity: 0, transform: transformOf(AT_REST) };
    const control = part === "play" || part === "next";
    const place = placeNow(MOTION, part, progress);
    if (
      place === undefined ||
      !(control ? draws.controls : draws.credits && !MOTION.coverOff.get())
    ) {
      const box = pillBox(MOTION);
      return {
        opacity: 1 - stretch(progress, FADES.leaving[0], FADES.leaving[1]),
        transform: transformOf({ translateX: box.x, translateY: box.y, scale: 1 }),
      };
    }
    const fade = fadeOf(part);
    // It leaves once the player's own is all there under it, so neither end shows through.
    const gone = alone ? 0 : stretch(progress, fade[1], fade[1] + (fade[1] - fade[0]) / 2);
    return { opacity: 1 - gone, transform: transformOf(moveTo(start, place, place.scale)) };
  });
}

/** How much of the end of a long line is cut now, to keep it off Play. */
const cutNow = (motion: typeof MOTION, part: "title" | "artist", still: boolean): number => {
  "worklet";
  const progress = drawnProgress(motion, still);
  const line = placeNow(motion, part, progress);
  const play = placeNow(motion, "play", progress);
  const from = motion.miniSpots.get();
  const spot = from[part];
  if (progress >= 1 || line === undefined || play === undefined || spot === undefined) return 0;
  return lineCut(spot, line, play, play.scale * (from.play?.size ?? 0));
};

/**
 * What keeps a long line of the mini player's copy off Play: a clip as wide as the line that
 * steps back by what is cut, and its text that steps forward by as much.
 */
export function useLineCut(part: "title" | "artist") {
  const still = useReducedMotion();
  const clip = useAnimatedStyle(() => ({
    transform: [{ translateX: -cutNow(MOTION, part, still) }],
  }));
  const text = useAnimatedStyle(() => ({
    transform: [{ translateX: cutNow(MOTION, part, still) }],
  }));
  return { clip, text };
}

/** The player's own cover's scale at [progress]; undefined when an end was never laid out. */
const coverScale = (motion: typeof MOTION, progress: number): number | undefined => {
  "worklet";
  const place = placeNow(motion, "cover", progress);
  const from = motion.miniSpots.get().cover;
  const to = motion.playerSpots.get().cover;
  if (progress >= 1 || place === undefined || from === undefined || to === undefined)
    return undefined;
  return (place.scale * from.size) / to.size;
};

/** Where the turn to another page has the player's cover; undefined while it isn't turning. */
const coverTurn = (motion: typeof MOTION, turned: number, width: number, still: boolean) => {
  "worklet";
  if (turned <= 0 || drawnProgress(motion, still) < 1) return undefined;
  const ends = coverEnds(motion, still);
  return ends && turnMove(turned, width, ends.from, ends.to);
};

/** The player's cover's corner, [size] a side, from the thumbnail's to its own. */
export function useCoverCorner(size: number) {
  const still = useReducedMotion();
  const own = largeCoverRadius(size);
  const { width } = useWindowDimensions();
  const pages = useContext(PagesTurned);
  return useAnimatedStyle(() => {
    const progress = drawnProgress(MOTION, still);
    const turned = pages.get();
    const turn = coverTurn(MOTION, turned, width, still);
    if (turn !== undefined)
      return { borderRadius: coverCorner(turnedAt(turned), own, RADIUS.row, turn.scale) };
    const scale = coverScale(MOTION, progress);
    return {
      borderRadius: scale === undefined ? own : coverCorner(progress, ART_RADIUS, own, scale),
    };
  });
}

/**
 * The corner of the mini player's copy, before its own scale: on the screen it is the player's
 * cover's in every frame, so one cover shows while they change hands (#3298).
 */
export function useMiniCoverCorner() {
  const still = useReducedMotion();
  return useAnimatedStyle(() => {
    const progress = drawnProgress(MOTION, still);
    const place = placeNow(MOTION, "cover", progress);
    return {
      borderRadius:
        place === undefined || !playerDraws.get().credits || MOTION.coverOff.get()
          ? ART_RADIUS
          : coverCorner(progress, ART_RADIUS, coverRadius.get(), place.scale),
    };
  });
}

/** The approved mock's shadows (#3283): black at the alpha given, in dp. */
const COVER_SHADOW = { drop: 5, blur: 18, color: "#00000044" };
/** By how much of the pages' turn the cover's shadow has faded. */
const SHADOW_GONE = 0.4;
const CONTAINER_SHADOW = { drop: 6, blur: 22, color: "#00000088" };

/**
 * The cover's shadow, behind the mini player's copy and the player's own cover alike, so their
 * takeover shows one. It lies in the same box as the cover and moves with it. [step] is the
 * cover's own scale, which steps back while paused (Cover gestures).
 */
export function CoverShadow({ step }: { readonly step: SharedValue<number> | undefined }) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const size = Math.min(box.width, box.height);
  const still = useReducedMotion();
  const own = largeCoverRadius(size);
  const { width } = useWindowDimensions();
  const pages = useContext(PagesTurned);
  const moving = useAnimatedStyle(() => {
    if (MOTION.coverOff.get()) return { opacity: 0, transform: transformOf(AT_REST) };
    const progress = drawnProgress(MOTION, still);
    const turned = pages.get();
    const turn = coverTurn(MOTION, turned, width, still);
    // The header's cover has none.
    if (turn !== undefined)
      return { opacity: 1 - stretch(turned, 0, SHADOW_GONE), transform: transformOf(turn) };
    const place = placeNow(MOTION, "cover", progress);
    const end = playerSpots.get().cover;
    const scale = coverScale(MOTION, progress);
    if (progress >= 1) return { opacity: 1, transform: transformOf(AT_REST) };
    if (place === undefined || end === undefined || scale === undefined)
      return {
        opacity: stretch(progress, FADES.sides[0], FADES.sides[1]),
        transform: transformOf(AT_REST),
      };
    return {
      // The pill's own thumbnail has none: it comes with the container's.
      opacity: stretch(progress, FADES.surface[0], FADES.surface[1]),
      transform: transformOf(moveTo(end, place, scale)),
    };
  });
  const cast = useAnimatedStyle(() => {
    const progress = drawnProgress(MOTION, still);
    const moved = coverScale(MOTION, progress);
    const stepped = step === undefined ? 1 : step.get();
    // As large on the screen whatever the cover's scale, as the mock's.
    const scale = (moved ?? 1) * stepped;
    return {
      borderRadius: moved === undefined ? own : coverCorner(progress, ART_RADIUS, own, moved),
      boxShadow: [
        {
          offsetX: 0,
          offsetY: COVER_SHADOW.drop / scale,
          blurRadius: COVER_SHADOW.blur / scale,
          color: COVER_SHADOW.color,
        },
      ],
      transform: [{ scale: stepped }],
    };
  });
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        StyleSheet.absoluteFill,
        { alignItems: "center", justifyContent: "flex-end" },
        moving,
      ]}
      onLayout={({ nativeEvent: { layout } }) => {
        // Hidden behind Lyrics it may be laid out empty: its last size stands.
        if (layout.width > 0 && layout.height > 0) setBox(layout);
      }}
    >
      {size > 0 && <Animated.View style={[{ width: size, height: size }, cast]} />}
    </Animated.View>
  );
}

type AnimatedStyle = ComponentProps<typeof Animated.View>["style"];
type ViewProps = Omit<ComponentProps<typeof Animated.View>, "ref" | "children"> & {
  readonly children?: ReactNode;
};

/** A part of the player that comes from the mini player. */
export function MorphingPart({
  part,
  step,
  style,
  onLayout,
  ...props
}: ViewProps & {
  readonly part: MorphPart;
  /** The cover's own scale inside it (Cover gestures). */
  readonly step?: SharedValue<number> | undefined;
}) {
  const moving = usePartStyle(part, step);
  const measured = useMeasured(part, onLayout);
  return <Animated.View {...props} {...measured} style={[style, moving]} />;
}

/** What each arriving group fades and rises with. */
const ARRIVES = {
  credits: "credits",
  album: "credits",
  foot: "foot",
  scrubber: "foot",
  screen: "screen",
} as const;

/**
 * What only Now Playing has, as it fades in: with the credits (the album, the star), at the foot
 * (the slots), each rising to its place, or a whole screen, which stays in it. The album line
 * and the scrubber are told apart from their groups: the scrubber waits for the line's room.
 */
export function ArrivingPart({
  when,
  style,
  onLayout,
  ...props
}: ViewProps & { readonly when: keyof typeof ARRIVES }) {
  const still = useReducedMotion();
  const group = ARRIVES[when];
  const [from, to] = FADES[group];
  const measured = useMeasured(
    when === "album" || when === "scrubber" ? when : undefined,
    onLayout,
  );
  // Only the credits read the pages: the other groups leave with theirs and cost the turn nothing.
  const turned = useContext(PagesTurned);
  const pages = group === "credits" ? turned : undefined;
  const fade = useAnimatedStyle(() => {
    const progress = drawnProgress(MOTION, still);
    const left = pages === undefined ? 1 : wordsLeft(MOTION, pages.get(), still);
    const start = miniSpots.get().title?.top;
    const end = playerSpots.get().title?.top;
    const top = pillTop.get();
    const credits =
      start === undefined || end === undefined ? 0 : creditsDrop(progress, top + start, end);
    const below = group === "credits" ? credits : group === "foot" ? footDrop(progress) : 0;
    const waits = group === "credits" && heldBack(MOTION, "title", still);
    // Over Lyrics there is no album line for the scrubber to wait for.
    const crossed = when === "scrubber" && playerDraws.get().credits;
    return {
      opacity: waits
        ? 0
        : crossed
          ? scrubberFade(progress, credits, scrubberRoom.get())
          : stretch(progress, from, to) * left,
      transform: [{ translateY: below }],
    };
  });
  return <Animated.View {...props} {...measured} style={[style, fade]} />;
}

/**
 * What the container is made of: the pill's own colour, which its edges read in against a screen
 * as dark or as light as the player, and over it the artwork's ground, as large as the container
 * all the way (a gradient, so its two scales show nothing stretched).
 */
export function ArrivingGround({ children }: { children: ReactNode }) {
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  const surface = useAnimatedStyle(() => {
    const progress = drawnProgress(MOTION, still);
    // Under the whole ground there is nothing to draw.
    return {
      opacity: progress >= 1 ? 0 : stretch(progress, FADES.surface[0], FADES.surface[1]),
    };
  });
  const ground = useAnimatedStyle(() => {
    const progress = drawnProgress(MOTION, still);
    const box = morphContainer(progress, pillBox(MOTION), width, height);
    return {
      opacity: stretch(progress, FADES.ground[0], FADES.ground[1]),
      transform: [
        { translateX: box.x + (box.width - width) / 2 },
        { translateY: box.y + (box.height - height) / 2 },
        { scaleX: box.width / width },
        { scaleY: box.height / height },
      ],
    };
  });
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View className="bg-surface" style={[StyleSheet.absoluteFill, surface]} />
      <Animated.View style={[StyleSheet.absoluteFill, ground]}>{children}</Animated.View>
    </View>
  );
}

/** The app behind the container dims as it grows: the page's own colour over it. */
export function DimmedBehind() {
  const still = useReducedMotion();
  const dim = useAnimatedStyle(() => ({
    opacity: still ? 0 : DIMMED * morphProgress(sheetOffset.get(), sheetHeight.get()),
  }));
  return (
    <Animated.View
      pointerEvents="none"
      className="bg-background"
      style={[StyleSheet.absoluteFill, dim]}
    />
  );
}

/** Where the top corners of [from] end, in the container's own scale as it starts. */
const cornersEnd = (from: Rect, width: number): number => {
  "worklet";
  return from.width > 0 ? (from.height / 2) * (width / from.width) : 0;
};

/**
 * An outline of the container: a border, or the shadow it casts, which reaches [out] dp past it.
 * The container is two clips, so this is two window-sized boxes: one shows the top edge down to
 * where the pill's corners end, the other the rest. [bottom] is the lower clip's style, which
 * the lower box moves with. No frame of the motion lays anything out: it follows the pill alone.
 */
function ContainerOutline({
  bottom,
  out,
  box,
}: {
  bottom: AnimatedStyle;
  out: number;
  box: ViewStyle;
}) {
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  const upper = useAnimatedStyle(() => ({ height: out + cornersEnd(pill.get(), width) }));
  const lower = useAnimatedStyle(() => ({ top: cornersEnd(pill.get(), width) }));
  const lowerBox = useAnimatedStyle(() => ({ top: -cornersEnd(pill.get(), width) }));
  const corner = useAnimatedStyle(() => ({
    borderRadius: containerNow(MOTION, width, still).radius,
  }));
  const whole = { ...box, position: "absolute", left: out, right: out, height } as const;
  const strip = { position: "absolute", left: -out, right: -out, overflow: "hidden" } as const;
  return (
    <>
      <Animated.View style={[strip, { top: -out }, upper]}>
        <Animated.View style={[whole, { top: out }, corner]} />
      </Animated.View>
      <Animated.View style={[strip, { bottom: -out }, lower]}>
        <Animated.View style={[whole, lowerBox, bottom]} />
      </Animated.View>
    </>
  );
}

/** The hairline around the container, gone as it opens. */
export function ContainerHairline({ bottom }: { bottom: AnimatedStyle }) {
  const still = useReducedMotion();
  const color = useThemeColor("foreground");
  const shown = useAnimatedStyle(() => ({
    opacity:
      still || pill.get().width <= 0
        ? 0
        : HAIRLINE * (1 - morphProgress(sheetOffset.get(), sheetHeight.get())),
  }));
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, shown]}>
      <ContainerOutline bottom={bottom} out={0} box={{ borderWidth: 1, borderColor: color }} />
    </Animated.View>
  );
}

/** Room for the whole blur and its drop, in dp. */
const SHADOW_REACH = 40;
const SHADOW_BOX: ViewStyle = {
  boxShadow: [
    {
      offsetX: 0,
      offsetY: CONTAINER_SHADOW.drop,
      blurRadius: CONTAINER_SHADOW.blur,
      color: CONTAINER_SHADOW.color,
    },
  ],
};

/**
 * The shadow the container casts on the app behind it. Its clips would cut it, so it is drawn
 * before them, moving with the upper one ([top]). The pill's glass casts none, so it comes in
 * with the container's own colour; open, it is past the window's edges and isn't drawn.
 */
export function ContainerShadow({ top, bottom }: { top: AnimatedStyle; bottom: AnimatedStyle }) {
  const still = useReducedMotion();
  const shown = useAnimatedStyle(() => {
    const progress = drawnProgress(MOTION, still);
    return {
      opacity: progress >= 1 ? 0 : stretch(progress, FADES.surface[0], FADES.surface[1]),
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, top, shown]}>
      <ContainerOutline bottom={bottom} out={SHADOW_REACH} box={SHADOW_BOX} />
    </Animated.View>
  );
}

/**
 * The header, which rides the container's top edge as it fades in. Over Lyrics and the Queue it
 * stays in its place, as they do: riding, it would cross their first rows.
 */
export function ArrivingHeader({ style, ...props }: ViewProps) {
  const still = useReducedMotion();
  const fade = useAnimatedStyle(() => {
    const progress = drawnProgress(MOTION, still);
    return {
      opacity: stretch(progress, FADES.header[0], FADES.header[1]),
      transform: [{ translateY: playerDraws.get().credits ? (1 - progress) * pillTop.get() : 0 }],
    };
  });
  return <Animated.View {...props} style={[style, fade]} />;
}

/** 0 while Now Playing shows the mini player's contents in its place, so they are drawn once. */
export const miniContentsOpacity = (offset: number, height: number, still: boolean): number => {
  "worklet";
  return !still && offset < height ? 0 : 1;
};

/** The mini player's measured parts, for the copy of them Now Playing draws. */
export const useMiniParts = (): Partial<MiniParts> =>
  useSyncExternalStore(miniParts.subscribe, miniParts.get);
