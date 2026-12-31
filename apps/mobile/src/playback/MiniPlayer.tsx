import { easeOutExpo } from "@/motion/easeOutExpo";
import { LiquidSwap } from "@/motion/Liquid";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { countInteraction } from "@/lib/interactionCounts";
import { useOwnRenderCost } from "@/lib/renderCost";
import { networkSignalHoldsUp, MOTION_MS } from "@wave/core";
import { useLocalisation } from "@/localisation/localisation";
import IconPlayerPauseFilled from "@tabler/icons-react-native/IconPlayerPauseFilled";
import IconPlayerPlayFilled from "@tabler/icons-react-native/IconPlayerPlayFilled";
import IconPlayerTrackNextFilled from "@tabler/icons-react-native/IconPlayerTrackNextFilled";
import {
  fullRadius,
  playerTouchAllowed,
  resolveSkipSwipe,
  RETURN_SPRINGS,
  type SkipDirection,
} from "@wave/core";
import { useIsFocused } from "expo-router";
import * as Haptics from "expo-haptics";
import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type RefObject,
} from "react";
import { View, useWindowDimensions } from "react-native";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  LayoutAnimationConfig,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { Artwork } from "@/catalog/Artwork";
import { CELL, grid } from "@/catalog/grid";
import { useMiniPlayerHeight, useOverTabBar, useTabBarTop } from "@/chrome/chrome";
import { ChromeGlass } from "@/chrome/ChromeGlass";
import { OnFloatingChrome } from "@/chrome/onFloatingChrome";
import { PlayerRoomRelease } from "@/chrome/playerRoom";
import { IconButton } from "@/components/IconButton";
import { Text } from "@/components/Text";
import { NativeWaveGhost } from "@/glass/waveGlass";
import { useThemeColor } from "@/theme/useThemeColor";
import { useBounceSpring } from "@/motion/bounce";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { MotionSwap } from "@/motion/MotionSwap";
import { Press } from "@/motion/Press";
import { menuTouchOwnership, observeMenuTouchOwnership } from "@/motion/heldTouch";
import {
  useNowPlayingShown,
  beginNowPlayingDrag,
  beginNowPlayingDragOnUi,
  endNowPlayingDrag,
  endNowPlayingDragOnUi,
  pressFollowsUiTap,
  sheetHeight,
  sheetOffset,
  tapOpenNowPlayingOnUi,
} from "@/nowPlaying/sheet";
import {
  measureMiniPart,
  miniContentsOpacity,
  placeMiniPlayer,
  sheetTravel,
} from "@/nowPlaying/playerMorph";
import type { Rect } from "@/nowPlaying/playerMorphGeometry";
import { windowRelativePillTop } from "@/nowPlaying/playerMorphGeometry";
import { UI_TAP_FACE, useUiTap } from "@/nowPlaying/uiTap";
import { useLongPressDelayMs } from "@/settings/longPressDelay";

import { skipToNext, skipToPrevious, togglePlayPause } from "./actions";
import { PlayPauseGlyph } from "./PlayPauseGlyph";
import { useYtMusicEnabled } from "@/settings/ytMusic";
import { useMiniPlayerArrival } from "./miniPlayerArrival";
import { HELD_UP_SATURATION, keepsLast, miniCover, miniLines } from "./miniPlayerSong";
import { MINI_ART, MINI_ART_INSET, ART_RADIUS, MINI_END, MINI_PLAY } from "./miniPlayerShape";
import { openingPillId } from "./openingPill";
import { useAwaitedSong, useOpeningSong } from "./openingSong";
import { swipeCarries, swipeCarriesFor } from "./miniPlayerSwipe";
import { subscribeQueueAndTracks } from "./playingThumbnail";
import { playbackState, type PlaybackState } from "./Player";
import { useNetworkSignal } from "./networkSignal";
import { holdPlayingActions } from "./holdPlayingActions";
import { useRenderCount } from "@/perf/perf";

/** The ghost wave's box along the pill's bottom edge, inside it (Core's MINI_GHOST_WAVE: 2 × 1.5 + 1.5). */
const GHOST_HEIGHT = 4.5;
/** How far the ghost wave sits above the pill's bottom edge. */
const GHOST_INSET = CELL / 2;

/** Horizontal travel before the drag takes over from a tap, in dp. */
const DRAG_SLOP = CELL * 1.5;

const skip = (direction: SkipDirection): Promise<void> =>
  direction === "next" ? skipToNext() : skipToPrevious();

// Separate selectors, so position ticks don't re-render the mini player.
const usePlaybackField = <K extends "item" | "playWhenReady">(key: K) =>
  useSyncExternalStore(playbackState.subscribe, () => playbackState.get()[key]);

type Props = {
  /** `nativeID` of the view behind the mini player, for the glass. */
  backdropId: string;
  /**
   * Opens Now Playing, for a press the UI thread didn't take first (a screen reader's): a tap
   * opens it from the UI thread (#1604).
   */
  onOpen: () => void;
};

/**
 * The floating glass mini player: artwork, title and artist, play/pause and
 * next. Swipe it left for the next track and right for the previous one; tap
 * it for Now Playing, swipe it up for Now Playing too. A long press opens the
 * playing song's action card, floating beside the pill; holding play/pause
 * opens it too (#1627). It floats above the tab bar, or above the system inset on screens without one. Memoized: the layouts holding it render on
 * navigation, and it needn't (pass a stable `onOpen`). A song change, play or pause renders only
 * the song's part (`MiniPlayerSong`); the pill's glass, frame and gestures stay as they were.
 */
export const MiniPlayer = memo(function MiniPlayer({ backdropId, onOpen }: Props) {
  useRenderCount("MiniPlayer");
  // Its own render only: what renders after it in the same commit (the closed Now Playing
  // following the song, a theme change's screens) isn't the mini player's (#1533).
  const renderEnd = useOwnRenderCost("MiniPlayer");
  // Whether a song is loaded, not which: a song change renders `MiniPlayerSong` alone.
  const song = useOpeningSong();
  const shown = song === "loaded";
  const { signal } = useNetworkSignal();
  const heldUp = networkSignalHoldsUp(signal);
  const accent = useThemeColor("accent");
  const ground = useThemeColor("background");
  const surface = useThemeColor("surface");
  const bottom = useTabBarTop();
  const overTabBar = useOverTabBar();
  const { height: windowHeight } = useWindowDimensions();
  const height = useMiniPlayerHeight();
  const radius = fullRadius(height);
  const reduceMotion = useReducedMotion();
  // A swipe let go short springs back as far past rest as the Bounce amount says.
  const spring = useBounceSpring(RETURN_SPRINGS.miniPlayer);
  // The pill, which the song's card (on a long press) floats beside and highlights.
  const pill = useRef<ComponentRef<typeof View>>(null);

  const focused = useIsFocused();
  const covered = useNowPlayingShown();
  const active = focused && !covered && !reduceMotion;
  const { present, style: arrival } = useMiniPlayerArrival({
    loaded: shown,
    awaited: song === "awaited",
    active,
    height,
  });

  // Now Playing grows out of the pill of the screen in sight, and goes back into it (#3267).
  const place = useRef<Rect | null>(null);
  const inSight = focused && shown;
  useLayoutEffect(() => {
    if (!inSight) return;
    placeMiniPlayer(place, place.current);
    return () => placeMiniPlayer(place, null);
  }, [inSight, place]);
  // Window and safe-area changes move the bottom-anchored pill without changing its owner.
  useLayoutEffect(() => {
    if (!inSight) return;
    const current = place.current;
    if (current === null) return;
    const anchor = {
      ...current,
      y: windowRelativePillTop(windowHeight, bottom, current.height),
    };
    place.current = anchor;
    placeMiniPlayer(place, anchor);
  }, [inSight, place, bottom, windowHeight]);

  const width = useSharedValue(1);
  const widthRef = useRef(1);
  const offset = useSharedValue(0);
  const ownership = useSharedValue(menuTouchOwnership.get());
  const pansEnabled = useSharedValue(!menuTouchOwnership.get().held);
  const skipRevision = useSharedValue(-1);
  const openRevision = useSharedValue(-1);
  const openFrom = useSharedValue(0);

  useEffect(
    () =>
      observeMenuTouchOwnership((owner) => {
        // Disable the native recognizers before an anchor/song read can finish.
        // Revision checks also reject UI/RN callbacks already in flight.
        ownership.set(owner);
        pansEnabled.set(!owner.held);
        if (owner.held) {
          offset.set(0);
          endNowPlayingDrag(0, 0);
        }
      }),
    [ownership, pansEnabled, offset],
  );

  const finish = (revision: number, translationX: number, velocityX: number, canceled: boolean) => {
    if (!menuTouchOwnership.allows(revision)) return;
    const direction = canceled
      ? null
      : resolveSkipSwipe({ translationX, velocityX, width: widthRef.current });
    if (direction === null) {
      if (!canceled) countInteraction("swipe");
      offset.set(withSpring(0, spring));
      return;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    swipeCarriesFor(MOTION_MS.skipOut + MOTION_MS.skipIn);
    void skip(direction);
    if (reduceMotion) {
      offset.set(0);
      return;
    }
    // The old track leaves the way it was pushed and the new one slides in behind it.
    const out = direction === "next" ? -widthRef.current : widthRef.current;
    offset.set(
      withSequence(
        withTiming(out, { duration: MOTION_MS.skipOut, easing: easeOutExpo }),
        withTiming(-out / 3, { duration: 0 }),
        withTiming(0, { duration: MOTION_MS.skipIn, easing: easeOutExpo }),
      ),
    );
  };

  const pan = usePanGesture({
    enabled: pansEnabled,
    activeOffsetX: [-DRAG_SLOP, DRAG_SLOP],
    failOffsetY: [-DRAG_SLOP, DRAG_SLOP],
    onBegin: () => {
      "worklet";
      const owner = ownership.get();
      skipRevision.set(owner.held ? -1 : owner.revision);
    },
    onUpdate: (event) => {
      "worklet";
      if (!playerTouchAllowed(ownership.get(), skipRevision.get())) return;
      offset.set(event.translationX);
    },
    onDeactivate: (event) => {
      "worklet";
      const revision = skipRevision.get();
      if (!playerTouchAllowed(ownership.get(), revision)) return;
      scheduleOnRN(finish, revision, event.translationX, event.velocityX, event.canceled);
    },
  });

  // Swiping up pulls Now Playing out of the mini player, following the finger.
  const openPan = usePanGesture({
    enabled: pansEnabled,
    activeOffsetY: [-DRAG_SLOP, 1_000_000],
    failOffsetX: [-DRAG_SLOP, DRAG_SLOP],
    onBegin: () => {
      "worklet";
      const owner = ownership.get();
      openRevision.set(owner.held ? -1 : owner.revision);
    },
    onActivate: () => {
      "worklet";
      const revision = openRevision.get();
      if (!playerTouchAllowed(ownership.get(), revision)) return;
      // Caught while it still goes back into the pill, the sheet leaves from where it is.
      openFrom.set(Math.min(sheetOffset.get(), sheetHeight.get()));
      const start = beginNowPlayingDragOnUi();
      // Refused: the player is opening from an earlier touch, and this one is over.
      if (start === null) {
        openRevision.set(-1);
        return;
      }
      // JS checks the menus' claim again: this copy of it can lag (#1604).
      scheduleOnRN(beginNowPlayingDrag, revision, start);
    },
    onUpdate: (event) => {
      "worklet";
      if (!playerTouchAllowed(ownership.get(), openRevision.get())) return;
      const height = sheetHeight.get();
      const offset = openFrom.get() + sheetTravel(event.translationY, reduceMotion);
      sheetOffset.set(Math.min(height, Math.max(0, offset)));
    },
    onDeactivate: (event) => {
      "worklet";
      const revision = openRevision.get();
      if (!playerTouchAllowed(ownership.get(), revision)) return;
      // The settle spring starts here, on the UI thread; JS follows (#1604).
      endNowPlayingDragOnUi(
        event.canceled
          ? 0
          : openFrom.get() - sheetHeight.get() + sheetTravel(event.translationY, reduceMotion),
        event.canceled ? 0 : sheetTravel(event.velocityY, reduceMotion),
        revision,
      );
    },
  });

  const contentStyle = useAnimatedStyle(() => ({
    opacity:
      (1 - Math.min(1, Math.abs(offset.get()) / width.get()) * 0.8) *
      miniContentsOpacity(sheetOffset.get(), sheetHeight.get(), reduceMotion),
    transform: [{ translateX: offset.get() }],
  }));

  if (!present) return <PlayerRoomRelease />;

  return (
    <>
      <OnFloatingChrome value>
        <GestureDetector gesture={openPan}>
          <Animated.View
            pointerEvents={shown ? "box-none" : "none"}
            importantForAccessibility={shown ? "auto" : "no-hide-descendants"}
            className="absolute"
            ref={pill}
            // Only in sight: the splash's logo becomes this pill as Wave opens (#3325).
            nativeID={active ? openingPillId(ground, surface) : undefined}
            style={[{ left: grid.margin, right: grid.margin, bottom, height }, arrival]}
            onLayout={(event) => {
              const { layout } = event.nativeEvent;
              // On a phone the detector takes over the pill's origin, so its layout is at 0, 0 (#3296).
              place.current = {
                x: grid.margin,
                y: windowRelativePillTop(windowHeight, bottom, layout.height),
                width: layout.width,
                height: layout.height,
              };
              if (inSight) placeMiniPlayer(place, place.current);
              const measured = Math.max(1, layout.width);
              widthRef.current = measured;
              width.set(measured);
            }}
          >
            <ChromeGlass backdropId={backdropId} cornerRadius={radius} lowest={!overTabBar} />
            <View className="flex-1 overflow-hidden" style={{ borderRadius: radius }}>
              <GestureDetector gesture={pan}>
                <Animated.View className="flex-1 flex-row items-center" style={contentStyle}>
                  <MiniPlayerSong
                    onOpen={onOpen}
                    pill={pill}
                    radius={radius}
                    heldUp={heldUp}
                    active={active}
                    tapEnabled={pansEnabled}
                  />
                </Animated.View>
              </GestureDetector>
              <LayoutAnimationConfig skipEntering>
                {heldUp && (
                  <Animated.View
                    pointerEvents="none"
                    className="absolute inset-0"
                    entering={active ? enterContent : undefined}
                    exiting={active ? leaveContent : undefined}
                  >
                    {/* Inside the pill and on the RenderThread, clear of the glass (#93). */}
                    <NativeWaveGhost
                      pointerEvents="none"
                      importantForAccessibility="no-hide-descendants"
                      accessibilityElementsHidden
                      color={accent}
                      period={signal}
                      animating={active}
                      style={{
                        position: "absolute",
                        left: 0,
                        right: 0,
                        bottom: GHOST_INSET,
                        height: GHOST_HEIGHT,
                      }}
                    />
                  </Animated.View>
                )}
              </LayoutAnimationConfig>
            </View>
          </Animated.View>
        </GestureDetector>
      </OnFloatingChrome>
      {renderEnd}
    </>
  );
});

type SongProps = {
  /** Opens Now Playing. */
  onOpen: () => void;
  /** The pill, which the song's card (on a long press) floats beside and highlights. */
  pill: RefObject<ComponentRef<typeof View> | null>;
  /** The pill's corner radius, which that highlight follows. */
  radius: number;
  /** Whether the network holds the song up: its thumbnail loses its colour. */
  heldUp: boolean;
  active: boolean;
  /** Off while a long-press menu owns the touch. */
  tapEnabled: SharedValue<boolean>;
};

/** What the song's part draws. */
type ShownSong = {
  readonly item: Pick<NonNullable<PlaybackState["item"]>, "id" | "title" | "artist">;
  readonly cover: string | undefined;
  readonly playing: boolean;
  readonly notice: string | null;
};

/** A tap on the song opens Now Playing from the UI thread, before JS hears the press (#1604). */
const tapOpen = (): void => {
  "worklet";
  tapOpenNowPlayingOnUi();
};

/**
 * The playing song's part of the mini player: its cover, title and artist (or why it stopped),
 * which open Now Playing, and the play/pause and next buttons. The only part a song change,
 * play or pause renders (#1533).
 */
const MiniPlayerSong = memo(function MiniPlayerSong({
  onOpen,
  pill,
  radius,
  heldUp,
  active,
  tapEnabled,
}: SongProps) {
  const { strings } = useLocalisation();
  const longPressMs = useLongPressDelayMs();
  const tap = useUiTap({ enabled: tapEnabled, longPressMs, slop: DRAG_SLOP, onTap: tapOpen });
  useRenderCount("MiniPlayerSong");
  // Its own name, so a song change's span isn't read as the whole pill's.
  const renderEnd = useOwnRenderCost("MiniPlayerSong");
  const loaded = usePlaybackField("item");
  const artAnchor = useRef<ComponentRef<typeof View>>(null);
  const creditsAnchor = useRef<ComponentRef<typeof View>>(null);
  const transportAnchor = useRef<ComponentRef<typeof View>>(null);
  const enabled = useYtMusicEnabled();
  const cover = useSyncExternalStore(subscribeQueueAndTracks, () => miniCover(loaded, enabled));
  const plays = usePlaybackField("playWhenReady");
  const trouble = useSyncExternalStore(
    playbackState.subscribe,
    () => miniLines(playbackState.get(), strings).notice,
  );
  const saturation = useSharedValue(heldUp ? HELD_UP_SATURATION : 1);
  const previous = useRef(heldUp);
  useLayoutEffect(() => {
    const target = heldUp ? HELD_UP_SATURATION : 1;
    saturation.set(
      active && heldUp !== previous.current
        ? withTiming(target, timingConfig(motionDuration(MOTION_MS.tabSwitch)))
        : target,
    );
    previous.current = heldUp;
  }, [active, heldUp, saturation]);
  const thumbnail = useAnimatedStyle(() => ({
    filter: saturation.get() === 1 ? [] : [{ saturate: saturation.get() }],
  }));
  // The pill sinks away with the song it had.
  const [lastSong] = useState(() => keepsLast<ShownSong>());
  // Until its queue is back, the song Wave was left on: the loaded one takes its place unseen.
  const awaited = useAwaitedSong();
  const song = lastSong(
    loaded !== null
      ? { item: loaded, cover, playing: plays, notice: trouble }
      : awaited && {
          item: awaited,
          cover: awaited.cover ?? undefined,
          playing: false,
          notice: null,
        },
  );
  if (song === null) return null;
  const { item, playing, notice } = song;
  const title = item.title ?? strings.playbackText.unknownTitle;
  const subtitle = notice ?? item.artist ?? strings.playbackText.unknownArtist;

  return (
    <>
      <GestureDetector gesture={tap}>
        <Press
          {...UI_TAP_FACE}
          accessibilityRole="button"
          accessibilityLabel={strings.playbackText.nowPlayingValueValue(title, subtitle)}
          accessibilityHint={strings.playbackText.opensNowPlaying}
          accessibilityActions={[
            { name: "next", label: strings.playbackText.nextTrack },
            { name: "previous", label: strings.playbackText.previousTrack },
          ]}
          onAccessibilityAction={(event) =>
            skip(event.nativeEvent.actionName === "next" ? "next" : "previous")
          }
          onPress={(event) => {
            if (!pressFollowsUiTap("miniPlayer", event.nativeEvent.timestamp)) onOpen();
          }}
          onLongPress={holdPlayingActions}
          highlightAs={{ view: pill, radius }}
          haptic="selection"
          depth={0.015}
          className="flex-1 flex-row items-center self-stretch"
          style={{ gap: CELL * 1.5, paddingLeft: MINI_ART_INSET }}
        >
          {/* Held up by the network, the thumbnail loses its colour, at its full size. */}
          <Animated.View
            ref={artAnchor}
            collapsable={false}
            style={thumbnail}
            onLayout={() => measureMiniPart("art", artAnchor, pill)}
          >
            <LiquidSwap identity={String(item.id)} disabled={!active} subtle>
              <Artwork uri={song.cover} size={MINI_ART} radius={ART_RADIUS} />
            </LiquidSwap>
          </Animated.View>
          <View
            ref={creditsAnchor}
            collapsable={false}
            className="flex-1"
            onLayout={() => measureMiniPart("credits", creditsAnchor, pill)}
          >
            <MiniPlayerLines title={title} subtitle={subtitle} active={active} />
          </View>
        </Press>
      </GestureDetector>
      <View
        ref={transportAnchor}
        collapsable={false}
        className="flex-row"
        style={{ paddingRight: MINI_END }}
        onLayout={() => measureMiniPart("transport", transportAnchor, pill)}
      >
        <IconButton
          icon={playing ? IconPlayerPauseFilled : IconPlayerPlayFilled}
          label={
            playing ? strings.playbackText.pauseValue(title) : strings.playbackText.playValue(title)
          }
          onPress={togglePlayPause}
          // The same card as holding the song: anchored to the pill and highlighted with it.
          onLongPress={holdPlayingActions}
          highlightAs={{ view: pill, radius }}
        >
          {(color) => <PlayPauseGlyph playing={playing} size={MINI_PLAY} color={color} />}
        </IconButton>
        <NextButton />
      </View>
      {renderEnd}
    </>
  );
});

/** The title and artist: they fade to the next song's, unless a swipe carries them there. */
function MiniPlayerLines({
  title,
  subtitle,
  active,
}: {
  title: string;
  subtitle: string;
  active: boolean;
}) {
  const lines = `${title}\n${subtitle}`;
  const [turn, setTurn] = useState({ lines, owner: 0 });
  // Lines of another owner show at once.
  if (turn.lines !== lines)
    setTurn({ lines, owner: active && !swipeCarries() ? turn.owner : turn.owner + 1 });
  return (
    <>
      <MotionSwap swapKey={title} owner={turn.owner} wraps>
        <Text verbatim numberOfLines={1} variant="body" weight={500}>
          {title}
        </Text>
      </MotionSwap>
      <MotionSwap swapKey={subtitle} owner={turn.owner} wraps>
        <Text numberOfLines={1} variant="body" tone="secondary">
          {subtitle}
        </Text>
      </MotionSwap>
    </>
  );
}

/** Next track, the same for every song: a song change leaves it as it was. */
const NextButton = memo(function NextButton() {
  const { strings } = useLocalisation();
  return (
    <IconButton
      icon={IconPlayerTrackNextFilled}
      label={strings.playbackText.nextTrack}
      onPress={skipToNext}
    />
  );
});
