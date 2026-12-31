import { MOTION_MS, SEARCH_FILTERS, searchFilterShifts, type SearchFilter } from "@wave/core";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ScrollView,
  useWindowDimensions,
  type LayoutChangeEvent,
  type ScrollViewInstance,
} from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

import { grid } from "@/catalog/grid";
import { FILTER_PILL_CHECK_WIDTH, FILTER_PILL_SLOP, FilterPill } from "@/components/FilterPill";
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
  const strip = useRef<ScrollViewInstance>(null);
  const measured = useRef<Partial<Widths>>({});
  /** Each pill's width without its check, once all are laid out. */
  const [widths, setWidths] = useState<Widths | null>(null);
  const checkOf = (filter: SearchFilter) => (on.includes(filter) ? FILTER_PILL_CHECK_WIDTH : 0);
  const measure = (filter: SearchFilter, width: number): void => {
    // Only at rest, as first laid out: later layouts come from a check on its way.
    if (measured.current[filter] !== undefined) return;
    measured.current[filter] = width - checkOf(filter);
    const { songs, coversAndRemixes, albums, artists, lyrics } = measured.current;
    if (songs && coversAndRemixes && albums && artists && lyrics)
      setWidths({ songs, coversAndRemixes, albums, artists, lyrics });
  };
  const count = useRef(on.length);
  useEffect(() => {
    const chosen = on.length > count.current;
    count.current = on.length;
    if (chosen) strip.current?.scrollTo({ x: 0, animated: !reduced });
  }, [on, reduced]);
  const labels: Readonly<Record<SearchFilter, string>> = {
    songs: strings.playbackText.songs,
    coversAndRemixes: strings.playbackText.coversAndRemixes,
    albums: strings.playbackText.albums,
    artists: strings.playbackText.artists,
    lyrics: strings.playbackText.lyricsSearchSection,
  };
  const shifts =
    widths && searchFilterShifts(on, (filter) => widths[filter] + checkOf(filter), GAP);
  return (
    <ScrollView
      ref={strip}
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
      {SEARCH_FILTERS.map((filter, index) => (
        <Place
          key={filter}
          shift={shifts?.[filter]}
          // The tapped pill leaves first, and the others make room one after another.
          delay={on[0] === filter ? 0 : MOTION_MS.filterStagger * (index + 1)}
          onWidth={(width) => measure(filter, width)}
        >
          <FilterPill
            label={labels[filter]}
            selected={on.includes(filter)}
            style={{ paddingHorizontal: 6 }}
            onPress={() => onToggle(filter)}
            appearance="search"
          />
        </Place>
      ))}
    </ScrollView>
  );
}

/**
 * A pill, [shift] dp from its own place in the row. Only its drawing moves: moving its view in the
 * tree would take a screen reader's focus off it.
 */
function Place({
  shift,
  delay,
  onWidth,
  children,
}: {
  /** Undefined until the row is measured. */
  shift: number | undefined;
  delay: number;
  onWidth: (width: number) => void;
  children: ReactNode;
}) {
  const reduced = useReducedMotion();
  const x = useSharedValue(shift ?? 0);
  const last = useRef(shift);
  useEffect(() => {
    if (shift === undefined || shift === last.current) return;
    const jumps = reduced || last.current === undefined;
    last.current = shift;
    x.set(
      jumps
        ? shift
        : withDelay(
            motionDuration(delay),
            withTiming(shift, {
              ...timingConfig(motionDuration(MOTION_MS.filterToFront)),
              easing: SLIDE,
            }),
          ),
    );
  }, [shift, delay, reduced, x]);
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
