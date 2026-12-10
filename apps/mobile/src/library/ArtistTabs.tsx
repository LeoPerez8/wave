import {
  artistTabBarPinned,
  MOTION_MS,
  type ArtistReleaseKind,
  type ArtistReleaseKindEntry,
  type ArtistTab,
  type ArtistTabEntry,
} from "@wave/core";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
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
import { FILTER_PILL_SLOP, FilterPill } from "@/components/FilterPill";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { useThemeColor } from "@/theme/useThemeColor";
import type { FollowTarget } from "@wave/client/db/follows";

import { useFollowAction } from "./FollowButton";

/** The tab bar's height: a 48dp touch target per tab, its underline inside it. */
const TAB_HEIGHT = CELL * 6;

/** The hero photo's height as a share of the screen's width: the tabs stay on the first screen. */
const HERO_SHARE = 0.84;

/** The scrim's share of the hero, from its foot: the name sits on it. */
const SCRIM_SHARE = 0.55;

/** The underline under the tab on: 3dp, the accent's only mark on the bar. */
const UNDERLINE = 3;

/** The underline sliding to the tab chosen; with reduce motion it jumps (it isn't drawn). */
const UNDERLINE_SLIDE = { duration: MOTION_MS.tabSwitch };

/** The Follow pill's drawn height; its touch target reaches 48dp through slop. */
const PILL_HEIGHT = CELL * 4;
const PILL_SLOP = (48 - PILL_HEIGHT) / 2;

/**
 * The artist page's head photo, square and edge to edge under Back, cropped to its middle, with
 * the artist's name over its foot on a scrim, in the index role at 300 (DESIGN.md › The Light
 * Title Rule). The name is the compact title's mark, so it moves beside Back once the photo has
 * scrolled away. With no photo the square monogram stands in. A YouTube Music artist's page
 * passes their image online (`imageUrl`); while it's read ([loading]) a still square stands for
 * an image not known yet, and a still line for a name not known yet (an empty one).
 */
export function ArtistHero({
  artist,
  loading = false,
}: {
  artist: ArtistImageSource;
  loading?: boolean;
}) {
  const { width } = useWindowDimensions();
  const scrim = useThemeColor("scrim");
  const height = Math.round(width * HERO_SHARE);
  const unknownImage =
    loading && artist.thumbPath === null && artist.artworkPath === null && artist.imageUrl == null;
  return (
    <View style={{ marginHorizontal: -grid.margin, height, overflow: "hidden" }}>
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
          height: height * SCRIM_SHARE,
          backgroundImage: [
            {
              type: "linear-gradient",
              direction: "to bottom",
              colorStops: [
                { color: `${scrim}00`, positions: ["0%"] },
                { color: `${scrim}B3`, positions: ["100%"] },
              ],
            },
          ],
        }}
      />
      <View
        style={{ position: "absolute", left: grid.margin, right: grid.margin, bottom: CELL * 2 }}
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
            <Text
              variant="index"
              weight={300}
              tone="onRecap"
              accessibilityRole="header"
              numberOfLines={2}
            >
              {artist.name}
            </Text>
          </CompactTitleMark>
        )}
      </View>
    </View>
  );
}

/**
 * Follow at the end of the artist's count line, as a labelled pill: "Follow", or "Following"
 * once followed. It opens the follow levels card (`useFollowAction`).
 */
export function FollowPill({ artist }: { artist: FollowTarget }) {
  const follow = useFollowAction(artist);
  return (
    <TextButton
      variant="pill"
      tone="primary"
      label={follow.label}
      accessibilityLabel={follow.accessibilityLabel}
      onPress={follow.onPress}
      hitSlop={{ top: PILL_SLOP, bottom: PILL_SLOP }}
      style={{ minHeight: PILL_HEIGHT, paddingHorizontal: CELL * 2 }}
    />
  );
}

/** A tab's place along the bar, in the bar's content. */
interface TabPlace {
  readonly x: number;
  readonly width: number;
}

/** The underline's slide from the tab that was on to the one on now. */
interface UnderlineSlide {
  readonly from: TabPlace;
  readonly to: TabPlace;
}

/**
 * The tabs under the head: text tabs in subheadline 500, the one on in ink with the accent's
 * underline, the others in the secondary tone, a hairline closing the bar. They scroll sideways
 * when they don't fit (a large font, a long translation); TalkBack reads each as a tab with its
 * selected state. Which tabs show and their labels are Core's (`artistTabItems`). Changing tabs
 * slides the underline to the new one; with reduce motion it jumps. The first frame draws the
 * underline still, under the tab on, with no animation.
 */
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
  const reduceMotion = useReducedMotion();
  const places = useRef(new Map<ArtistTab, TabPlace>());
  const [slide, setSlide] = useState<UnderlineSlide | null>(null);
  const was = useRef(current);
  useLayoutEffect(() => {
    const from = places.current.get(was.current);
    const to = places.current.get(current);
    if (was.current === current) return;
    was.current = current;
    setSlide(reduceMotion || from === undefined || to === undefined ? null : { from, to });
  }, [current, reduceMotion]);
  const done = useCallback(() => setSlide(null), []);
  return (
    <View
      className="border-b border-separator"
      style={{ marginHorizontal: -grid.margin }}
      onLayout={onLayout}
    >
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
              onLayout={(event) => {
                const { x, width } = event.nativeEvent.layout;
                places.current.set(tab, { x, width });
              }}
              style={{ height: TAB_HEIGHT, paddingHorizontal: CELL }}
            >
              <Text variant="subheadline" weight={500} tone={on ? "foreground" : "secondary"}>
                {name}
              </Text>
              {on && slide === null && <View className="bg-accent" style={UNDERLINE_STYLE} />}
            </TextButton>
          );
        })}
        {slide !== null && <SlidingUnderline slide={slide} onDone={done} />}
      </ScrollView>
    </View>
  );
}

/** The underline's shape, under a tab inside its side padding. */
const UNDERLINE_STYLE = {
  position: "absolute",
  left: CELL,
  right: CELL,
  bottom: 0,
  height: UNDERLINE,
  borderTopLeftRadius: UNDERLINE,
  borderTopRightRadius: UNDERLINE,
} as const;

/**
 * The underline on its way from one tab to the next ([slide]); [onDone] once it's there, when
 * the tab on draws its own again. Mounted only for the move.
 */
function SlidingUnderline({ slide, onDone }: { slide: UnderlineSlide; onDone: () => void }) {
  const left = useSharedValue(slide.from.x);
  const width = useSharedValue(slide.from.width);
  useEffect(() => {
    width.set(withTiming(slide.to.width, UNDERLINE_SLIDE));
    left.set(
      withTiming(slide.to.x, UNDERLINE_SLIDE, (finished) => {
        if (finished) scheduleOnRN(onDone);
      }),
    );
  }, [slide, left, width, onDone]);
  const place = useAnimatedStyle(() => ({
    left: left.get() + CELL,
    width: Math.max(0, width.get() - CELL * 2),
  }));
  return (
    <Animated.View
      pointerEvents="none"
      className="bg-accent"
      style={[UNDERLINE_STYLE, { right: undefined }, place]}
    />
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
