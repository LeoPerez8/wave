import { SEARCH_FILTERS } from "@wave/core";
import { useEffect, type ReactNode } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";
import Animated, { type AnimatedStyle } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, grid } from "@/catalog/grid";
import { chrome } from "@/chrome/chrome";
import { Glass } from "@/glass/Glass";
import { openRecognize, recognizeAvailable } from "@/recognize/RecognizeCard";

import { useKeyboardRide } from "./keyboardRide";
import { SearchField } from "./SearchField";
import { SearchFilterPills } from "./SearchFilterPills";
import {
  searchFieldEvents,
  searchFieldRef,
  toggleSearchBarFilter,
  useSearchFilters,
  useSearchQuery,
} from "./searchBarField";

/** Search's Recognize Song button opens the listening card; none in a build without Recognize. */
const recognizeSong = recognizeAvailable ? () => openRecognize() : undefined;

/**
 * The tab bar while Search shows (#1936): the round pill leading back ([back])
 * and Search's field in a glass pill filling the rest of the row, with the
 * bar's height and side margins, and the filter pills just above them, edge to
 * edge. The query and the filters are the Search screen's too
 * (`searchBarField`). Field and filters ride the keyboard frame by frame and
 * settle back on the bar's row when it closes (`useKeyboardRide`, #1946).
 * While a list on Search selects, the row stands [lift] over the selection bar
 * without the round pill, and rides the keyboard over it.
 */
export function SearchBarRow({
  back,
  backdropId,
  corner,
  backStyle,
  fieldStyle,
  lift = 0,
}: {
  /** The round pill leading back; none while selecting. */
  back?: ReactNode;
  backdropId: string;
  corner: number;
  /** The round pill's and the field pill's widths, as the bar changes shape (`useSearchShape`). */
  backStyle: StyleProp<AnimatedStyle<ViewStyle>>;
  fieldStyle: StyleProp<AnimatedStyle<ViewStyle>>;
  /** How far over the bar's row it stands (`SEARCH_OVER_SELECTION` while selecting). */
  lift?: number;
}) {
  const insets = useSafeAreaInsets();
  const query = useSearchQuery();
  const filters = useSearchFilters();
  const ride = useKeyboardRide(insets.bottom + lift);
  useEffect(() => searchFieldEvents.unmount, []);
  return (
    <Animated.View
      pointerEvents="box-none"
      className="absolute left-0 right-0"
      style={[{ bottom: insets.bottom + chrome.gap + lift }, ride]}
    >
      <View style={{ height: chrome.searchFilters, justifyContent: "center" }}>
        <SearchFilterPills pills={SEARCH_FILTERS} on={filters} onToggle={toggleSearchBarFilter} />
      </View>
      <View
        className="flex-row"
        style={{ height: chrome.tabBar, gap: chrome.gap, paddingHorizontal: grid.margin }}
      >
        {back != null && (
          <Animated.View className="flex-row overflow-hidden" style={backStyle}>
            <Glass backdropId={backdropId} cornerRadius={corner} />
            {back}
          </Animated.View>
        )}
        <Animated.View
          className="justify-center overflow-hidden"
          style={[{ paddingHorizontal: CELL * 2 }, fieldStyle]}
        >
          <Glass backdropId={backdropId} cornerRadius={corner} />
          <SearchField
            bare
            ref={searchFieldRef}
            value={query}
            onChange={searchFieldEvents.change}
            onSubmit={searchFieldEvents.submit}
            onLayout={searchFieldEvents.layout}
            onFocusChange={searchFieldEvents.focusChange}
            onRecognize={recognizeSong}
          />
        </Animated.View>
      </View>
    </Animated.View>
  );
}
