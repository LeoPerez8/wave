import { SEARCH_FILTERS } from "@wave/core";
import { useEffect, type ReactNode } from "react";
import { View } from "react-native";
import Animated from "react-native-reanimated";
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
 */
export function SearchBarRow({
  back,
  backdropId,
  corner,
}: {
  back: ReactNode;
  backdropId: string;
  corner: number;
}) {
  const insets = useSafeAreaInsets();
  const query = useSearchQuery();
  const filters = useSearchFilters();
  const ride = useKeyboardRide(insets.bottom);
  useEffect(() => searchFieldEvents.unmount, []);
  return (
    <Animated.View
      pointerEvents="box-none"
      className="absolute left-0 right-0"
      style={[{ bottom: insets.bottom + chrome.gap }, ride]}
    >
      <View style={{ height: chrome.searchFilters, justifyContent: "center" }}>
        <SearchFilterPills pills={SEARCH_FILTERS} on={filters} onToggle={toggleSearchBarFilter} />
      </View>
      <View
        className="flex-row"
        style={{ height: chrome.tabBar, gap: chrome.gap, paddingHorizontal: grid.margin }}
      >
        <View className="flex-row" style={{ width: chrome.tabBar }}>
          <Glass backdropId={backdropId} cornerRadius={corner} />
          {back}
        </View>
        <View className="flex-1 justify-center" style={{ paddingHorizontal: CELL * 2 }}>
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
        </View>
      </View>
    </Animated.View>
  );
}
