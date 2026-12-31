import { MOTION_MS, SEARCH_FILTERS, searchFilterShifts, type SearchFilter } from "@wave/core";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useWindowDimensions, type LayoutChangeEvent } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  scrollTo,
  useAnimatedReaction,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type WithTimingConfig,
} from "react-native-reanimated";
import { scheduleOnUI } from "react-native-worklets";

import { grid } from "@/catalog/grid";
import { FILTER_PILL_SLOP, FilterPill } from "@/components/FilterPill";
import { useLocalisation } from "@/localisation/localisation";
import { motionDuration, timingConfig, useReducedMotion } from "@/motion/motionDuration";

const GAP = 4;
const SLIDE = Easing.inOut(Easing.cubic);

type Widths = Record<SearchFilter, number>;
type Props = {
  on: readonly SearchFilter[];
  onToggle: (filter: SearchFilter) => void;
};

/**
 * Search's filter pills (#1815), a carousel under the field that runs edge to edge to show it
 * scrolls, shown before anything is typed too. Those [on] stand at its front, the last one tapped
 * first (#3331), and the others stay in sight after them.
 * An on pill deepens its neutral fill and adds an accent check mark, so selection is clear without
 * making the filter row heavy. Each is announced with its selected state; tapping toggles it.
 */
export function SearchFilterPills(props: Props) {
  const { language } = useLocalisation();
  const { fontScale } = useWindowDimensions();
  // Other words or letter sizes are other widths, measured anew.
  return <Pills key={`${language}:${fontScale}`} {...props} />;
}

function Pills({ on, onToggle }: Props) {
  const { strings } = useLocalisation();
  const reduced = useReducedMotion();
  // The tapped pill, those making room, its check and the row's scroll all move on this one clock.
  const timing = useMemo(
    () => ({
      ...timingConfig(reduced ? 0 : motionDuration(MOTION_MS.filterToFront)),
      easing: SLIDE,
    }),
    [reduced],
  );
  const strip = useAnimatedRef<Animated.ScrollView>();
  const offset = useSharedValue(0);
  const scrolled = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler({
    onScroll: ({ contentOffset }) => {
      offset.set(contentOffset.x);
    },
    // A finger on the row takes it over.
    onBeginDrag: () => cancelAnimation(scrolled),
  });
  useAnimatedReaction(
    () => scrolled.get(),
    (x, before) => {
      if (before !== null && x !== before) scrollTo(strip, x, 0, false);
    },
  );
  const measured = useRef<Partial<Widths>>({});
  /** Each pill's width, once all are laid out. */
  const [widths, setWidths] = useState<Widths | null>(null);
  const measure = (filter: SearchFilter, width: number): void => {
    measured.current[filter] = width;
    const { songs, coversAndRemixes, albums, artists, lyrics } = measured.current;
    if (songs && coversAndRemixes && albums && artists && lyrics)
      setWidths({ songs, coversAndRemixes, albums, artists, lyrics });
  };
  const count = useRef(on.length);
  useEffect(() => {
    const chosen = on.length > count.current;
    count.current = on.length;
    if (chosen)
      scheduleOnUI(() => {
        "worklet";
        scrolled.set(offset.get());
        scrolled.set(withTiming(0, timing));
      });
  }, [on, offset, scrolled, timing]);
  const labels: Readonly<Record<SearchFilter, string>> = {
    songs: strings.playbackText.songs,
    coversAndRemixes: strings.playbackText.coversAndRemixes,
    albums: strings.playbackText.albums,
    artists: strings.playbackText.artists,
    lyrics: strings.playbackText.lyricsSearchSection,
  };
  const shifts = widths && searchFilterShifts(on, (filter) => widths[filter], GAP);
  return (
    <Animated.ScrollView
      ref={strip}
      onScroll={onScroll}
      scrollEventThrottle={16}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      accessibilityLabel={strings.playbackText.searchFilters}
      style={{ flexGrow: 0 }}
      contentContainerStyle={{
        gap: GAP,
        paddingHorizontal: grid.margin,
      }}
    >
      {SEARCH_FILTERS.map((filter) => (
        <Place
          key={filter}
          shift={shifts?.[filter]}
          timing={timing}
          onWidth={(width) => measure(filter, width)}
        >
          <FilterPill
            label={labels[filter]}
            selected={on.includes(filter)}
            style={{ paddingHorizontal: 6 }}
            onPress={() => onToggle(filter)}
            appearance="search"
            timing={timing}
          />
        </Place>
      ))}
    </Animated.ScrollView>
  );
}

/**
 * A pill, [shift] dp from its own place in the row. Only its drawing moves: moving its view in the
 * tree would take a screen reader's focus off it.
 */
function Place({
  shift,
  timing,
  onWidth,
  children,
}: {
  /** Undefined until the row is measured. */
  shift: number | undefined;
  timing: WithTimingConfig;
  onWidth: (width: number) => void;
  children: ReactNode;
}) {
  const x = useSharedValue(shift ?? 0);
  const last = useRef(shift);
  useEffect(() => {
    if (shift === undefined || shift === last.current) return;
    const measuring = last.current === undefined;
    last.current = shift;
    x.set(measuring ? shift : withTiming(shift, timing));
  }, [shift, timing, x]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: x.get() }] }));
  return (
    <Animated.View
      onLayout={({ nativeEvent }: LayoutChangeEvent) => onWidth(nativeEvent.layout.width)}
      style={[{ paddingVertical: FILTER_PILL_SLOP }, style]}
    >
      {children}
    </Animated.View>
  );
}
