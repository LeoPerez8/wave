import type { SearchFilter } from "@wave/core";
import { useLayoutEffect, useRef } from "react";
import { ScrollView, View, type ScrollViewInstance, type ViewInstance } from "react-native";

import { grid } from "@/catalog/grid";
import { FILTER_PILL_CHECK_WIDTH, FILTER_PILL_SLOP, FilterPill } from "@/components/FilterPill";
import { useLocalisation } from "@/localisation/localisation";
import { useReducedMotion } from "@/motion/motionDuration";

/**
 * Search's filter pills (#1815), a carousel under the field that runs edge to edge to show it
 * scrolls: [pills] in the carousel's order (Core's `SEARCH_FILTERS`), shown before anything is
 * typed too.
 * An on pill deepens its neutral fill and adds an accent check mark, so selection is clear without
 * making the filter row heavy. Each is announced with its selected state; tapping toggles it.
 */
export function SearchFilterPills({
  pills,
  on,
  onToggle,
}: {
  pills: readonly SearchFilter[];
  on: readonly SearchFilter[];
  onToggle: (filter: SearchFilter) => void;
}) {
  const { strings } = useLocalisation();
  const reduced = useReducedMotion();
  const strip = useRef<ScrollViewInstance>(null);
  const items = useRef<Partial<Record<SearchFilter, ViewInstance | null>>>({});
  const previous = useRef(on);
  useLayoutEffect(() => {
    const added = on.find((filter) => !previous.current.includes(filter));
    previous.current = on;
    const row = strip.current;
    const item = added && items.current[added];
    if (!row || !item) return;

    // Project the selected pill's final width; its check is still animating into the row.
    const viewport = row.getBoundingClientRect();
    const target = item.getBoundingClientRect();
    const expandedTarget = { left: target.left, right: target.right + FILTER_PILL_CHECK_WIDTH };
    let { left, right } = expandedTarget;
    for (const filter of on) {
      if (filter === added) continue;
      const other = items.current[filter]?.getBoundingClientRect();
      if (!other) continue;
      left = Math.min(left, other.left);
      right = Math.max(right, other.right);
    }
    // Show all checks if they fit. Otherwise the new choice takes priority.
    if (right - left > viewport.width) ({ left, right } = expandedTarget);
    const delta = Math.min(
      Math.floor(left - viewport.left),
      Math.max(0, Math.ceil(right - viewport.right)),
    );
    if (delta !== 0) row.scrollTo({ x: row.scrollLeft + delta, animated: !reduced });
  }, [on, reduced]);
  const labels: Readonly<Record<SearchFilter, string>> = {
    songs: strings.playbackText.songs,
    coversAndRemixes: strings.playbackText.coversAndRemixes,
    albums: strings.playbackText.albums,
    artists: strings.playbackText.artists,
    lyrics: strings.playbackText.lyricsSearchSection,
  };
  if (pills.length === 0) return null;
  return (
    <ScrollView
      ref={strip}
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      accessibilityLabel={strings.playbackText.searchFilters}
      style={{ flexGrow: 0 }}
      contentContainerStyle={{
        gap: 4,
        paddingHorizontal: grid.margin,
      }}
    >
      {pills.map((filter) => {
        const selected = on.includes(filter);
        return (
          <View
            key={filter}
            ref={(view) => {
              items.current[filter] = view;
            }}
            style={{ paddingVertical: FILTER_PILL_SLOP }}
          >
            <FilterPill
              label={labels[filter]}
              selected={selected}
              style={{ paddingHorizontal: 6 }}
              onPress={() => onToggle(filter)}
              appearance="search"
            />
          </View>
        );
      })}
    </ScrollView>
  );
}
