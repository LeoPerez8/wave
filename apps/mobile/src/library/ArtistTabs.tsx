import {
  artistTabBarPinned,
  MOTION_MS,
  type ArtistReleaseKind,
  type ArtistReleaseKindEntry,
  type ArtistTab,
  type ArtistTabEntry,
} from "@wave/core";
import { PlayShuffle } from "@/catalog/PlayShuffle";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type ScrollViewInstance,
  type ViewInstance,
} from "react-native";
import Animated, {
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { ArtistImage, type ArtistImageSource } from "@/catalog/ArtistImage";
import { HeroScrim, useHeroArrival } from "@/catalog/artistFlight";
import { HERO_NAME_SIZE, heroPhoto, OVER_PHOTO } from "@/catalog/artistHero";
import { CELL, grid } from "@/catalog/grid";
import {
  AlbumCardSkeleton,
  HiddenSkeletonBox,
  HiddenSkeletonLine,
  SkeletonGroup,
} from "@/catalog/Skeletons";
import { CompactTitleMark } from "@/components/CompactTitle";
import { FILTER_PILL_HEIGHT, FILTER_PILL_SLOP, FilterPill } from "@/components/FilterPill";
import { UnderlinedTabs } from "@/components/UnderlinedTabs";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { Crossfade } from "@/motion/Crossfade";
import { MotionSlot } from "@/motion/MotionSlot";
import { FlightEnd } from "@/motion/FlightLayer";
import type { Arrival } from "@/motion/lateContent";
import { layoutDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import type { FollowTarget } from "@wave/client/db/follows";

import { useFollowAction } from "./FollowButton";

/** The photo fades into the page behind the title and playback controls. */
export function ArtistHero({
  artist,
  loading = false,
  flight = "",
  arrival,
  playComes = false,
  onPlay,
}: {
  artist: ArtistImageSource;
  loading?: boolean;
  /** The flight that opened the page (`usePageFlight`): the photo and name land here. */
  flight?: string;
  /** What the page's read brings comes in with this. */
  arrival?: Arrival | undefined;
  /** Play and Shuffle's place is held, unseen, for a read that will bring songs. */
  playComes?: boolean;
  onPlay: ((shuffle: boolean) => void) | null;
}) {
  const { width } = useWindowDimensions();
  const { height, top } = heroPhoto(width);
  const arriving = useHeroArrival(flight);
  const unknownImage =
    loading && artist.thumbPath === null && artist.artworkPath === null && artist.imageUrl == null;
  return (
    <View
      style={{
        marginHorizontal: -grid.margin,
        minHeight: height,
        overflow: "hidden",
        justifyContent: "flex-end",
        paddingTop: CELL * 12,
        paddingBottom: CELL,
      }}
    >
      <FlightEnd
        flight={flight}
        part="portrait"
        style={{ position: "absolute", top: 0, left: 0, width, height, overflow: "hidden" }}
      >
        <View style={{ marginTop: top }}>
          <ArtistImage
            artist={artist}
            size={width}
            large
            square
            loadingPicture={
              unknownImage ? <HiddenSkeletonBox width={width} height={width} /> : undefined
            }
          />
        </View>
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <HeroScrim />
        </View>
      </FlightEnd>
      <View
        nativeID={OVER_PHOTO}
        collapsable={false}
        style={{ paddingHorizontal: grid.margin, alignItems: "center", gap: CELL }}
      >
        <Crossfade
          swapKey={artist.name === "" ? "loading" : "name"}
          style={{ alignSelf: "stretch", alignItems: "center" }}
        >
          {artist.name === "" ? (
            // The index role's line (global.css), its bar on the scrim where the name will be.
            loading && (
              <View style={{ width: "60%" }}>
                <HiddenSkeletonLine lineHeight={64} width="100%" />
              </View>
            )
          ) : (
            <CompactTitleMark>
              <FlightEnd flight={flight} part="name" size={HERO_NAME_SIZE}>
                <Text
                  variant="largeTitle"
                  weight={300}
                  className="text-center"
                  accessibilityRole="header"
                  numberOfLines={2}
                >
                  {artist.name}
                </Text>
              </FlightEnd>
            </CompactTitleMark>
          )}
        </Crossfade>
        <Animated.View style={[{ marginTop: -CELL, alignSelf: "stretch" }, arriving]}>
          <MotionSlot>
            {(onPlay !== null || playComes) && (
              <Animated.View
                pointerEvents={onPlay === null ? "none" : "auto"}
                accessibilityElementsHidden={onPlay === null}
                importantForAccessibility={onPlay === null ? "no-hide-descendants" : "auto"}
                style={[{ paddingTop: CELL, alignItems: "center" }, arrival]}
              >
                <PlayShuffle
                  pills
                  onPlay={() => onPlay?.(false)}
                  onShuffle={() => onPlay?.(true)}
                />
              </Animated.View>
            )}
          </MotionSlot>
        </Animated.View>
      </View>
    </View>
  );
}

/** Follow and Following open the existing notification levels. */
export function FollowPill({ artist }: { artist: FollowTarget }) {
  const follow = useFollowAction(artist);
  return (
    <TextButton
      variant="pill"
      tone="primary"
      label={follow.label}
      accessibilityLabel={follow.accessibilityLabel}
      onPress={follow.onPress}
      hitSlop={{ top: FILTER_PILL_SLOP, bottom: FILTER_PILL_SLOP }}
      style={{ minHeight: FILTER_PILL_HEIGHT, paddingHorizontal: CELL * 2 }}
    />
  );
}

/** The same scrollable tabs appear in the page and its pinned header. */
export function ArtistTabBar({
  tabs,
  current,
  onChange,
  onLayout,
}: {
  tabs: readonly ArtistTabEntry[];
  current: ArtistTab;
  onChange: (tab: ArtistTab) => void;
  onLayout?: (event: LayoutChangeEvent) => void;
}) {
  const { strings } = useLocalisation();
  return (
    <View onLayout={onLayout}>
      <UnderlinedTabs
        label={strings.library.artistTabs}
        segments={tabs.map(({ tab, label }) => ({ id: tab, label: strings.library[label] }))}
        selected={current}
        onSelect={onChange}
      />
    </View>
  );
}

/**
 * The tab bar again, pinned under Back once the list has scrolled the head's bar up to it
 * (Core's `artistTabBarPinned`), on the page's ground, so the tabs stay in reach however far a
 * tab's list goes. It fades in and out; with reduce motion it jumps. While it isn't pinned
 * TalkBack and taps pass it by. The page mounts it once the head's bar is measured, after the
 * first frame.
 */
export function PinnedArtistTabBar({
  scroll,
  barTop,
  headerHeight,
  ...bar
}: {
  scroll: SharedValue<number>;
  /** The head's bar's top in the list's content. */
  barTop: number;
  /** Back's bar, laid over the page's top: the pinned bar sits right under it. */
  headerHeight: number;
  tabs: readonly ArtistTabEntry[];
  current: ArtistTab;
  onChange: (tab: ArtistTab) => void;
}) {
  const reduceMotion = useReducedMotion();
  const pinned = useSharedValue(false);
  const [shown, setShown] = useState(false);
  useAnimatedReaction(
    () => artistTabBarPinned({ scroll: scroll.get(), barTop, headerHeight }),
    (now, before) => {
      pinned.set(now);
      if (now !== (before ?? false)) scheduleOnRN(setShown, now);
    },
    [scroll, barTop, headerHeight],
  );
  const fade = useAnimatedStyle(() => ({
    opacity: withTiming(
      pinned.get() ? 1 : 0,
      timingConfig(reduceMotion ? 0 : layoutDuration(MOTION_MS.tabSwitch)),
    ),
  }));
  return (
    <Animated.View
      className="bg-background"
      pointerEvents={shown ? "auto" : "none"}
      accessibilityElementsHidden={!shown}
      importantForAccessibility={shown ? "auto" : "no-hide-descendants"}
      style={[
        {
          position: "absolute",
          top: headerHeight,
          left: 0,
          right: 0,
          paddingHorizontal: grid.margin,
        },
        fade,
      ]}
    >
      <ArtistTabBar {...bar} />
    </Animated.View>
  );
}

/**
 * Discography's kinds (All, Albums, Singles & EPs, Appears on; Core's `artistTabItems` leaves
 * out a kind with nothing) as Search's filter pills over the grid, one on at a time, in a row
 * that runs edge to edge and scrolls sideways when they don't fit.
 */
export function ReleaseKindPills({
  kinds,
  current,
  onChange,
}: {
  kinds: readonly ArtistReleaseKindEntry[];
  current: ArtistReleaseKind;
  onChange: (kind: ArtistReleaseKind) => void;
}) {
  const { strings } = useLocalisation();
  const reduced = useReducedMotion();
  const strip = useRef<ScrollViewInstance>(null);
  const items = useRef<Partial<Record<ArtistReleaseKind, ViewInstance | null>>>({});
  useLayoutEffect(() => {
    const row = strip.current;
    const item = items.current[current];
    if (!row || !item) return;
    const viewport = row.getBoundingClientRect();
    const target = item.getBoundingClientRect();
    const delta =
      target.left < viewport.left
        ? target.left - viewport.left
        : target.right > viewport.right
          ? target.right - viewport.right
          : 0;
    if (delta !== 0) row.scrollTo({ x: Math.max(0, row.scrollLeft + delta), animated: !reduced });
  }, [current, reduced]);
  return (
    <ScrollView
      ref={strip}
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginHorizontal: -grid.margin, flexGrow: 0 }}
      contentContainerStyle={{
        gap: 5,
        paddingHorizontal: grid.margin,
        // Room above and below for the pills' 48dp touch targets, which the row would clip.
        paddingVertical: Math.max(CELL * 2, FILTER_PILL_SLOP),
      }}
    >
      {kinds.map(({ kind, label }) => (
        <View
          key={kind}
          ref={(view) => {
            items.current[kind] = view;
          }}
        >
          <FilterPill
            label={strings.library[label]}
            appearance="discography"
            selected={kind === current}
            onPress={() => onChange(kind)}
          />
        </View>
      ))}
    </ScrollView>
  );
}

/** The width of a Discography cover: two to a row, a gutter between, inside the page's margins. */
export const releaseTile = (width: number): number =>
  Math.floor((width - grid.margin * 2 - grid.gutter) / 2);

/** One row of Discography's grid: two covers, or one on the last row of an odd count. */
export function ReleaseGridRow({ children }: { children: ReactNode }) {
  return (
    <View className="flex-row" style={{ gap: grid.gutter, paddingBottom: CELL * 3 }}>
      {children}
    </View>
  );
}

/** Discography's skeleton tiles while YouTube Music's releases are asked: two rows of two. */
export function ReleaseGridSkeletons({ size }: { size: number }) {
  const { strings } = useLocalisation();
  return (
    <SkeletonGroup label={strings.library.loadingAlbums}>
      {[0, 1].map((row) => (
        <ReleaseGridRow key={row}>
          <AlbumCardSkeleton size={size} />
          <AlbumCardSkeleton size={size} />
        </ReleaseGridRow>
      ))}
    </SkeletonGroup>
  );
}
