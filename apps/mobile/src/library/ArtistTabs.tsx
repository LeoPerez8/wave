import {
  artistTabBarPinned,
  MOTION_MS,
  type ArtistReleaseKind,
  type ArtistReleaseKindEntry,
  type ArtistTab,
  type ArtistTabEntry,
} from "@wave/core";
import IconPlayerPlay from "@tabler/icons-react-native/IconPlayerPlay";
import { useShuffleControl } from "@/nowPlaying/ShuffleMenu";
import { useState, type ReactNode } from "react";
import { ScrollView, useWindowDimensions, View, type LayoutChangeEvent } from "react-native";
import Animated, {
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { ArtistImage, type ArtistImageSource } from "@/catalog/ArtistImage";
import { CELL, grid } from "@/catalog/grid";
import {
  AlbumCardSkeleton,
  HiddenSkeletonBox,
  HiddenSkeletonLine,
  SkeletonGroup,
} from "@/catalog/Skeletons";
import { CompactTitleMark } from "@/components/CompactTitle";
import { FILTER_PILL_HEIGHT, FILTER_PILL_SLOP, FilterPill } from "@/components/FilterPill";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { useThemeColor } from "@/theme/useThemeColor";
import type { FollowTarget } from "@wave/client/db/follows";

import { useFollowAction } from "./FollowButton";

/** The tab bar's height: a 48dp touch target per tab, its underline inside it. */
const TAB_HEIGHT = CELL * 6;

/** The hero photo's height as a share of the screen's width: the tabs stay on the first screen. */
const HERO_SHARE = 0.92;

/** The scrim's share of the hero, from its foot: the name sits on it. */
const SCRIM_SHARE = 0.72;

/** The photo fades into the page behind the title and playback controls. */
export function ArtistHero({
  artist,
  loading = false,
  onPlay,
}: {
  artist: ArtistImageSource;
  loading?: boolean;
  onPlay: ((shuffle: boolean) => void) | null;
}) {
  const { width } = useWindowDimensions();
  const [background, ink] = useThemeColor(["background", "foreground"]);
  const { strings } = useLocalisation();
  const shuffle = useShuffleControl();
  const ShuffleIcon = shuffle.icon;
  const height = Math.round(width * HERO_SHARE);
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
      <View style={{ position: "absolute", top: -(width - height) / 2, left: 0 }}>
        {unknownImage ? (
          <HiddenSkeletonBox width={width} height={width} />
        ) : (
          <ArtistImage artist={artist} size={width} large square />
        )}
      </View>
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 0,
          top: height * (1 - SCRIM_SHARE),
          backgroundImage: [
            {
              type: "linear-gradient",
              direction: "to bottom",
              colorStops: [
                { color: `${background}00`, positions: ["0%"] },
                { color: `${background}B3`, positions: ["55%"] },
                { color: background, positions: ["100%"] },
              ],
            },
          ],
        }}
      />
      <View style={{ paddingHorizontal: grid.margin, alignItems: "center", gap: CELL }}>
        {artist.name === "" ? (
          // The index role's line (global.css), its bar on the scrim where the name will be.
          loading && (
            <View style={{ width: "60%" }}>
              <HiddenSkeletonLine lineHeight={64} width="100%" />
            </View>
          )
        ) : (
          <CompactTitleMark>
            <Text
              variant="largeTitle"
              weight={300}
              className="text-center"
              accessibilityRole="header"
              numberOfLines={2}
            >
              {artist.name}
            </Text>
          </CompactTitleMark>
        )}
        {onPlay !== null && (
          <View className="flex-row justify-center" style={{ gap: CELL }}>
            <TextButton
              label={strings.library.play}
              variant="pill"
              onPress={() => onPlay(false)}
              style={{ backgroundColor: ink, paddingHorizontal: CELL * 2, flexShrink: 1 }}
            >
              <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
                <IconPlayerPlay size={18} color={background} fill={background} />
                <Text
                  variant="subheadline"
                  weight={500}
                  style={{ color: background, flexShrink: 1 }}
                >
                  {strings.library.play}
                </Text>
              </View>
            </TextButton>
            <TextButton
              label={shuffle.label}
              variant="pill"
              onPress={() => onPlay(true)}
              onLongPress={shuffle.onLongPress}
              accessibilityHint={shuffle.accessibilityHint}
              style={{ paddingHorizontal: CELL * 2, flexShrink: 1 }}
            >
              <View className="flex-row items-center" style={{ gap: CELL / 2 }}>
                <ShuffleIcon size={18} color={ink} />
                <Text variant="subheadline" weight={500} style={{ flexShrink: 1 }}>
                  {strings.playbackText.shuffle}
                </Text>
              </View>
            </TextButton>
          </View>
        )}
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

/** The same scrollable pills appear in the page and its pinned header. */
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
    <View className="justify-center" style={{ marginHorizontal: -grid.margin }} onLayout={onLayout}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        accessibilityRole="tablist"
        accessibilityLabel={strings.library.artistTabs}
        contentContainerStyle={{ paddingHorizontal: grid.margin - CELL }}
      >
        {tabs.map(({ tab, label }) => {
          const on = tab === current;
          const name = strings.library[label];
          return (
            <TextButton
              key={tab}
              label={name}
              accessibilityLabel={name}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              onPress={() => onChange(tab)}
              style={{ height: TAB_HEIGHT, paddingHorizontal: CELL }}
            >
              <Text
                variant="footnote"
                weight={500}
                className={on ? "bg-fill rounded-full px-2 py-2" : ""}
                tone={on ? "foreground" : "secondary"}
              >
                {name}
              </Text>
            </TextButton>
          );
        })}
      </ScrollView>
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
    opacity: withTiming(pinned.get() ? 1 : 0, { duration: reduceMotion ? 0 : MOTION_MS.tabSwitch }),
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
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ marginHorizontal: -grid.margin, flexGrow: 0 }}
      contentContainerStyle={{
        gap: CELL,
        paddingHorizontal: grid.margin,
        // Room above and below for the pills' 48dp touch targets, which the row would clip.
        paddingVertical: Math.max(CELL * 2, FILTER_PILL_SLOP),
      }}
    >
      {kinds.map(({ kind, label }) => (
        <FilterPill
          key={kind}
          label={strings.library[label]}
          selected={kind === current}
          onPress={() => onChange(kind)}
        />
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
