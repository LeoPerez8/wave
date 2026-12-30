import { MOTION_MS, type DjArtistTile, type DjTile, type DjTileKey, fullRadius } from "@wave/core";
import IconCircleCheckFilled from "@tabler/icons-react-native/IconCircleCheckFilled";
import IconX from "@tabler/icons-react-native/IconX";
import { useEffect, useRef, type ReactNode } from "react";
import { useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  LayoutAnimationConfig,
  LinearTransition,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";

import { ArtistImage } from "@/catalog/ArtistImage";
import { CatalogLine } from "@/catalog/CatalogLine";
import { CELL, grid } from "@/catalog/grid";
import { headActionSlop } from "@/catalog/sectionHead";
import { Text } from "@/components/Text";
import { TextButton } from "@/components/TextButton";
import { useLocalisation } from "@/localisation/localisation";
import { Press } from "@/motion/Press";
import { MotionPresence } from "@/motion/MotionPresence";
import { enterContent, leaveContent } from "@/motion/MotionSlot";
import { MotionSwap } from "@/motion/MotionSwap";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";
import { usePlayedArtist } from "@/stats/PlayedEntityViews";
import { useThemeColor } from "@/theme/useThemeColor";
import { djPaletteColor, djSelectionVisual } from "@/motion/discoveryMotion";
import { useCoverPalette } from "@/pageGradient/coverPalette";
import type { ArtistRow } from "@wave/client";

/** A selected tile's ring, in the primary colour around its picture. */
const RING = 2.5;

/** How far a selected tile's picture sits inside its ring, the ring included. */
const RING_INSET = CELL * 0.75;

/** The filled check's size, and its disc of the screen's ground that sets it off the picture. */
const CHECK = 24;
const CHECK_DISC = CHECK + 4;

/** A mark of the selection row. */
export const SELECTION_MARK = 52;
const MARK = SELECTION_MARK;

/** A mark's remove badge, overlapping the mark's top-right corner by [BADGE_OVERLAP]. */
const BADGE = 20;
const BADGE_OVERLAP = CELL / 2;

/** Clear's footnote line at font scale 1, global.css's 18dp. */
const FOOTNOTE_LINE = 18;

/**
 * A grid tile's picture, [size] square: as it is, or once selected inside a
 * ring in the primary colour, a little smaller, with a filled check in the
 * primary colour at its bottom-right corner. [picture] draws the artist's
 * picture at the size it's given.
 */
export function DjTilePicture({
  size,
  selected,
  picture,
}: {
  size: number;
  selected: boolean;
  picture: (size: number) => ReactNode;
}) {
  const accent = useThemeColor("accent");
  const reduced = useReducedMotion();
  const progress = useSharedValue(selected ? 1 : 0);
  const mounted = useRef(false);
  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return;
    }
    progress.set(
      reduced
        ? selected
          ? 1
          : 0
        : withTiming(selected ? 1 : 0, {
            ...timingConfig(motionDuration(MOTION_MS.tap)),
            easing: Easing.out(Easing.cubic),
          }),
    );
  }, [progress, reduced, selected]);
  const pictureStyle = useAnimatedStyle(() => ({
    transform: [{ scale: djSelectionVisual(progress.get(), size, RING_INSET).pictureScale }],
  }));
  const ringStyle = useAnimatedStyle(() => ({ opacity: progress.get() }));
  const checkStyle = useAnimatedStyle(() => ({
    opacity: djSelectionVisual(progress.get(), size, RING_INSET).checkOpacity,
    transform: [{ scale: djSelectionVisual(progress.get(), size, RING_INSET).checkScale }],
  }));
  return (
    <View style={{ width: size, height: size }}>
      <Animated.View
        pointerEvents="none"
        className="absolute border-accent"
        style={[
          {
            top: 0,
            right: 0,
            bottom: 0,
            left: 0,
            borderWidth: RING,
            borderRadius: fullRadius(size),
          },
          ringStyle,
        ]}
      />
      <Animated.View
        style={[
          {
            position: "absolute",
            top: 0,
            left: 0,
            width: size,
            height: size,
            overflow: "hidden",
            borderRadius: fullRadius(size),
          },
          pictureStyle,
        ]}
      >
        <View style={{ position: "absolute", top: RING_INSET, left: RING_INSET }}>
          {picture(size - RING_INSET * 2)}
        </View>
      </Animated.View>
      <Animated.View
        pointerEvents="none"
        className="absolute items-center justify-center rounded-full bg-background"
        style={[{ right: 0, bottom: 0, width: CHECK_DISC, height: CHECK_DISC }, checkStyle]}
      >
        <IconCircleCheckFilled size={CHECK} color={accent} />
      </Animated.View>
    </View>
  );
}

/** A gathered DJ portrait uses its Library artwork palette when one is known. */
function DjSelectionAvatar({
  tile,
  artist,
  disabled,
  gathering,
  gatherOffset,
  scrollOffset,
  onPress,
}: {
  tile: DjArtistTile;
  artist: ArtistRow | undefined;
  disabled: boolean;
  gathering: boolean;
  gatherOffset: number;
  scrollOffset?: SharedValue<number>;
  onPress: () => void;
}) {
  const { image } = usePlayedArtist(
    artist ?? { id: tile.key, online: true, name: tile.name, thumbPath: null, artworkPath: null },
  );
  const palette = useCoverPalette(artist?.artworkPath ?? null);
  const accent = useThemeColor("accent");
  return (
    <SelectionMark
      name={tile.name}
      picture={<ArtistImage artist={image} size={MARK} />}
      paletteColor={djPaletteColor(palette, accent)}
      disabled={disabled}
      gathering={gathering}
      gatherOffset={gatherOffset}
      scrollOffset={scrollOffset}
      onPress={onPress}
    />
  );
}

/** One tile's mark in the selection row: the tile's picture at 52dp, with its remove badge. */
/**
 * A mark of a Your selection row (DJ's, Jam's): [picture] at `SELECTION_MARK`
 * with a remove badge; a tap takes [name] out of the selection.
 */
export function SelectionMark({
  name,
  picture,
  disabled,
  onPress,
  gathering = false,
  gatherOffset = 0,
  scrollOffset,
  paletteColor,
}: {
  name: string;
  picture: ReactNode;
  disabled: boolean;
  onPress: () => void;
  gathering?: boolean;
  gatherOffset?: number;
  scrollOffset?: SharedValue<number>;
  paletteColor?: string;
}) {
  const { strings } = useLocalisation();
  const foreground = useThemeColor("foreground");
  const accent = useThemeColor("accent");
  const reduced = useReducedMotion();
  const moving = !reduced;
  const gather = useSharedValue(0);
  useEffect(() => {
    gather.set(
      reduced
        ? gathering
          ? 1
          : 0
        : withTiming(gathering ? 1 : 0, {
            ...timingConfig(motionDuration(MOTION_MS.skipIn)),
            easing: Easing.out(Easing.cubic),
          }),
    );
  }, [gather, gathering, reduced]);
  const gatherStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: (gatherOffset + (scrollOffset?.get() ?? 0)) * gather.get() },
      { scale: 1 - 0.22 * gather.get() },
    ],
  }));
  const paletteStyle = useAnimatedStyle(() => ({ opacity: 0.2 * gather.get() }));
  return (
    <Animated.View
      entering={moving ? enterContent : undefined}
      exiting={moving ? leaveContent : undefined}
      layout={moving ? LinearTransition.duration(motionDuration(MOTION_MS.tap)) : undefined}
      style={gatherStyle}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          {
            position: "absolute",
            top: -CELL,
            left: -CELL,
            width: MARK + CELL * 2,
            height: MARK + CELL * 2,
            borderRadius: fullRadius(MARK + CELL * 2),
            backgroundColor: paletteColor ?? accent,
          },
          paletteStyle,
        ]}
      />
      <Press
        accessibilityRole="button"
        accessibilityLabel={strings.dj.removeFromSelection(name)}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        style={{ width: MARK, height: MARK }}
      >
        {picture}
        <View
          pointerEvents="none"
          className="absolute items-center justify-center rounded-full border-background bg-separator"
          style={{
            top: -BADGE_OVERLAP,
            right: -BADGE_OVERLAP,
            width: BADGE,
            height: BADGE,
            // Ringed in the screen's ground, so it reads apart from the mark.
            borderWidth: 2,
          }}
        >
          <IconX size={CELL * 1.5} color={foreground} strokeWidth={2.5} />
        </View>
      </Press>
    </Animated.View>
  );
}

/** Artists and Jam both show Clear only when their own selection has entries. */
export function SelectionHeading({
  count,
  disabled,
  onClear,
}: {
  count: number;
  disabled: boolean;
  onClear: () => void;
}) {
  const { strings } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  return (
    <View
      className="flex-row flex-wrap items-end justify-between"
      style={{ paddingHorizontal: grid.margin }}
    >
      <MotionSwap swapKey={String(count)}>
        <CatalogLine header>{strings.dj.selection(count)}</CatalogLine>
      </MotionSwap>
      <MotionPresence shown={count > 0}>
        <TextButton
          label={strings.dj.clear}
          tone="accent"
          variant="text"
          labelVariant={{ variant: "footnote", weight: 500 }}
          disabled={disabled}
          onPress={onClear}
          style={{ minHeight: 0 }}
          hitSlop={headActionSlop(FOOTNOTE_LINE, fontScale)}
        />
      </MotionPresence>
    </View>
  );
}

/** The dashed slot after the last mark, with [hint] beside it while too few are picked. */
export function SelectionEnd({ hint }: { hint: string | null }) {
  const moving = !useReducedMotion();
  const layout = moving ? LinearTransition.duration(motionDuration(MOTION_MS.tap)) : undefined;
  return (
    <>
      <Animated.View
        layout={layout}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        className="border-tertiary"
        style={{
          width: MARK,
          height: MARK,
          borderRadius: fullRadius(MARK),
          borderWidth: 1.5,
          borderStyle: "dashed",
        }}
      />
      <LayoutAnimationConfig skipEntering>
        {hint !== null && (
          <Animated.View
            layout={layout}
            entering={moving ? enterContent : undefined}
            exiting={moving ? leaveContent : undefined}
          >
            <Text variant="footnote" tone="secondary">
              {hint}
            </Text>
          </Animated.View>
        )}
      </LayoutAnimationConfig>
    </>
  );
}

/**
 * DJ's Your selection row, under its title: a catalog line counting the
 * selected artists, then their circular marks in selection order, each with
 * a remove badge; a tap on one
 * unselects it ([onRemove]). A dashed slot ends the row, with "Tap artists
 * to start" beside it while nothing is selected. It scrolls sideways when
 * it's longer than the screen, from edge to edge.
 */
export function DjSelectionRow({
  tiles,
  artists,
  disabled,
  gathering = false,
  onRemove,
  onClear,
}: {
  tiles: readonly DjTile[];
  artists: ReadonlyMap<number, ArtistRow>;
  disabled: boolean;
  gathering?: boolean;
  onRemove: (key: DjTileKey) => void;
  onClear: () => void;
}) {
  const { strings } = useLocalisation();
  const { width } = useWindowDimensions();
  const scrollOffset = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((event) => {
    scrollOffset.set(event.contentOffset.x);
  });
  return (
    <View style={{ marginHorizontal: -grid.margin }}>
      <SelectionHeading count={tiles.length} disabled={disabled} onClear={onClear} />
      <Animated.ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={{
          paddingHorizontal: grid.margin,
          // Room for the remove badges, which stand 4dp out of their marks: the line sits 8dp over them.
          paddingTop: CELL * 1.5,
          gap: CELL * 2,
          alignItems: "center",
        }}
      >
        {tiles.map((tile, index) =>
          tile.kind !== "artist" ? null : (
            <DjSelectionAvatar
              key={tile.key}
              tile={tile}
              artist={tile.libraryId === null ? undefined : artists.get(tile.libraryId)}
              disabled={disabled}
              gathering={gathering}
              gatherOffset={width / 2 - (grid.margin + index * (MARK + CELL * 2) + MARK / 2)}
              scrollOffset={scrollOffset}
              onPress={() => onRemove(tile.key)}
            />
          ),
        )}
        <SelectionEnd hint={tiles.length === 0 ? strings.dj.selectionEmpty : null} />
      </Animated.ScrollView>
    </View>
  );
}
