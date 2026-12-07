import { SEARCH_FILTERS } from "@wave/core";
import { useEffect, type ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CELL, grid } from "@/catalog/grid";
import { chrome } from "@/chrome/chrome";
import { Glass } from "@/glass/Glass";
import { useKeyboardHeight } from "@/overlay/keyboard";
import { openRecognize, recognizeAvailable } from "@/recognize/RecognizeCard";

import { SearchField } from "./SearchField";
import { SearchFilterPills } from "./SearchFilterPills";
import {
  searchFieldEvents,
  searchFieldRef,
  toggleSearchBarFilter,
  useSearchFilters,
  useSearchQuery,
} from "./searchBarField";

/**
 * Search's field on the tab bar's row (#1936 mock): the round pill leading
 * back ([back]) and the field in a glass pill, the filter pills over them, all
 * riding the keyboard. The bar's height and side margins, so the bottom stays
 * one set of shapes.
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
  const keyboard = useKeyboardHeight();
  const query = useSearchQuery();
  const filters = useSearchFilters();
  useEffect(() => searchFieldEvents.unmount, []);
  // Over the keyboard while it's up, on the bar's row when it's down.
  const lift = Math.max(0, keyboard - insets.bottom);
  return (
    <View
      pointerEvents="box-none"
      className="absolute left-0 right-0"
      style={{ bottom: insets.bottom + chrome.gap + lift }}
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
            onRecognize={recognizeAvailable ? () => openRecognize() : undefined}
          />
        </View>
      </View>
    </View>
  );
}
