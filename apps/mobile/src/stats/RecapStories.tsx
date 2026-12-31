import IconChevronLeft from "@tabler/icons-react-native/IconChevronLeft";
import IconChevronRight from "@tabler/icons-react-native/IconChevronRight";
import IconMaximize from "@tabler/icons-react-native/IconMaximize";
import IconShare3 from "@tabler/icons-react-native/IconShare3";
import IconVolume from "@tabler/icons-react-native/IconVolume";
import IconVolumeOff from "@tabler/icons-react-native/IconVolumeOff";
import IconX from "@tabler/icons-react-native/IconX";
import { TONES, recapTitle } from "@wave/core";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Platform, View } from "react-native";
import Animated, {
  LayoutAnimationConfig,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, grid } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { PlainText } from "@/components/Text";
import { titleLine } from "@/components/textVariants";
import { useLocalisation } from "@/localisation/localisation";
import { Arrival } from "@/motion/Arrival";
import { MotionSwap } from "@/motion/MotionSwap";
import { FlightEnd, useFlightLanded, useFlightProgress } from "@/motion/FlightLayer";
import { FlightStage } from "@/motion/flightScene";
import { LiquidPager } from "@/motion/Liquid";
import { Press } from "@/motion/Press";
import { useDrawnTextSizes } from "@/native/drawnTextSizes";
import { addScreenBackHandler } from "@/overlay/back";
import { SharePreviewLayer } from "@/share/SharePreviewLayer";
import { useThemeColor } from "@/theme/useThemeColor";

import { posterPages, posterRail, sharedPageIndex } from "./posterRail";
import { POSTER_PART } from "./recapFlight";
import { RECAP_LANDS_AT } from "./recapPath";
import { useRecapPosterTint } from "./recapFields";
import {
  CoverGrowing,
  PageMarker,
  useViewerArea,
  ViewerChrome,
  ViewerControl,
  type GrownCover,
} from "./recapViewerMotion";
import { useRecapMusic } from "./recapMusic";
import { RecapPoster } from "./RecapPoster";
import { RecapSharePreview } from "./RecapShare";
import type { LoadedRecap } from "./Stats";
import { useStationBoard } from "./StationBoard";
import { useRecapTaste } from "./taste";

/** The poster of the strongest hour. */
const HOUR_POSTER = 3;

/** The first poster, unseen until the card that grows into its place covers it whole. */
function LandingPoster({ flight, children }: { flight: string; children: ReactNode }) {
  const progress = useFlightProgress(flight, 1, true);
  const shows = useAnimatedStyle(() => ({ opacity: progress.get() < RECAP_LANDS_AT ? 0 : 1 }));
  return (
    <View>
      <View className="absolute inset-0">
        <FlightEnd flight={flight} part={POSTER_PART} stays style={{ flex: 1 }} />
      </View>
      <Animated.View style={shows}>{children}</Animated.View>
    </View>
  );
}

/** The selected poster can move along the rail as the all-time release years arrive. */
export function RecapStories({
  recap,
  onClose,
  flight = "",
}: {
  recap: LoadedRecap | null | undefined;
  onClose: () => void;
  /** The flight that brought Home's card (`stats/recapFlight.tsx`). */
  flight?: string;
}) {
  const { strings } = useLocalisation();
  const copy = strings.recap;
  const insets = useSafeAreaInsets();
  const [poster, setPoster] = useState(0);
  const centred = useSharedValue(0);
  const board = useStationBoard(poster === HOUR_POSTER);
  const [fullscreen, setFullscreen] = useState(false);
  const [cover, setCover] = useState<GrownCover | null>(null);
  const coverGone = useCallback(() => setCover(null), []);
  const expandCover = useCallback((draw: GrownCover["draw"], from: GrownCover["from"]) => {
    setCover({ draw, from, edge: from?.size, open: true });
    setFullscreen(true);
  }, []);
  const leaveFullscreen = useCallback(() => {
    setCover((now) => now && { ...now, open: false });
    setFullscreen(false);
  }, []);
  const [sharedPoster, setSharedPoster] = useState<number | null>(null);
  const sharing = sharedPoster !== null;
  // The card grows over the first poster alone: the others, and the music, come once it has landed.
  const landed = useFlightLanded(flight);
  const music = useRecapMusic(landed ? recap : undefined, sharing);
  const scroll = useRef<Animated.ScrollView>(null);
  const sizes = useDrawnTextSizes();
  const ink = useThemeColor("on-recap");
  const backdrop = TONES[11];
  const taste = useRecapTaste();
  const hasAge = taste?.age != null;
  const pages = useMemo(
    () => posterPages(recap?.slides.map((slide) => slide.kind) ?? [], hasAge),
    [recap?.slides, hasAge],
  );
  const index = sharedPageIndex(pages, sharedPoster ?? poster);
  const selected = pages[index]!;
  const tint = useRecapPosterTint(selected).ink;
  const { area, view, moved, onLayout } = useViewerArea(fullscreen, pages.length);
  const titles = recap?.period.kind === "month" ? copy.monthlyPosterTitles : copy.posterTitles;
  const rail = useMemo(
    () => posterRail(area.width, area.height, pages.length),
    [area.width, area.height, pages.length],
  );
  const indexAt = rail.indexAt;
  const onScroll = useAnimatedScrollHandler(
    (event) => {
      if (sharing) return;
      const id = pages[indexAt(event.contentOffset.x)];
      if (id === undefined || centred.get() === id) return;
      centred.set(id);
      scheduleOnRN(setPoster, id);
    },
    [sharing, pages, indexAt, centred],
  );
  // Web snaps to the start of each child. Android snaps by viewport and
  // needs the inset around the liquid layer to limit the transition texture.
  const inset = Platform.OS === "web" ? 0 : rail.inset;
  const go = (page: number) => {
    if (page < 0 || page >= pages.length) return;
    scroll.current?.scrollTo({ x: page * rail.interval, animated: false });
  };
  // LiquidPager draws its two neighbours directly. Keep the six possible slots
  // as native children, omitting cards with no listening data.
  const posterAt = (page: number) => {
    const id = pages[page];
    if (!recap || id === undefined) return null;
    const place = { width: rail.interval - 2 * inset, height: area.height };
    if (page > 0 && !landed) return <View key={id} collapsable={false} style={place} />;
    const drawn = (
      <RecapPoster
        recap={recap}
        taste={id === 4 ? taste : undefined}
        index={id}
        width={rail.width}
        onExpandCover={fullscreen ? undefined : expandCover}
        board={id === HOUR_POSTER ? board : undefined}
      />
    );
    return (
      <Press
        key={id}
        motion="none"
        hitSlop={inset}
        collapsable={false}
        className="items-center justify-center"
        style={place}
        importantForAccessibility={index === page ? "auto" : "no-hide-descendants"}
        accessible={fullscreen}
        accessibilityRole={fullscreen ? "button" : "none"}
        accessibilityLabel={fullscreen ? copy.exitFullscreen : copy.fullscreen}
        onPress={() => (fullscreen ? leaveFullscreen() : setFullscreen(true))}
      >
        {id === 0 && flight !== "" ? <LandingPoster flight={flight}>{drawn}</LandingPoster> : drawn}
      </Press>
    );
  };
  const closeShare = () => {
    centred.set(selected);
    setPoster(selected);
    go(index);
    setSharedPoster(null);
  };

  useEffect(() => {
    if (!fullscreen) return;
    return addScreenBackHandler(() => {
      leaveFullscreen();
      return true;
    });
  }, [fullscreen, leaveFullscreen]);
  const song = music.song;

  return (
    <View className="flex-1" style={{ backgroundColor: backdrop }}>
      {/* With the poster, whose place the card needs, and not before it. */}
      {recap && rail.width > 0 && <FlightStage flight={flight} />}
      <Stack.Screen options={{ navigationBarHidden: fullscreen }} />
      <StatusBar style="light" hidden={fullscreen} />
      <View
        className="flex-1"
        importantForAccessibility={sharing ? "no-hide-descendants" : "auto"}
        style={
          fullscreen ? undefined : { paddingTop: insets.top, paddingBottom: insets.bottom + CELL }
        }
      >
        <LayoutAnimationConfig skipEntering>
          {!fullscreen && (
            <ViewerChrome>
              <View className="flex-row items-center" style={{ paddingHorizontal: CELL }}>
                <IconButton label={copy.close} icon={IconX} ink={ink} onPress={onClose} />
                <View className="flex-1">
                  <MotionSwap
                    swapKey={song === null ? "recap" : `${song.title}\n${song.artist}`}
                    align="center"
                  >
                    <PlainText
                      numberOfLines={1}
                      className="text-center font-sans text-footnote font-bold text-on-recap"
                    >
                      {song === null ? (
                        recap ? (
                          recapTitle(recap.period, strings)
                        ) : (
                          copy.recap
                        )
                      ) : (
                        <>
                          {song.title}
                          <PlainText className="font-sans font-medium text-on-recap/70">{` · ${song.artist}`}</PlainText>
                        </>
                      )}
                    </PlainText>
                  </MotionSwap>
                </View>
                <View style={{ width: 48 }} />
              </View>
            </ViewerChrome>
          )}
        </LayoutAnimationConfig>
        <Arrival style={{ flex: 1 }}>
          {recap != null && (
            <>
              <View
                ref={view}
                collapsable={false}
                className="flex-1 justify-center"
                onLayout={onLayout}
              >
                <Animated.View style={moved}>
                  {rail.width > 0 && (
                    <LiquidPager key={rail.interval} interval={rail.interval} durationMs={550}>
                      <Animated.ScrollView
                        ref={scroll}
                        horizontal
                        pagingEnabled
                        removeClippedSubviews={false}
                        showsHorizontalScrollIndicator={false}
                        disableIntervalMomentum
                        decelerationRate="fast"
                        scrollEventThrottle={16}
                        onScrollBeginDrag={() => {
                          // Its poster moves off with the finger: it has no place to go back to.
                          setCover((now) => now && { ...now, from: undefined, open: false });
                        }}
                        onScroll={onScroll}
                        onContentSizeChange={() => go(index)}
                        style={{ height: area.height }}
                        contentContainerStyle={{ gap: inset * 2, paddingHorizontal: inset }}
                      >
                        {posterAt(0)}
                        {posterAt(1)}
                        {posterAt(2)}
                        {posterAt(3)}
                        {posterAt(4)}
                        {posterAt(5)}
                      </Animated.ScrollView>
                    </LiquidPager>
                  )}
                </Animated.View>
              </View>
              <LayoutAnimationConfig skipEntering>
                {!fullscreen && (
                  <ViewerChrome>
                    <View style={{ paddingHorizontal: grid.gutter }}>
                      <View className="flex-row">
                        {pages.map((id, page) => (
                          <Press
                            key={id}
                            className="flex-1 justify-center"
                            style={{ height: 48, paddingHorizontal: CELL / 2 }}
                            accessibilityRole="button"
                            accessibilityLabel={`${titles[id]}, ${copy.slidePosition(recap.period, page + 1, pages.length)}`}
                            accessibilityState={{ selected: page === index }}
                            onPress={() => go(page)}
                          >
                            <View
                              className="rounded-full"
                              style={{
                                height: 3,
                                backgroundColor: ink,
                                opacity: 0.22,
                              }}
                            />
                          </Press>
                        ))}
                        <PageMarker index={index} count={pages.length} tint={tint} />
                      </View>
                      <View className="flex-row justify-between items-center">
                        <ViewerControl>
                          <IconButton
                            className="rounded-full bg-on-recap/10"
                            icon={IconChevronLeft}
                            label={copy.previousSlide}
                            ink={ink}
                            disabled={index === 0}
                            onPress={() => go(index - 1)}
                          />
                        </ViewerControl>
                        <ViewerControl>
                          <View
                            accessible
                            accessibilityLiveRegion="polite"
                            accessibilityLabel={`${titles[selected]}, ${copy.slidePosition(recap.period, index + 1, pages.length)}`}
                          >
                            <MotionSwap swapKey={`${index + 1} / ${pages.length}`}>
                              <PlainText
                                className="font-sans text-footnote text-on-recap/70"
                                numberOfLines={1}
                                adjustsFontSizeToFit
                              >{`${index + 1} / ${pages.length}`}</PlainText>
                            </MotionSwap>
                          </View>
                        </ViewerControl>
                        <ViewerControl>
                          <IconButton
                            className="rounded-full bg-on-recap/10"
                            icon={IconChevronRight}
                            label={copy.nextSlide}
                            ink={ink}
                            disabled={index === pages.length - 1}
                            onPress={() => go(index + 1)}
                          />
                        </ViewerControl>
                        {music.canMute && (
                          <ViewerControl>
                            <IconButton
                              className="rounded-full bg-on-recap/10"
                              label={music.muted ? copy.unmuteMusic : copy.muteMusic}
                              icon={music.muted ? IconVolumeOff : IconVolume}
                              accessibilityHint={
                                music.muted ? copy.unmuteMusicHint : copy.muteMusicHint
                              }
                              accessibilityState={{ selected: music.muted }}
                              ink={ink}
                              onPress={music.toggleMute}
                            />
                          </ViewerControl>
                        )}
                        <ViewerControl>
                          <IconButton
                            className="rounded-full"
                            style={{ backgroundColor: tint }}
                            icon={IconShare3}
                            label={copy.shareSlide}
                            ink={backdrop}
                            onPress={() => {
                              go(index);
                              setSharedPoster(selected);
                            }}
                          />
                        </ViewerControl>
                        <ViewerControl>
                          <IconButton
                            className="rounded-full bg-on-recap/10"
                            icon={IconMaximize}
                            label={copy.fullscreen}
                            ink={ink}
                            onPress={() => setFullscreen(true)}
                          />
                        </ViewerControl>
                      </View>
                    </View>
                  </ViewerChrome>
                )}
              </LayoutAnimationConfig>
            </>
          )}
        </Arrival>
        {!recap && (
          <View className="flex-1 items-center justify-center" style={{ padding: grid.margin }}>
            {recap === null ? (
              <PlainText
                className="font-sans text-title3 text-on-recap"
                style={titleLine("title3", sizes)}
              >
                {copy.unavailable}
              </PlainText>
            ) : (
              <ActivityIndicator
                color={ink}
                accessibilityLabel={copy.loading}
                accessibilityState={{ busy: true }}
              />
            )}
          </View>
        )}
      </View>
      {cover !== null && <CoverGrowing cover={cover} ground={backdrop} onGone={coverGone} />}
      <SharePreviewLayer>
        {sharing && recap ? (
          <RecapSharePreview
            title={recapTitle(recap.period, strings)}
            colour={backdrop}
            onClose={closeShare}
            renderPoster={(width) => (
              <RecapPoster recap={recap} taste={taste} index={sharedPoster} width={width} />
            )}
          />
        ) : null}
      </SharePreviewLayer>
    </View>
  );
}
