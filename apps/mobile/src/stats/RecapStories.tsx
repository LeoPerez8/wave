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
import { FlightEnd, useFlightProgress } from "@/motion/FlightLayer";
import { FlightStage } from "@/motion/flightScene";
import { LiquidPager } from "@/motion/Liquid";
import { Press } from "@/motion/Press";
import { useDrawnTextSizes } from "@/native/drawnTextSizes";
import { addScreenBackHandler } from "@/overlay/back";
import { SharePreviewLayer } from "@/share/SharePreviewLayer";
import { useThemeColor } from "@/theme/useThemeColor";

import { posterPages, posterRail, sharedPageIndex } from "./posterRail";
import { POSTER_PART } from "./recapFlight";
import { recapPosterShownAt } from "./recapPath";
import { useRecapPosterTint } from "./recapFields";
import { useRecapMusic } from "./recapMusic";
import { RecapPoster } from "./RecapPoster";
import { RecapSharePreview } from "./RecapShare";
import type { LoadedRecap } from "./Stats";
import { useRecapTaste } from "./taste";

type Cover = (size: number) => ReactNode;
type Fullscreen = { cover?: Cover };

/** The first poster, fading in under the card that grows into its place. */
function LandingPoster({ flight, children }: { flight: string; children: ReactNode }) {
  const progress = useFlightProgress(flight, 1, true);
  const shows = useAnimatedStyle(() => ({ opacity: recapPosterShownAt(progress.get()) }));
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
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [expanded, setExpanded] = useState<Fullscreen | null>(null);
  const fullscreen = expanded !== null;
  const expandCover = useCallback((cover: Cover) => setExpanded({ cover }), []);
  const [sharedPoster, setSharedPoster] = useState<number | null>(null);
  const sharing = sharedPoster !== null;
  const music = useRecapMusic(recap, sharing);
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
    const drawn = (
      <RecapPoster
        recap={recap}
        taste={id === 4 ? taste : undefined}
        index={id}
        width={rail.width}
        onExpandCover={fullscreen ? undefined : expandCover}
        flight={id === 0 ? flight : undefined}
      />
    );
    return (
      <Press
        key={id}
        motion="none"
        hitSlop={inset}
        collapsable={false}
        className="items-center justify-center"
        style={{ width: rail.interval - 2 * inset, height: area.height }}
        importantForAccessibility={index === page ? "auto" : "no-hide-descendants"}
        accessible={fullscreen}
        accessibilityRole={fullscreen ? "button" : "none"}
        accessibilityLabel={fullscreen ? copy.exitFullscreen : copy.fullscreen}
        onPress={() => setExpanded(fullscreen ? null : {})}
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
      setExpanded(null);
      return true;
    });
  }, [fullscreen]);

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
        {!fullscreen && (
          <View className="flex-row items-center" style={{ paddingHorizontal: CELL }}>
            <IconButton label={copy.close} icon={IconX} ink={ink} onPress={onClose} />
            <PlainText
              numberOfLines={1}
              className="flex-1 text-center font-sans text-footnote font-bold text-on-recap"
            >
              {music.song === null ? (
                recap ? (
                  recapTitle(recap.period, strings)
                ) : (
                  copy.recap
                )
              ) : (
                <>
                  {music.song.title}
                  <PlainText className="font-sans font-medium text-on-recap/70">{` · ${music.song.artist}`}</PlainText>
                </>
              )}
            </PlainText>
            <View style={{ width: 48 }} />
          </View>
        )}
        {recap ? (
          <>
            <View
              className="flex-1 justify-center"
              onLayout={({
                nativeEvent: {
                  layout: { width, height },
                },
              }) => setArea({ width, height })}
            >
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
                      if (expanded?.cover) setExpanded({});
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
              {expanded?.cover && (
                <View
                  pointerEvents="none"
                  className="absolute inset-0 items-center justify-center"
                  style={{ backgroundColor: backdrop }}
                >
                  {expanded.cover(Math.min(area.width, area.height))}
                </View>
              )}
            </View>
            {!fullscreen && (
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
                          backgroundColor: page === index ? tint : ink,
                          opacity: page === index ? 1 : 0.22,
                        }}
                      />
                    </Press>
                  ))}
                </View>
                <View className="flex-row justify-between items-center">
                  <IconButton
                    className="rounded-full bg-on-recap/10"
                    icon={IconChevronLeft}
                    label={copy.previousSlide}
                    ink={ink}
                    disabled={index === 0}
                    onPress={() => go(index - 1)}
                  />
                  <PlainText
                    accessibilityLiveRegion="polite"
                    accessibilityLabel={`${titles[selected]}, ${copy.slidePosition(recap.period, index + 1, pages.length)}`}
                    className="shrink font-sans text-footnote text-on-recap/70"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                  >{`${index + 1} / ${pages.length}`}</PlainText>
                  <IconButton
                    className="rounded-full bg-on-recap/10"
                    icon={IconChevronRight}
                    label={copy.nextSlide}
                    ink={ink}
                    disabled={index === pages.length - 1}
                    onPress={() => go(index + 1)}
                  />
                  {music.canMute && (
                    <IconButton
                      className="rounded-full bg-on-recap/10"
                      label={music.muted ? copy.unmuteMusic : copy.muteMusic}
                      icon={music.muted ? IconVolumeOff : IconVolume}
                      accessibilityHint={music.muted ? copy.unmuteMusicHint : copy.muteMusicHint}
                      accessibilityState={{ selected: music.muted }}
                      ink={ink}
                      onPress={music.toggleMute}
                    />
                  )}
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
                  <IconButton
                    className="rounded-full bg-on-recap/10"
                    icon={IconMaximize}
                    label={copy.fullscreen}
                    ink={ink}
                    onPress={() => setExpanded({})}
                  />
                </View>
              </View>
            )}
          </>
        ) : (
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
