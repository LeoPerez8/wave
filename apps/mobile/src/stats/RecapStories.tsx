import { LiquidPager } from "@/motion/Liquid";
import IconChevronLeft from "@tabler/icons-react-native/IconChevronLeft";
import IconChevronRight from "@tabler/icons-react-native/IconChevronRight";
import IconShare3 from "@tabler/icons-react-native/IconShare3";
import IconVolume from "@tabler/icons-react-native/IconVolume";
import IconVolumeOff from "@tabler/icons-react-native/IconVolumeOff";
import IconX from "@tabler/icons-react-native/IconX";
import { ICON, TONES, recapPosterField, recapTitle } from "@wave/core";
import { StatusBar } from "expo-status-bar";
import { useRef, useState } from "react";
import { ActivityIndicator, ScrollView, View, type ScrollViewInstance } from "react-native";

import { PlainText } from "@/components/Text";
import { titleLine } from "@/components/textVariants";
import { useDrawnTextSizes } from "@/native/drawnTextSizes";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";

import { CELL, grid } from "@/catalog/grid";
import { IconButton } from "@/components/IconButton";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { useThemeColor } from "@/theme/useThemeColor";

import { posterPages, posterRail, sharedPageIndex } from "./posterRail";
import { useRecapMusic } from "./recapMusic";
import { RecapPoster } from "./RecapPoster";
import { useRecapTint } from "./recapFields";
import { RecapSharePreview } from "./RecapShare";
import type { LoadedRecap } from "./Stats";

/** A manual carousel. The page under the centre of the viewport owns the title and export. */
export function RecapStories({
  recap,
  onClose,
}: {
  recap: LoadedRecap | null | undefined;
  onClose: () => void;
}) {
  const { strings } = useLocalisation();
  const copy = strings.recap;
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(0);
  // React owns the selected page, never the per-frame scroll position.
  const centredPage = useRef(0);
  const selectPage = (page: number) => {
    if (centredPage.current === page) return;
    centredPage.current = page;
    setIndex(page);
  };
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [sharedPoster, setSharedPoster] = useState<number | null>(null);
  const sharing = sharedPoster !== null;
  const music = useRecapMusic(recap, sharing);
  const scroll = useRef<ScrollViewInstance>(null);
  const sizes = useDrawnTextSizes();
  const ink = useThemeColor("on-recap");
  const backdrop = TONES[11];
  const pages = posterPages(recap?.slides.map((slide) => slide.kind) ?? []);
  const selected = pages[index] ?? 0;
  const tint = useRecapTint(recapPosterField(selected)).ink;
  const titles = recap?.period.kind === "month" ? copy.monthlyPosterTitles : copy.posterTitles;
  const rail = posterRail(area.width, area.height, pages.length);
  const returnIndex = sharedPageIndex(pages, sharedPoster ?? 0);
  const closeShare = () => {
    centredPage.current = returnIndex;
    setIndex(returnIndex);
    scroll.current?.scrollTo({ x: returnIndex * rail.interval, animated: false });
    setSharedPoster(null);
  };
  const go = (page: number) => {
    if (page < 0 || page >= pages.length) return;
    scroll.current?.scrollTo({ x: page * rail.interval, animated: false });
  };
  // One fixed slot each for the summary, artist and album. Sparse periods omit missing pages.
  const posterAt = (page: number) => {
    const poster = pages[page];
    if (!recap || poster === undefined) return null;
    return (
      <View
        key={poster}
        collapsable={false}
        importantForAccessibility={index === page ? "auto" : "no-hide-descendants"}
        style={{ opacity: index === page ? 1 : 0.48 }}
      >
        <RecapPoster recap={recap} index={poster} width={rail.width} />
        {index !== page && (
          <TextButton
            className="absolute inset-0"
            label={copy.slidePosition(recap.period, page + 1, pages.length)}
            onPress={() => go(page)}
          >
            <View />
          </TextButton>
        )}
      </View>
    );
  };
  return (
    <View className="flex-1" style={{ backgroundColor: backdrop }}>
      <StatusBar style="light" />
      <View className="absolute inset-0" pointerEvents="none">
        <Svg width="100%" height="100%">
          <Defs>
            <RadialGradient id="haze" cx="50%" cy="32%" rx="68%" ry="57%">
              <Stop offset="0" stopColor={tint} stopOpacity={0.23} />
              <Stop offset="1" stopColor={tint} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width="100%" height="100%" fill="url(#haze)" />
        </Svg>
      </View>
      <View
        className="flex-1"
        importantForAccessibility={sharing ? "no-hide-descendants" : "auto"}
        style={{ paddingTop: insets.top, paddingBottom: insets.bottom + CELL }}
      >
        <View className="flex-row items-center" style={{ paddingHorizontal: CELL }}>
          <IconButton label={copy.close} icon={IconX} ink={ink} onPress={onClose} />
          <View className="flex-1 flex-row items-center justify-center" style={{ gap: CELL }}>
            {music.song !== null && (
              <View className="flex-row items-center" style={{ gap: 2 }}>
                {[8, 16, 11, 6].map((height) => (
                  <View
                    key={height}
                    className="rounded-full"
                    style={{ width: 2, height, backgroundColor: tint }}
                  />
                ))}
              </View>
            )}
            <PlainText
              numberOfLines={1}
              className="shrink font-sans text-footnote font-bold text-on-recap"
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
          </View>
          {recap && music.canMute ? (
            <IconButton
              label={music.muted ? copy.unmuteMusic : copy.muteMusic}
              icon={music.muted ? IconVolumeOff : IconVolume}
              accessibilityHint={music.muted ? copy.unmuteMusicHint : copy.muteMusicHint}
              accessibilityState={{ selected: music.muted }}

              ink={ink}
              onPress={music.toggleMute}
            />
          ) : (
            <View style={{ width: 48 }} />
          )}
        </View>
        {recap ? (
          <>
            <PlainText
              accessibilityRole="header"
              accessibilityLiveRegion="polite"
              className="text-center font-sans text-title2 font-bold text-on-recap"
              numberOfLines={2}
              adjustsFontSizeToFit
              style={[
                titleLine("title2", sizes),
                { color: tint, paddingVertical: CELL, paddingHorizontal: grid.margin },
              ]}
            >
              {titles[selected]}
            </PlainText>
            <View
              className="flex-1 justify-center"
              onLayout={({
                nativeEvent: {
                  layout: { width, height },
                },
              }) => setArea({ width, height })}
            >
              {rail.width > 0 && (
                <LiquidPager interval={rail.interval} durationMs={750}>
                  <ScrollView
                    key={rail.interval}
                    ref={scroll}
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    snapToInterval={rail.interval}
                    disableIntervalMomentum
                    decelerationRate="fast"
                    scrollEventThrottle={16}
                    onScroll={(e) => {
                      if (!sharing) selectPage(rail.indexAt(e.nativeEvent.contentOffset.x));
                    }}
                    onContentSizeChange={() =>
                      scroll.current?.scrollTo({ x: index * rail.interval, animated: false })
                    }
                    style={{ flexGrow: 0 }}
                    contentContainerStyle={{
                      gap: rail.gap,
                      paddingHorizontal: rail.inset,
                      alignItems: "center",
                    }}
                  >
                    {posterAt(0)}
                    {posterAt(1)}
                    {posterAt(2)}
                  </ScrollView>
                </LiquidPager>
              )}
            </View>
            <View className="flex-row justify-center">
              {pages.length > 1 &&
                pages.map((poster, page) => (
                  <IconButton
                    key={poster}
                    label={copy.slidePosition(recap.period, page + 1, pages.length)}
                    accessibilityState={{ selected: page === index }}
                    onPress={() => go(page)}
                  >
                    <View
                      className="rounded-full bg-on-recap"
                      style={{
                        width: CELL * 4,
                        height: 3,
                        backgroundColor: page === index ? tint : ink,
                        opacity: page === index ? 1 : 0.25,
                      }}
                    />
                  </IconButton>
                ))}
            </View>
            <View
              className="flex-row justify-center items-center"
              style={{ gap: grid.gutter, paddingHorizontal: grid.gutter }}
            >
              <IconButton
                className="rounded-full bg-on-recap/10"
                icon={IconChevronLeft}
                label={copy.previousSlide}
                ink={ink}
                disabled={index === 0}
                onPress={() => go(index - 1)}
              />
              <TextButton
                className="rounded-full bg-on-recap flex-row items-center shrink"
                style={{ paddingHorizontal: grid.margin, gap: CELL }}
                label={copy.sharePoster}
                accessibilityLabel={copy.shareSlide}
                onPress={() => {
                  // Stop any swipe still in flight behind the preview.
                  scroll.current?.scrollTo({ x: index * rail.interval, animated: false });
                  setSharedPoster(selected);
                }}
              >
                <IconShare3
                  size={ICON.small.size}
                  strokeWidth={ICON.small.stroke}
                  color={backdrop}
                />
                <PlainText
                  numberOfLines={1}
                  adjustsFontSizeToFit
                  className="shrink font-sans text-subheadline font-bold text-on-recap"
                  style={{ color: backdrop }}
                >
                  {copy.sharePoster}
                </PlainText>
              </TextButton>
              <IconButton
                className="rounded-full bg-on-recap/10"
                icon={IconChevronRight}
                label={copy.nextSlide}
                ink={ink}
                disabled={index === pages.length - 1}
                onPress={() => go(index + 1)}
              />
            </View>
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
      {sharing && recap && (
        <RecapSharePreview
          title={recapTitle(recap.period, strings)}
          colour={backdrop}
          onClose={closeShare}
          renderPoster={(width) => <RecapPoster recap={recap} index={sharedPoster} width={width} />}
        />
      )}
    </View>
  );
}
