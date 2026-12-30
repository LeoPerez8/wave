import { drawnTextSize, ICON, MOTION_MS, largeCoverRadius } from "@wave/core";
import { makeExternalStore } from "@wave/client/externalStore";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type ComponentProps,
  type ElementRef,
  type ReactNode,
  type RefObject,
} from "react";
import { Dimensions, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, { makeMutable, useAnimatedStyle, withTiming } from "react-native-reanimated";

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
  lineCut,
  morphContainer,
  morphProgress,
  moveTo,
  placePart,
  stretch,
  type ContainerMoves,
  type Move,
  type MorphPart,
  type Rect,
  type SharedPart,
  type Spot,
  type Spots,
} from "./playerMorphGeometry";
import { isNowPlayingShown, sheetHeight, sheetOffset } from "./sheet";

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

/** Whether the open screen draws the shared lines and cover, and the controls. */
const playerDraws = makeMutable({ credits: true, controls: true });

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
  if (rect !== null && !sameRect(pill.get(), rect)) pill.set(rect);
  const top = rect === null ? sheetHeight.get() : rect.y;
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
const playerViews = new Map<MorphPart, RefObject<ElementRef<typeof View> | null>>();
let measuring = false;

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
export const measurePlayer = (): void => {
  if (measuring) return;
  measuring = true;
  queueMicrotask(() => {
    measuring = false;
    for (const [part, view] of playerViews)
      measure(view.current, playerRoot, (rect) => {
        const spot = spotOfPlayer(part, rect);
        const last = playerSpots.get()[part];
        if (
          last?.x === spot.x &&
          last.y === spot.y &&
          last.size === spot.size &&
          last.centreX === spot.centreX &&
          last.centreY === spot.centreY &&
          last.top === spot.top
        )
          return;
        playerSpots.set({ ...playerSpots.get(), [part]: spot });
      });
  });
};

/** The player's Play and Pause glyph, and its Next's and Previous's. */
export const PLAYER_PLAY = 48;
export const PLAYER_SKIP = 32;

/** The view the player's parts are measured in: the content, as large as the window. */
export const playerContent = (view: ElementRef<typeof View> | null): void => {
  playerRoot = view;
};

/** Tells the motion which shared parts the open screen draws: Lyrics has only the controls. */
export function usePlayerDraws(credits: boolean, controls: boolean): void {
  useLayoutEffect(() => playerDraws.set({ credits, controls }), [credits, controls]);
}

const transformOf = ({ translateX, translateY, scale }: Move) => {
  "worklet";
  return [{ translateX }, { translateY }, { scale }];
};

/** The container's moves at the sheet's [offset], from the pill at [from] with its top at [top]. */
const containerAt = (
  offset: number,
  height: number,
  width: number,
  from: Rect,
  top: number,
  still: boolean,
): ContainerMoves => {
  "worklet";
  const progress = morphProgress(offset, height);
  // Closed, the whole player waits below the window, drawn. With animations removed, and until
  // a mini player has been laid out, it is a plain sheet.
  if (still || progress <= 0 || from.width <= 0)
    return {
      top: { translateX: 0, translateY: Math.max(0, offset), scale: 1 },
      bottomY: 0,
      radius: 0,
      content: AT_REST,
    };
  return containerMoves(
    morphContainer(progress, { ...from, y: top }, width, height),
    width,
    height,
  );
};

/**
 * The container's two clips and the content inside them. Reanimated follows only the shared
 * values a style's own worklet names, so each names them all.
 */
export function useMorphContainer() {
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  useEffect(() => keepPillBelow(height), [height]);
  const top = useAnimatedStyle(() => {
    const now = containerAt(
      sheetOffset.get(),
      sheetHeight.get(),
      width,
      pill.get(),
      pillTop.get(),
      still,
    );
    return { transform: transformOf(now.top), borderRadius: now.radius };
  });
  const bottom = useAnimatedStyle(() => {
    const now = containerAt(
      sheetOffset.get(),
      sheetHeight.get(),
      width,
      pill.get(),
      pillTop.get(),
      still,
    );
    return { transform: [{ translateY: now.bottomY }], borderRadius: now.radius };
  });
  const content = useAnimatedStyle(() => {
    const now = containerAt(
      sheetOffset.get(),
      sheetHeight.get(),
      width,
      pill.get(),
      pillTop.get(),
      still,
    );
    return { transform: transformOf(now.content) };
  });
  return { top, bottom, content };
}

/** How far the sheet goes for a finger's [dy]: the container's top edge stays under it. */
export const sheetTravel = (dy: number, still: boolean): number => {
  "worklet";
  const top = pillTop.get();
  return still || top <= 0 ? dy : (dy * sheetHeight.get()) / top;
};

/**
 * The progress the fades follow: 1 (all there) out of sight too, so the player is drawn ready.
 * [plain] is a sheet that doesn't grow: animations removed, or no mini player laid out yet.
 */
const drawnProgress = (offset: number, height: number, plain: boolean): number => {
  "worklet";
  const progress = morphProgress(offset, height);
  return plain || progress <= 0 ? 1 : progress;
};

/** When the player's own [part] comes in: over the mini player's copy, or alone. */
const fadeOf = (part: MorphPart): readonly [number, number] => {
  "worklet";
  if (part === "title" || part === "artist") return FADES.lines;
  if (part === "cover" || part === "play" || part === "next") return FADES.glyphs;
  return FADES.sides;
};

/** The player's own copy of a part: on its way to its place, and taking over in it. */
function usePartStyle(part: MorphPart) {
  const still = useReducedMotion();
  return useAnimatedStyle(() => {
    const progress = drawnProgress(
      sheetOffset.get(),
      sheetHeight.get(),
      still || pill.get().width <= 0,
    );
    const from = miniSpots.get();
    const to = playerSpots.get();
    const box = pill.get();
    const top = pillTop.get();
    if (progress >= 1) return { opacity: 1, transform: transformOf(AT_REST) };
    const place = placePart(part, progress, { ...box, y: top }, from, to);
    const start = from[part];
    const end = to[part];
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
    const progress = drawnProgress(
      sheetOffset.get(),
      sheetHeight.get(),
      still || pill.get().width <= 0,
    );
    const from = miniSpots.get();
    const to = playerSpots.get();
    const box = pill.get();
    const top = pillTop.get();
    const draws = playerDraws.get();
    const start = from[part];
    if (progress >= 1 || start === undefined)
      return { opacity: 0, transform: transformOf(AT_REST) };
    const control = part === "play" || part === "next";
    const place = placePart(part, progress, { ...box, y: top }, from, to);
    if (place === undefined || !(control ? draws.controls : draws.credits))
      return {
        opacity: 1 - stretch(progress, FADES.leaving[0], FADES.leaving[1]),
        transform: transformOf({ translateX: box.x, translateY: top, scale: 1 }),
      };
    const fade = fadeOf(part);
    // It leaves once the player's own is all there under it, so neither end shows through.
    const gone = stretch(progress, fade[1], fade[1] + (fade[1] - fade[0]) / 2);
    return { opacity: 1 - gone, transform: transformOf(moveTo(start, place, place.scale)) };
  });
}

/**
 * What keeps a long line of the mini player's copy off Play: a clip as wide as the line that
 * steps back by what is cut, and its text that steps forward by as much.
 */
export function useLineCut(part: "title" | "artist") {
  const still = useReducedMotion();
  const cutNow = (offset: number, height: number, from: Spots, to: Spots, box: Rect): number => {
    "worklet";
    const progress = drawnProgress(offset, height, still || box.width <= 0);
    const line = placePart(part, progress, box, from, to);
    const play = placePart("play", progress, box, from, to);
    const spot = from[part];
    if (progress >= 1 || line === undefined || play === undefined || spot === undefined) return 0;
    return lineCut(spot, line, play, play.scale * (from.play?.size ?? 0));
  };
  const clip = useAnimatedStyle(() => {
    const box = { ...pill.get(), y: pillTop.get() };
    const cut = cutNow(
      sheetOffset.get(),
      sheetHeight.get(),
      miniSpots.get(),
      playerSpots.get(),
      box,
    );
    return { transform: [{ translateX: -cut }] };
  });
  const text = useAnimatedStyle(() => {
    const box = { ...pill.get(), y: pillTop.get() };
    const cut = cutNow(
      sheetOffset.get(),
      sheetHeight.get(),
      miniSpots.get(),
      playerSpots.get(),
      box,
    );
    return { transform: [{ translateX: cut }] };
  });
  return { clip, text };
}

/** The player's cover's corner, [size] a side, from the thumbnail's to its own. */
export function useCoverCorner(size: number) {
  const still = useReducedMotion();
  const own = largeCoverRadius(size);
  return useAnimatedStyle(() => {
    const progress = drawnProgress(
      sheetOffset.get(),
      sheetHeight.get(),
      still || pill.get().width <= 0,
    );
    const from = miniSpots.get();
    const to = playerSpots.get();
    const box = pill.get();
    const place = placePart("cover", progress, box, from, to);
    if (progress >= 1 || place === undefined) return { borderRadius: own };
    const scale = (place.scale * (from.cover?.size ?? 0)) / (to.cover?.size ?? 1);
    return { borderRadius: coverCorner(progress, ART_RADIUS, own, scale) };
  });
}

type ViewProps = Omit<ComponentProps<typeof Animated.View>, "ref" | "children"> & {
  readonly children?: ReactNode;
};

/** A part of the player that comes from the mini player. */
export function MorphingPart({
  part,
  style,
  onLayout,
  ...props
}: ViewProps & { readonly part: MorphPart }) {
  const view = useRef<ElementRef<typeof View>>(null);
  const moving = usePartStyle(part);
  useLayoutEffect(() => {
    playerViews.set(part, view);
    return () => {
      if (playerViews.get(part) === view) playerViews.delete(part);
    };
  }, [part]);
  return (
    <Animated.View
      {...props}
      ref={view}
      collapsable={false}
      style={[style, moving]}
      onLayout={(event) => {
        measurePlayer();
        if (typeof onLayout === "function") onLayout(event);
      }}
    />
  );
}

/**
 * What only Now Playing has, as it fades in: with the credits (the album, the star), at the foot
 * (the scrubber, the slots), each rising to its place, or a whole screen, which stays in it.
 */
export function ArrivingPart({
  when,
  style,
  ...props
}: ViewProps & { readonly when: "credits" | "foot" | "screen" }) {
  const still = useReducedMotion();
  const [from, to] = FADES[when];
  const fade = useAnimatedStyle(() => {
    const progress = drawnProgress(
      sheetOffset.get(),
      sheetHeight.get(),
      still || pill.get().width <= 0,
    );
    const start = miniSpots.get().title?.top;
    const end = playerSpots.get().title?.top;
    const top = pillTop.get();
    const credits =
      start === undefined || end === undefined ? 0 : creditsDrop(progress, top + start, end);
    const below = when === "credits" ? credits : when === "foot" ? footDrop(progress) : 0;
    return { opacity: stretch(progress, from, to), transform: [{ translateY: below }] };
  });
  return <Animated.View {...props} style={[style, fade]} />;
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
    const progress = drawnProgress(
      sheetOffset.get(),
      sheetHeight.get(),
      still || pill.get().width <= 0,
    );
    // Under the whole ground there is nothing to draw.
    return {
      opacity: progress >= 1 ? 0 : stretch(progress, FADES.surface[0], FADES.surface[1]),
    };
  });
  const ground = useAnimatedStyle(() => {
    const progress = drawnProgress(
      sheetOffset.get(),
      sheetHeight.get(),
      still || pill.get().width <= 0,
    );
    const box = morphContainer(progress, { ...pill.get(), y: pillTop.get() }, width, height);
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
 * The hairline around the container, gone as it opens. The container is two clips, so this is two
 * window-sized outlines: one shows the top edge down to where the pill's corners end, the other
 * the rest. [bottom] is the lower clip's style, which the lower outline moves with.
 */
export function ContainerHairline({
  bottom,
}: {
  bottom: ComponentProps<typeof Animated.View>["style"];
}) {
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  const color = useThemeColor("foreground");
  const shown = useAnimatedStyle(() => ({
    opacity:
      still || pill.get().width <= 0
        ? 0
        : HAIRLINE * (1 - morphProgress(sheetOffset.get(), sheetHeight.get())),
  }));
  // Both follow the pill's size alone, so no frame of the motion lays anything out.
  const upper = useAnimatedStyle(() => ({ height: cornersEnd(pill.get(), width) }));
  const lower = useAnimatedStyle(() => ({ top: cornersEnd(pill.get(), width) }));
  const lowerLine = useAnimatedStyle(() => ({ top: -cornersEnd(pill.get(), width) }));
  const corner = useAnimatedStyle(() => ({
    borderRadius: containerAt(
      sheetOffset.get(),
      sheetHeight.get(),
      width,
      pill.get(),
      pillTop.get(),
      still,
    ).radius,
  }));
  const line = {
    position: "absolute",
    left: 0,
    right: 0,
    height,
    borderWidth: 1,
    borderColor: color,
  } as const;
  const strip = { position: "absolute", left: 0, right: 0, overflow: "hidden" } as const;
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, shown]}>
      <Animated.View style={[strip, { top: 0 }, upper]}>
        <Animated.View style={[line, { top: 0 }, corner]} />
      </Animated.View>
      <Animated.View style={[strip, { bottom: 0 }, lower]}>
        <Animated.View style={[line, lowerLine, bottom]} />
      </Animated.View>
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
    const progress = drawnProgress(
      sheetOffset.get(),
      sheetHeight.get(),
      still || pill.get().width <= 0,
    );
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
